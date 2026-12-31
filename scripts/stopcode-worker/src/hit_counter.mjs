import { DurableObject } from "cloudflare:workers";
import {
    ALLOWED_ORIGINS,
    VIEWER_ID_RE,
    CONTACT_RATE_WINDOW_MS,
    CONTACT_RATE_MAX,
    LIKE_RATE_WINDOW_MS,
    LIKE_RATE_MAX,
    TRACK_RATE_WINDOW_MS,
    TRACK_RATE_MAX,
    UNLOCK_RATE_WINDOW_MS,
    UNLOCK_RATE_MAX,
    READER_TTL_MS,
    corsHeaders,
    hmacHex,
    isLocalOrigin,
    normalizeClientIp,
    readLimitedBody,
    normalizeSlug,
    verifySecretToken
} from "./utils.mjs";

const MAX_ACTIVE_SLUGS = 250;
const MAX_READERS_PER_SLUG = 500;
const POST_VIEW_RATE_WINDOW_MS = 5 * 60 * 1000;
const POST_VIEW_RATE_MAX = 240;
const CONTACT_RETENTION_MS = 24 * 60 * 60 * 1000;
const LINK_EVENT_RETENTION_DAYS = 90;
const LINK_EVENT_RETENTION_MS = LINK_EVENT_RETENTION_DAYS * 24 * 60 * 60 * 1000;
const POST_VIEW_RETENTION_DAYS = 3;
const RATE_TABLE_RETENTION_MS = 24 * 60 * 60 * 1000;
const MAINTENANCE_INTERVAL_MS = 60 * 60 * 1000;
// Keep this list in sync with pages/_posts when publishing a new post.
const POST_SLUGS = new Set([
    "/2024/03/04/blog-1.html", "/2024/03/09/blog-2.html",
    "/2024/03/14/blog-3.html", "/2024/03/25/blog-4.html",
    "/2024/06/12/blog-5.html", "/2024/08/18/blog-6.html",
    "/2025/01/20/blog-7.html", "/2025/03/28/blog-8.html",
    "/2025/04/02/blog-9.html", "/2025/04/07/blog-10.html",
    "/2025/05/31/blog-11.html", "/2025/07/02/blog-12.html",
    "/2025/07/04/blog-13.html", "/2025/08/20/blog-14.html",
    "/2025/10/08/blog-15.html", "/2026/01/06/blog-16.html",
    "/2026/03/20/blog-17.html", "/2026/04/06/blog-18.html",
    "/2026/06/09/blog-19.html", "/2026/08/14/blog-20.html",
    "/2026/12/31/blog-21.html"
]);

function normalizeTrackPage(raw) {
    let page = String(raw || "/links/").trim().split(/[?#]/)[0];
    if (!page) page = "/links/";
    if (!page.startsWith("/")) page = `/${page}`;
    page = page.replace(/\/{2,}/g, "/").slice(0, 120);
    if (!/^\/[A-Za-z0-9._~%/-]+$/.test(page)) return null;
    if (/(?:^|\/)\.\.?(?:\/|$)/.test(page)) return null;
    return page || "/links/";
}

function sanitizeTrackText(raw, fallback) {
    const clean = String(raw ?? "")
        .replace(/[\u0000-\u001f\u007f]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 120);
    return clean || fallback;
}

export class HitCounter extends DurableObject {
    constructor(ctx, env) {
        super(ctx, env);
        this.env = env;
        this.activeReaders = new Map();
        this.lastMaintenanceMs = 0;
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
                CREATE TABLE IF NOT EXISTS post_views (
                    slug TEXT NOT NULL,
                    viewer_key TEXT NOT NULL,
                    day TEXT NOT NULL,
                    created_at INTEGER NOT NULL,
                    PRIMARY KEY (slug, viewer_key, day)
                );
                CREATE TABLE IF NOT EXISTS post_likes (
                    slug TEXT NOT NULL,
                    viewer_key TEXT NOT NULL,
                    liked_at INTEGER NOT NULL,
                    PRIMARY KEY (slug, viewer_key)
                );
                CREATE INDEX IF NOT EXISTS idx_link_events_day ON link_events(day, kind);
                CREATE INDEX IF NOT EXISTS idx_link_events_ts ON link_events(ts_ms, kind);
                CREATE INDEX IF NOT EXISTS idx_post_views_day ON post_views(day);
            `);
            try {
                this.ctx.storage.sql.exec("ALTER TABLE link_events ADD COLUMN page TEXT NOT NULL DEFAULT '/links/';");
            } catch (_) {}
            this.ctx.storage.sql.exec("CREATE INDEX IF NOT EXISTS idx_link_events_page ON link_events(page, day, kind);");
            this.runMaintenance(Date.now());
            try {
                const existingAlarm = await this.ctx.storage.getAlarm();
                if (existingAlarm === null) {
                    await this.ctx.storage.setAlarm(Date.now() + MAINTENANCE_INTERVAL_MS);
                }
            } catch (_) {}
        });
    }

    async pseudonymize(scope, value) {
        const secret = this.env.CONTACT_HASH_SECRET;
        if (!secret) throw new Error("CONTACT_HASH_SECRET is not configured");
        return hmacHex(secret, `${scope}:${value}`);
    }

    runMaintenance(nowMs) {
        const dayCutoff = new Date(nowMs - POST_VIEW_RETENTION_DAYS * 24 * 60 * 60 * 1000)
            .toISOString()
            .slice(0, 10);
        this.ctx.storage.sql.exec(
            "DELETE FROM contact_messages WHERE created_at < ?;",
            new Date(nowMs - CONTACT_RETENTION_MS).toISOString()
        );
        this.ctx.storage.sql.exec(
            "DELETE FROM contact_rate WHERE window_start < ?;",
            nowMs - RATE_TABLE_RETENTION_MS
        );
        this.ctx.storage.sql.exec(
            "DELETE FROM link_events WHERE ts_ms < ?;",
            nowMs - LINK_EVENT_RETENTION_MS
        );
        this.ctx.storage.sql.exec("DELETE FROM post_views WHERE day < ?;", dayCutoff);
        this.lastMaintenanceMs = nowMs;
    }

    maybeRunMaintenance(nowMs) {
        if (nowMs - this.lastMaintenanceMs < MAINTENANCE_INTERVAL_MS) return;
        try {
            this.runMaintenance(nowMs);
        } catch (_) {}
    }

    async alarm() {
        try {
            this.runMaintenance(Date.now());
        } finally {
            try {
                await this.ctx.storage.setAlarm(Date.now() + MAINTENANCE_INTERVAL_MS);
            } catch (_) {}
        }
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
            if (this.activeReaders.size >= MAX_ACTIVE_SLUGS) {
                for (const existingSlug of Array.from(this.activeReaders.keys())) {
                    this.pruneReaders(existingSlug, nowMs);
                    if (this.activeReaders.size < MAX_ACTIVE_SLUGS) break;
                }
                while (this.activeReaders.size >= MAX_ACTIVE_SLUGS) {
                    const oldestSlug = this.activeReaders.keys().next().value;
                    if (oldestSlug === undefined) break;
                    this.activeReaders.delete(oldestSlug);
                }
            }
            map = new Map();
            this.activeReaders.set(slug, map);
        } else {
            // Refresh recency so the oldest inactive slug is evicted first.
            this.activeReaders.delete(slug);
            this.activeReaders.set(slug, map);
        }
        if (map.has(viewerId)) {
            map.delete(viewerId);
        } else if (map.size >= MAX_READERS_PER_SLUG) {
            const oldestViewer = map.keys().next().value;
            if (oldestViewer !== undefined) map.delete(oldestViewer);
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
        this.maybeRunMaintenance(nowMs);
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
            // Keep only an audit stub: redact all PII immediately after successful delivery.
            this.ctx.storage.sql.exec(
                "UPDATE contact_messages SET delivered = 1, name = '', email = '', subject = '', message = '' WHERE id = ?;",
                Number(id)
            );
        }
        return { ok: true };
    }

    async checkUnlockRate(ipHash) {
        return this.checkAndBumpRate(ipHash, Date.now(), UNLOCK_RATE_WINDOW_MS, UNLOCK_RATE_MAX);
    }

    async parseJsonBody(request) {
        try {
            const { tooLarge, empty, text } = await readLimitedBody(request, 4096);
            if (tooLarge || empty || !text) return null;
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
        this.maybeRunMaintenance(nowMs);

        if (request.method === "OPTIONS") {
            return new Response(null, { status: 204, headers });
        }

        if (request.method === "POST" && [
            "/post/view", "/post/heartbeat", "/post/like", "/links/track", "/site/track"
        ].includes(url.pathname) && !this.env.CONTACT_HASH_SECRET) {
            return Response.json({ error: "Analytics hashing is not configured" }, { status: 503, headers });
        }

        if (request.method === "POST" && url.pathname === "/hit") {
            if (!ALLOWED_ORIGINS.has(origin)) {
                return Response.json({ error: "Forbidden origin" }, { status: 403, headers });
            }
            if (isLocalOrigin(origin)) {
                const rows = this.ctx.storage.sql.exec(
                    "SELECT value FROM counters WHERE name = 'stopcode';"
                ).toArray();
                return Response.json({ value: rows[0]?.value ?? 0, skipped: "local" }, { headers });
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

        if (request.method === "POST" && url.pathname === "/post/reset") {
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
            const body = await this.parseJsonBody(request);
            const slug = normalizeSlug(body && body.slug);
            if (!slug || !POST_SLUGS.has(slug)) {
                return Response.json({ error: "Invalid post slug" }, { status: 400, headers });
            }
            const resetReads = body?.resetReads !== false;
            const resetLikes = body?.resetLikes === true;
            if (resetReads) {
                this.ctx.storage.sql.exec("DELETE FROM counters WHERE name = ?;", `read:${slug}`);
                this.ctx.storage.sql.exec("DELETE FROM post_views WHERE slug = ?;", slug);
            }
            if (resetLikes) {
                this.ctx.storage.sql.exec("DELETE FROM counters WHERE name = ?;", `like:${slug}`);
                this.ctx.storage.sql.exec("DELETE FROM post_likes WHERE slug = ?;", slug);
            }
            return Response.json(
                { ok: true, ...this.getPostMetrics(slug, nowMs) },
                { headers: { ...headers, "Cache-Control": "no-store" } }
            );
        }

        if (request.method === "POST" && (url.pathname === "/post/view" || url.pathname === "/post/heartbeat")) {
            if (!ALLOWED_ORIGINS.has(origin)) {
                return Response.json({ error: "Forbidden origin" }, { status: 403, headers });
            }
            const body = await this.parseJsonBody(request);
            const slug = normalizeSlug(body && body.slug);
            if (!slug || !POST_SLUGS.has(slug)) {
                return Response.json({ error: "Invalid post slug" }, { status: 400, headers });
            }
            if (isLocalOrigin(origin)) {
                return Response.json(this.getPostMetrics(slug, nowMs), { headers });
            }
            const viewerId = body && typeof body.viewerId === "string" ? body.viewerId : "";
            if (!VIEWER_ID_RE.test(viewerId)) {
                return Response.json({ error: "Invalid viewer id" }, { status: 400, headers });
            }
            const isView = url.pathname === "/post/view";
            const active = isView ? true : body?.active !== false;
            const clientIp = normalizeClientIp(request.headers.get("CF-Connecting-IP"));
            const ipKey = await this.pseudonymize("ip", clientIp);
            const rateKey = `post-view:${ipKey}`;
            if (!this.checkAndBumpRate(rateKey, nowMs, POST_VIEW_RATE_WINDOW_MS, POST_VIEW_RATE_MAX)) {
                return Response.json({ error: "Slow down a bit" }, { status: 429, headers });
            }
            this.touchReader(slug, viewerId, active, nowMs);
            if (isView && body?.countView === true) {
                const day = new Date(nowMs).toISOString().slice(0, 10);
                const viewerKey = await this.pseudonymize(`post-view:${slug}`, viewerId);
                const inserted = this.ctx.storage.sql.exec(
                    `INSERT OR IGNORE INTO post_views (slug, viewer_key, day, created_at)
                     VALUES (?, ?, ?, ?)
                     RETURNING slug;`,
                    slug,
                    viewerKey,
                    day,
                    nowMs
                ).toArray();
                if (inserted.length > 0) {
                    this.incrementCounter(`read:${slug}`, 1);
                }
            }
            return Response.json(this.getPostMetrics(slug, nowMs), { headers });
        }

        if (request.method === "POST" && url.pathname === "/post/like") {
            if (!ALLOWED_ORIGINS.has(origin)) {
                return Response.json({ error: "Forbidden origin" }, { status: 403, headers });
            }
            const body = await this.parseJsonBody(request);
            const slug = normalizeSlug(body && body.slug);
            if (!slug || !POST_SLUGS.has(slug)) {
                return Response.json({ error: "Invalid post slug" }, { status: 400, headers });
            }
            if (isLocalOrigin(origin)) {
                return Response.json(this.getPostMetrics(slug, nowMs), { headers });
            }
            const action = body?.action === "unlike" ? "unlike" : "like";
            const rawViewerId = body && typeof body.viewerId === "string" ? body.viewerId : "";
            if (rawViewerId && !VIEWER_ID_RE.test(rawViewerId)) {
                return Response.json({ error: "Invalid viewer id" }, { status: 400, headers });
            }
            const clientIp = normalizeClientIp(request.headers.get("CF-Connecting-IP"));
            const ipKey = await this.pseudonymize("ip", clientIp);
            const rateKey = `like:${ipKey}`;
            if (!this.checkAndBumpRate(rateKey, nowMs, LIKE_RATE_WINDOW_MS, LIKE_RATE_MAX)) {
                return Response.json({ error: "Slow down a bit" }, { status: 429, headers });
            }
            const viewerKey = await this.pseudonymize(`post-like-ip:${slug}`, clientIp);
            const existing = this.ctx.storage.sql.exec(
                "SELECT 1 FROM post_likes WHERE slug = ? AND viewer_key = ?;",
                slug,
                viewerKey
            ).toArray();
            if (action === "like") {
                if (existing.length === 0) {
                    this.ctx.storage.sql.exec(
                        "INSERT INTO post_likes (slug, viewer_key, liked_at) VALUES (?, ?, ?);",
                        slug,
                        viewerKey,
                        nowMs
                    );
                    this.incrementCounter(`like:${slug}`, 1);
                }
            } else if (existing.length > 0) {
                this.ctx.storage.sql.exec(
                    "DELETE FROM post_likes WHERE slug = ? AND viewer_key = ?;",
                    slug,
                    viewerKey
                );
                this.incrementCounter(`like:${slug}`, -1);
            }
            return Response.json(this.getPostMetrics(slug, nowMs), { headers });
        }

        if (request.method === "POST" && (url.pathname === "/links/track" || url.pathname === "/site/track")) {
            if (!ALLOWED_ORIGINS.has(origin)) {
                return Response.json({ error: "Forbidden origin" }, { status: 403, headers });
            }
            if (isLocalOrigin(origin)) {
                return Response.json({ ok: true, skipped: "local" }, { headers });
            }
            const body = await this.parseJsonBody(request);
            if (!body) {
                return Response.json({ error: "Invalid payload" }, { status: 400, headers });
            }
            const kind = body.kind === "click" ? "click" : "view";
            const page = normalizeTrackPage(body.page);
            if (!page) {
                return Response.json({ error: "Invalid page" }, { status: 400, headers });
            }
            if (page.startsWith("/links/stats")) {
                return Response.json({ ok: true }, { headers });
            }
            const target = sanitizeTrackText(body.target || page, page);
            const label = sanitizeTrackText(body.label || target, target);
            const rawRef = sanitizeTrackText(body.referrer, "").toLowerCase();
            const rawSrc = String(body.source || "").trim().toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 60);
            const source = rawSrc || rawRef || "direct";
            const device = body.device === "mobile" || body.device === "tablet" ? body.device : "desktop";
            const country = String(request.cf?.country || "XX").toUpperCase().slice(0, 8);
            const day = new Date(nowMs).toISOString().slice(0, 10);

            const clientIp = normalizeClientIp(request.headers.get("CF-Connecting-IP"));
            const ipRateKey = `track:${await this.pseudonymize("ip", clientIp)}`;
            if (!this.checkAndBumpRate(ipRateKey, nowMs, TRACK_RATE_WINDOW_MS, TRACK_RATE_MAX)) {
                return Response.json({ error: "Rate limited" }, { status: 429, headers });
            }
            const visitorHash = await this.pseudonymize("visitor", `${clientIp}:${day}`);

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
            const days = Number.isFinite(daysParam)
                ? Math.max(1, Math.min(LINK_EVENT_RETENTION_DAYS, Math.floor(daysParam)))
                : 30;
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
            }, { headers: { ...headers, "Cache-Control": "no-store" } });
        }

        return Response.json({ error: "Not found" }, { status: 404, headers });
    }
}
