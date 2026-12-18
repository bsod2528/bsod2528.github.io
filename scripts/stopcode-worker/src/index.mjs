import { DurableObject } from "cloudflare:workers";

const ALLOWED_ORIGINS = new Set([
    "https://bsod2528.site",
    "https://www.bsod2528.site",
    "https://bsod2528.github.io",
    "http://127.0.0.1:4000",
    "http://localhost:4000",
    "http://127.0.0.1:4001",
    "http://localhost:4001"
]);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SLUG_RE = /^\/[a-zA-Z0-9/_.-]{1,179}$/;
const VIEWER_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
const CONTACT_RATE_WINDOW_MS = 10 * 60 * 1000;
const CONTACT_RATE_MAX = 3;
const LIKE_RATE_WINDOW_MS = 5 * 60 * 1000;
const LIKE_RATE_MAX = 40;
const TRACK_RATE_WINDOW_MS = 5 * 60 * 1000;
const TRACK_RATE_MAX = 180;
const READER_TTL_MS = 65 * 1000;

function corsHeaders(origin) {
    const allowed = ALLOWED_ORIGINS.has(origin) ? origin : "https://bsod2528.site";
    return {
        "Access-Control-Allow-Origin": allowed,
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Vary": "Origin"
    };
}

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function normalizeSlug(raw) {
    if (typeof raw !== "string") return null;
    const clean = raw.trim().split(/[?#]/)[0];
    if (!SLUG_RE.test(clean)) return null;
    return clean;
}

async function sha256Hex(value) {
    const bytes = new TextEncoder().encode(value);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function verifySecretToken(provided, expected) {
    if (!provided || !expected) return false;
    const enc = new TextEncoder();
    const a = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(String(provided))));
    const b = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(String(expected))));
    let diff = 0;
    for (let i = 0; i < a.length; i++) {
        diff |= a[i] ^ b[i];
    }
    return diff === 0;
}

function withTimeout(promise, ms, label) {
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export class HitCounter extends DurableObject {
    constructor(ctx, env) {
        super(ctx, env);
        this.env = env;
        this.activeReaders = new Map();
        this.ctx.blockConcurrencyWhile(async () => {
            this.ctx.storage.sql.exec(`
                CREATE TABLE IF NOT EXISTS counters (
                    name TEXT PRIMARY KEY,
                    value INTEGER NOT NULL DEFAULT 0
                );
                CREATE TABLE IF NOT EXISTS contact_rate (
                    ip_hash TEXT PRIMARY KEY,
                    window_start INTEGER NOT NULL,
                    count INTEGER NOT NULL
                );
                CREATE TABLE IF NOT EXISTS contact_messages (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    created_at TEXT NOT NULL,
                    name TEXT NOT NULL,
                    email TEXT NOT NULL,
                    subject TEXT NOT NULL,
                    message TEXT NOT NULL,
                    delivered INTEGER NOT NULL DEFAULT 0
                );
                CREATE TABLE IF NOT EXISTS link_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    ts_ms INTEGER NOT NULL,
                    day TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    page TEXT NOT NULL DEFAULT '/links/',
                    target TEXT NOT NULL,
                    label TEXT NOT NULL,
                    source TEXT NOT NULL,
                    referrer TEXT NOT NULL,
                    device TEXT NOT NULL,
                    country TEXT NOT NULL,
                    visitor_hash TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_link_events_day ON link_events(day, kind);
            `);
            try {
                this.ctx.storage.sql.exec("ALTER TABLE link_events ADD COLUMN page TEXT NOT NULL DEFAULT '/links/';");
            } catch (_) {}
            this.ctx.storage.sql.exec("CREATE INDEX IF NOT EXISTS idx_link_events_page ON link_events(page, day, kind);");
        });
    }

    checkAndBumpRate(rateKey, nowMs, windowMs = CONTACT_RATE_WINDOW_MS, maxCount = CONTACT_RATE_MAX) {
        const rows = this.ctx.storage.sql.exec(
            "SELECT window_start, count FROM contact_rate WHERE ip_hash = ?;",
            rateKey
        ).toArray();
        if (!rows.length || nowMs - rows[0].window_start >= windowMs) {
            this.ctx.storage.sql.exec(
                `INSERT INTO contact_rate (ip_hash, window_start, count) VALUES (?, ?, 1)
                 ON CONFLICT(ip_hash) DO UPDATE SET window_start = excluded.window_start, count = 1;`,
                rateKey,
                nowMs
            );
            return true;
        }
        if (rows[0].count >= maxCount) {
            return false;
        }
        this.ctx.storage.sql.exec(
            "UPDATE contact_rate SET count = count + 1 WHERE ip_hash = ?;",
            rateKey
        );
        return true;
    }

    pruneReaders(slug, nowMs) {
        const map = this.activeReaders.get(slug);
        if (!map) return 0;
        for (const [vid, ts] of map.entries()) {
            if (nowMs - ts > READER_TTL_MS) {
                map.delete(vid);
            }
        }
        if (map.size === 0) {
            this.activeReaders.delete(slug);
            return 0;
        }
        return map.size;
    }

    touchReader(slug, viewerId, active, nowMs) {
        if (!VIEWER_ID_RE.test(viewerId || "")) return this.pruneReaders(slug, nowMs);
        if (!active) {
            const map = this.activeReaders.get(slug);
            if (map) {
                map.delete(viewerId);
                if (map.size === 0) this.activeReaders.delete(slug);
            }
            return this.pruneReaders(slug, nowMs);
        }
        let map = this.activeReaders.get(slug);
        if (!map) {
            map = new Map();
            this.activeReaders.set(slug, map);
        }
        map.set(viewerId, nowMs);
        return this.pruneReaders(slug, nowMs);
    }

    incrementCounter(key, delta) {
        if (delta > 0) {
            const rows = this.ctx.storage.sql.exec(
                `INSERT INTO counters (name, value) VALUES (?, ?)
                 ON CONFLICT(name) DO UPDATE SET value = value + ?
                 RETURNING value;`,
                key,
                delta,
                delta
            ).toArray();
            return rows[0]?.value ?? 0;
        }
        const rows = this.ctx.storage.sql.exec(
            `INSERT INTO counters (name, value) VALUES (?, 0)
             ON CONFLICT(name) DO UPDATE SET value = MAX(0, value + ?)
             RETURNING value;`,
            key,
            delta
        ).toArray();
        return rows[0]?.value ?? 0;
    }

    getPostMetrics(slug, nowMs) {
        const readKey = `read:${slug}`;
        const likeKey = `like:${slug}`;
        const rows = this.ctx.storage.sql.exec(
            "SELECT name, value FROM counters WHERE name IN (?, ?);",
            readKey,
            likeKey
        ).toArray();
        let reads = 0;
        let likes = 0;
        for (const row of rows) {
            if (row.name === readKey) reads = row.value;
            else if (row.name === likeKey) likes = row.value;
        }
        return {
            slug,
            reads,
            likes,
            reading: this.pruneReaders(slug, nowMs)
        };
    }

    getAllPostMetrics(nowMs) {
        const rows = this.ctx.storage.sql.exec(
            "SELECT name, value FROM counters WHERE name LIKE 'read:%' OR name LIKE 'like:%';"
        ).toArray();
        const posts = {};
        const ensure = (slug) => {
            if (!posts[slug]) posts[slug] = { reads: 0, likes: 0, reading: 0 };
            return posts[slug];
        };
        for (const row of rows) {
            if (row.name.startsWith("read:")) {
                ensure(row.name.slice(5)).reads = row.value;
            } else if (row.name.startsWith("like:")) {
                ensure(row.name.slice(5)).likes = row.value;
            }
        }
        for (const slug of Array.from(this.activeReaders.keys())) {
            const count = this.pruneReaders(slug, nowMs);
            if (count > 0) ensure(slug).reading = count;
        }
        return posts;
    }

    async recordContact(payload) {
        const nowMs = Date.now();
        if (!this.checkAndBumpRate(payload.ipHash, nowMs, CONTACT_RATE_WINDOW_MS, CONTACT_RATE_MAX)) {
            return {
                rateLimited: true,
                error: "Too many messages sent recently. Please wait a few minutes and try again."
            };
        }
        const inserted = this.ctx.storage.sql.exec(
            `INSERT INTO contact_messages (created_at, name, email, subject, message, delivered)
             VALUES (?, ?, ?, ?, ?, 0)
             RETURNING id;`,
            new Date().toISOString(),
            payload.name,
            payload.email,
            payload.subject,
            payload.message
        ).toArray();
        return { id: inserted[0]?.id ?? 0 };
    }

    async markContactDelivered(id) {
        if (Number.isFinite(Number(id))) {
            this.ctx.storage.sql.exec(
                "UPDATE contact_messages SET delivered = 1 WHERE id = ?;",
                Number(id)
            );
        }
        return { ok: true };
    }

    async parseJsonBody(request) {
        try {
            const text = await request.text();
            if (!text || text.length > 4096) return null;
            return JSON.parse(text);
        } catch (_) {
            return null;
        }
    }

    async fetch(request) {
        const url = new URL(request.url);
        const origin = request.headers.get("Origin") || "";
        const headers = corsHeaders(origin);
        const nowMs = Date.now();

        if (request.method === "OPTIONS") {
            return new Response(null, { status: 204, headers });
        }

        if (request.method === "POST" && url.pathname === "/hit") {
            if (!ALLOWED_ORIGINS.has(origin)) {
                return Response.json({ error: "Forbidden origin" }, { status: 403, headers });
            }
            const value = this.incrementCounter("stopcode", 1);
            return Response.json({ value }, { headers });
        }

        if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/count")) {
            const rows = this.ctx.storage.sql.exec(
                "SELECT value FROM counters WHERE name = 'stopcode';"
            ).toArray();
            return Response.json({ value: rows[0]?.value ?? 0 }, { headers });
        }

        if (request.method === "GET" && url.pathname === "/post") {
            const slug = normalizeSlug(url.searchParams.get("slug"));
            if (!slug) {
                return Response.json({ error: "Invalid post slug" }, { status: 400, headers });
            }
            return Response.json(this.getPostMetrics(slug, nowMs), { headers });
        }

        if (request.method === "GET" && url.pathname === "/posts") {
            return Response.json({ posts: this.getAllPostMetrics(nowMs) }, { headers });
        }

        if (request.method === "POST" && (url.pathname === "/post/view" || url.pathname === "/post/heartbeat")) {
            if (!ALLOWED_ORIGINS.has(origin)) {
                return Response.json({ error: "Forbidden origin" }, { status: 403, headers });
            }
            const body = await this.parseJsonBody(request);
            const slug = normalizeSlug(body && body.slug);
            if (!slug) {
                return Response.json({ error: "Invalid post slug" }, { status: 400, headers });
            }
            const viewerId = body && typeof body.viewerId === "string" ? body.viewerId : "";
            const isView = url.pathname === "/post/view";
            const active = isView ? true : body?.active !== false;
            this.touchReader(slug, viewerId, active, nowMs);
            if (isView && body?.countView === true) {
                this.incrementCounter(`read:${slug}`, 1);
            }
            return Response.json(this.getPostMetrics(slug, nowMs), { headers });
        }

        if (request.method === "POST" && url.pathname === "/post/like") {
            if (!ALLOWED_ORIGINS.has(origin)) {
                return Response.json({ error: "Forbidden origin" }, { status: 403, headers });
            }
            const body = await this.parseJsonBody(request);
            const slug = normalizeSlug(body && body.slug);
            if (!slug) {
                return Response.json({ error: "Invalid post slug" }, { status: 400, headers });
            }
            const action = body?.action === "unlike" ? "unlike" : "like";
            const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
            const rateKey = `like:${await sha256Hex(clientIp)}`;
            if (!this.checkAndBumpRate(rateKey, nowMs, LIKE_RATE_WINDOW_MS, LIKE_RATE_MAX)) {
                return Response.json({ error: "Slow down a bit" }, { status: 429, headers });
            }
            this.incrementCounter(`like:${slug}`, action === "like" ? 1 : -1);
            return Response.json(this.getPostMetrics(slug, nowMs), { headers });
        }

        if (request.method === "POST" && (url.pathname === "/links/track" || url.pathname === "/site/track")) {
            if (!ALLOWED_ORIGINS.has(origin)) {
                return Response.json({ error: "Forbidden origin" }, { status: 403, headers });
            }
            const body = await this.parseJsonBody(request);
            if (!body) {
                return Response.json({ error: "Invalid payload" }, { status: 400, headers });
            }
            const kind = body.kind === "click" ? "click" : "view";
            const rawPage = String(body.page || "/links/").trim().split(/[?#]/)[0].slice(0, 120) || "/links/";
            const page = rawPage.startsWith("/") ? rawPage : `/${rawPage}`;
            if (page.startsWith("/links/stats")) {
                return Response.json({ ok: true }, { headers });
            }
            const target = String(body.target || page).trim().slice(0, 120) || page;
            const label = String(body.label || target).trim().slice(0, 120) || target;
            const rawRef = String(body.referrer || "").trim().toLowerCase().slice(0, 120);
            const rawSrc = String(body.source || "").trim().toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 60);
            const source = rawSrc || rawRef || "direct";
            const device = body.device === "mobile" || body.device === "tablet" ? body.device : "desktop";
            const country = String(request.cf?.country || "XX").toUpperCase().slice(0, 8);
            const day = new Date(nowMs).toISOString().slice(0, 10);

            const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
            const ipRateKey = `track:${await sha256Hex(clientIp)}`;
            if (!this.checkAndBumpRate(ipRateKey, nowMs, TRACK_RATE_WINDOW_MS, TRACK_RATE_MAX)) {
                return Response.json({ error: "Rate limited" }, { status: 429, headers });
            }
            const visitorHash = await sha256Hex(`${clientIp}:site:${day}`);

            this.ctx.storage.sql.exec(
                `INSERT INTO link_events (ts_ms, day, kind, page, target, label, source, referrer, device, country, visitor_hash)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
                nowMs,
                day,
                kind,
                page,
                target,
                label,
                source,
                rawRef || "direct",
                device,
                country,
                visitorHash
            );
            return Response.json({ ok: true }, { headers });
        }

        if (request.method === "GET" && url.pathname === "/links/analytics") {
            if (origin && !ALLOWED_ORIGINS.has(origin)) {
                return Response.json({ error: "Forbidden origin" }, { status: 403, headers });
            }
            const expectedToken = this.env.ANALYTICS_TOKEN;
            if (!expectedToken) {
                return Response.json(
                    { error: "ANALYTICS_TOKEN secret is not set on the Worker yet." },
                    { status: 503, headers }
                );
            }
            const auth = request.headers.get("Authorization") || "";
            const providedToken = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
            if (!(await verifySecretToken(providedToken, expectedToken))) {
                return Response.json({ error: "Unauthorized" }, { status: 401, headers });
            }

            const daysParam = Number(url.searchParams.get("days"));
            const days = Number.isFinite(daysParam) ? Math.max(1, Math.min(365, Math.floor(daysParam))) : 30;
            const scope = url.searchParams.get("scope") === "links" ? "links" : "all";
            const scopeSql = scope === "links" ? " AND page = '/links/'" : "";
            const sinceMs = nowMs - days * 24 * 60 * 60 * 1000;

            const sumRows = this.ctx.storage.sql.exec(
                `SELECT
                    SUM(CASE WHEN kind = 'view' THEN 1 ELSE 0 END) AS views,
                    SUM(CASE WHEN kind = 'click' THEN 1 ELSE 0 END) AS clicks,
                    COUNT(DISTINCT CASE WHEN kind = 'view' THEN visitor_hash END) AS unique_visitors
                 FROM link_events
                 WHERE ts_ms >= ?${scopeSql};`,
                sinceMs
            ).toArray();
            const views = Number(sumRows[0]?.views) || 0;
            const clicks = Number(sumRows[0]?.clicks) || 0;
            const uniqueVisitors = Number(sumRows[0]?.unique_visitors) || 0;
            const ctrPct = views > 0 ? Number(((clicks / views) * 100).toFixed(1)) : 0;

            const topPages = this.ctx.storage.sql.exec(
                `SELECT
                    page,
                    SUM(CASE WHEN kind = 'view' THEN 1 ELSE 0 END) AS views,
                    COUNT(DISTINCT CASE WHEN kind = 'view' THEN visitor_hash END) AS unique_visitors,
                    SUM(CASE WHEN kind = 'click' THEN 1 ELSE 0 END) AS clicks
                 FROM link_events
                 WHERE ts_ms >= ?${scopeSql}
                 GROUP BY page
                 ORDER BY views DESC, clicks DESC
                 LIMIT 30;`,
                sinceMs
            ).toArray().map((r) => ({
                page: r.page,
                views: Number(r.views) || 0,
                uniqueVisitors: Number(r.unique_visitors) || 0,
                clicks: Number(r.clicks) || 0
            }));

            const byTarget = this.ctx.storage.sql.exec(
                `SELECT target, MAX(label) AS label, COUNT(*) AS clicks
                 FROM link_events
                 WHERE ts_ms >= ? AND kind = 'click'${scopeSql}
                 GROUP BY target
                 ORDER BY clicks DESC, target ASC
                 LIMIT 30;`,
                sinceMs
            ).toArray().map((r) => ({
                target: r.target,
                label: r.label,
                clicks: Number(r.clicks) || 0
            }));

            const bySource = this.ctx.storage.sql.exec(
                `SELECT
                    source,
                    SUM(CASE WHEN kind = 'view' THEN 1 ELSE 0 END) AS views,
                    SUM(CASE WHEN kind = 'click' THEN 1 ELSE 0 END) AS clicks
                 FROM link_events
                 WHERE ts_ms >= ?${scopeSql}
                 GROUP BY source
                 ORDER BY views DESC, clicks DESC
                 LIMIT 20;`,
                sinceMs
            ).toArray().map((r) => ({
                source: r.source,
                views: Number(r.views) || 0,
                clicks: Number(r.clicks) || 0
            }));

            const byCountry = this.ctx.storage.sql.exec(
                `SELECT
                    country,
                    SUM(CASE WHEN kind = 'view' THEN 1 ELSE 0 END) AS views,
                    SUM(CASE WHEN kind = 'click' THEN 1 ELSE 0 END) AS clicks
                 FROM link_events
                 WHERE ts_ms >= ?${scopeSql}
                 GROUP BY country
                 ORDER BY views DESC, clicks DESC
                 LIMIT 20;`,
                sinceMs
            ).toArray().map((r) => ({
                country: r.country,
                views: Number(r.views) || 0,
                clicks: Number(r.clicks) || 0
            }));

            const devRows = this.ctx.storage.sql.exec(
                `SELECT device, COUNT(*) AS count
                 FROM link_events
                 WHERE ts_ms >= ? AND kind = 'view'${scopeSql}
                 GROUP BY device;`,
                sinceMs
            ).toArray();
            const byDevice = { mobile: 0, tablet: 0, desktop: 0 };
            for (const r of devRows) {
                if (r.device in byDevice) byDevice[r.device] = Number(r.count) || 0;
            }

            const daily = this.ctx.storage.sql.exec(
                `SELECT
                    day,
                    SUM(CASE WHEN kind = 'view' THEN 1 ELSE 0 END) AS views,
                    COUNT(DISTINCT CASE WHEN kind = 'view' THEN visitor_hash END) AS unique_visitors,
                    SUM(CASE WHEN kind = 'click' THEN 1 ELSE 0 END) AS clicks
                 FROM link_events
                 WHERE ts_ms >= ?${scopeSql}
                 GROUP BY day
                 ORDER BY day ASC;`,
                sinceMs
            ).toArray().map((r) => ({
                day: r.day,
                views: Number(r.views) || 0,
                uniqueVisitors: Number(r.unique_visitors) || 0,
                clicks: Number(r.clicks) || 0
            }));

            const recent = this.ctx.storage.sql.exec(
                `SELECT ts_ms, kind, page, target, label, source, device, country
                 FROM link_events
                 WHERE 1 = 1${scopeSql}
                 ORDER BY id DESC
                 LIMIT 40;`
            ).toArray().map((r) => ({
                tsMs: Number(r.ts_ms) || 0,
                kind: r.kind,
                page: r.page,
                target: r.target,
                label: r.label,
                source: r.source,
                device: r.device,
                country: r.country
            }));

            return Response.json({
                summary: { views, uniqueVisitors, clicks, ctrPct, periodDays: days, scope },
                topPages,
                byTarget,
                bySource,
                byCountry,
                byDevice,
                daily,
                recent
            }, { headers });
        }

        return Response.json({ error: "Not found" }, { status: 404, headers });
    }
}

async function handleContactRequest(request, env, ctx, stub) {
    const origin = request.headers.get("Origin") || "";
    const headers = corsHeaders(origin);

    if (!ALLOWED_ORIGINS.has(origin)) {
        return Response.json({ error: "Forbidden origin" }, { status: 403, headers });
    }

    let rawText;
    try {
        rawText = await request.text();
    } catch (_) {
        return Response.json({ error: "Invalid request body" }, { status: 400, headers });
    }
    if (!rawText || rawText.length > 16384) {
        return Response.json({ error: "Payload too large or empty" }, { status: 400, headers });
    }

    let body;
    try {
        body = JSON.parse(rawText);
    } catch (_) {
        return Response.json({ error: "Malformed JSON" }, { status: 400, headers });
    }

    const website = typeof body.website === "string" ? body.website.trim() : "";
    if (website) {
        return Response.json({ ok: true, id: "accepted" }, { headers });
    }

    const name = typeof body.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "";
    const email = typeof body.email === "string" ? body.email.trim() : "";
    const subject = typeof body.subject === "string" ? body.subject.trim().replace(/\s+/g, " ") : "";
    const message = typeof body.message === "string" ? body.message.trim() : "";

    if (name.length < 1 || name.length > 100) {
        return Response.json({ error: "Please enter your name (1-100 chars)." }, { status: 400, headers });
    }
    if (!EMAIL_RE.test(email) || email.length > 160) {
        return Response.json({ error: "Please enter a valid email address." }, { status: 400, headers });
    }
    if (subject.length > 140) {
        return Response.json({ error: "Subject must be 140 characters or fewer." }, { status: 400, headers });
    }
    if (message.length < 5 || message.length > 3000) {
        return Response.json({ error: "Message must be between 5 and 3000 characters." }, { status: 400, headers });
    }

    const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
    const ipHash = await sha256Hex(`${clientIp}:contact`);
    const safeSubject = subject || "New message via website";

    const recordData = await stub.recordContact({
        ipHash,
        name,
        email,
        subject: safeSubject,
        message
    });
    if (recordData.rateLimited) {
        return Response.json(
            { error: recordData.error || "Too many messages sent recently. Please wait a few minutes and try again." },
            { status: 429, headers }
        );
    }

    const messageId = recordData.id ?? 0;
    const toEmail = env.CONTACT_EMAIL;
    const hasNativeEmail = Boolean(env.EMAIL && typeof env.EMAIL.send === "function");
    const apiKey = env.RESEND_API_KEY;

    if (!toEmail || (!hasNativeEmail && !apiKey)) {
        return Response.json(
            { error: "Email relay is not configured on the Worker yet (saved locally in DB)." },
            { status: 503, headers }
        );
    }

    const cleanOrigin = origin.replace(/^https?:\/\//, "") || "website";
    const emailSubject = `[bsod2528] ${safeSubject} — ${name}`;
    const textBody = [
        `From: ${name} <${email}>`,
        `Subject: ${safeSubject}`,
        "",
        message,
        "",
        `---`,
        `Message #${messageId} (${cleanOrigin}) via api.bsod2528.site`
    ].join("\n");

    const bannerUrl = "https://raw.githubusercontent.com/bsod2528/bsod2528.github.io/jekyll/assets/images/embed.png";
    const htmlBody = `
        <div style="max-width: 600px; margin: 0 auto; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; line-height: 1.55; color: #d8e1ff; background: #201530; border: 1px solid #9a63ff;">
            <img src="${bannerUrl}" alt="bsod2528 banner" style="display: block; width: 100%; max-height: 170px; object-fit: cover; border-bottom: 2px solid #9a63ff;" />
            <div style="padding: 16px 18px;">
                <div style="font-size: 12px; font-weight: 700; color: #afffeb; padding-bottom: 10px; margin-bottom: 12px; border-bottom: 1px dashed #505050;">
                    &gt; incoming_mail --from ${escapeHtml(cleanOrigin)}
                </div>
                <p style="margin: 0 0 6px; font-size: 13px;"><strong style="color: #ff869a;">From:</strong> ${escapeHtml(name)} &lt;${escapeHtml(email)}&gt;</p>
                <p style="margin: 0 0 14px; font-size: 13px;"><strong style="color: #ff869a;">Subject:</strong> ${escapeHtml(safeSubject)}</p>
                <div style="padding: 12px 14px; border: 1px solid #505050; border-left: 3px solid #9a63ff; background: #1b1b1b; color: #ffffff; white-space: pre-wrap;">${escapeHtml(message)}</div>
                <p style="margin: 14px 0 0; font-size: 11px; color: rgba(216, 225, 255, 0.72);">Message #${messageId} &bull; relayed via api.bsod2528.site</p>
            </div>
        </div>
    `.trim();

    if (hasNativeEmail) {
        const rawFrom = (env.CONTACT_FROM || "contact@bsod2528.site").trim();
        const addrMatch = rawFrom.match(/<([^>]+)>/);
        const fromEmail = addrMatch ? addrMatch[1].trim() : rawFrom;
        try {
            await withTimeout(
                env.EMAIL.send({
                    to: toEmail,
                    from: { email: fromEmail, name: "bsod2528 Contact" },
                    replyTo: email,
                    subject: emailSubject,
                    text: textBody,
                    html: htmlBody
                }),
                20000,
                "Native email relay"
            );
        } catch (err) {
            const detail = err && err.message ? err.message : "unknown error";
            console.error("Native EMAIL.send failed:", detail);
            return Response.json(
                { error: `Email relay error: ${detail} (saved #${messageId}).` },
                { status: 502, headers }
            );
        }
    } else {
        const fromAddr = env.CONTACT_FROM || "bsod2528 Contact <onboarding@resend.dev>";
        let resendRes;
        try {
            resendRes = await withTimeout(
                fetch("https://api.resend.com/emails", {
                    method: "POST",
                    headers: {
                        "Authorization": `Bearer ${apiKey}`,
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                        from: fromAddr,
                        to: [toEmail],
                        reply_to: email,
                        subject: emailSubject,
                        text: textBody,
                        html: htmlBody
                    })
                }),
                10000,
                "Resend relay"
            );
        } catch (err) {
            return Response.json(
                { error: `Email relay error: ${err?.message || "network failure"} (saved #${messageId}).` },
                { status: 502, headers }
            );
        }

        if (!resendRes.ok) {
            return Response.json(
                { error: `Email relay rejected request (HTTP ${resendRes.status}). Message saved #${messageId}.` },
                { status: 502, headers }
            );
        }
    }

    ctx.waitUntil(stub.markContactDelivered(messageId));

    return Response.json({ ok: true, id: messageId }, { headers });
}

export default {
    async fetch(request, env, ctx) {
        const url = new URL(request.url);
        if (request.method === "OPTIONS") {
            return new Response(null, {
                status: 204,
                headers: corsHeaders(request.headers.get("Origin") || "")
            });
        }
        const id = env.COUNTER.idFromName("global");
        const stub = env.COUNTER.get(id);
        if (request.method === "POST" && url.pathname === "/contact") {
            return handleContactRequest(request, env, ctx, stub);
        }
        return stub.fetch(request);
    }
};
