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
const UNLOCK_RATE_WINDOW_MS = 5 * 60 * 1000;
const UNLOCK_RATE_MAX = 20;
const READER_TTL_MS = 65 * 1000;
const MEDIA_TOKEN_TTL_MS = 2 * 60 * 60 * 1000;
const MEDIA_KEY_RE = /^[a-zA-Z0-9 /_.-]{1,220}$/;
const ALLOWED_TURNSTILE_HOSTNAMES = new Set([
    "bsod2528.site",
    "www.bsod2528.site",
    "bsod2528.github.io",
    "localhost",
    "127.0.0.1"
]);

const MEDIA_MIME_TYPES = {
    m3u8: "application/vnd.apple.mpegurl",
    ts: "video/mp2t",
    m4s: "video/iso.segment",
    key: "application/octet-stream",
    mp4: "video/mp4",
    m4v: "video/mp4",
    mov: "video/quicktime",
    webm: "video/webm",
    mp3: "audio/mpeg",
    wav: "audio/wav",
    ogg: "audio/ogg",
    m4a: "audio/mp4",
    flac: "audio/flac",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    gif: "image/gif"
};

function corsHeaders(origin) {
    const isAllowed = ALLOWED_ORIGINS.has(origin);
    const allowed = isAllowed ? origin : "https://bsod2528.site";
    const headers = {
        "Access-Control-Allow-Origin": allowed,
        "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization, Range",
        "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges",
        "Access-Control-Max-Age": "86400",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Vary": "Origin"
    };
    if (isAllowed) {
        headers["Access-Control-Allow-Credentials"] = "true";
    }
    return headers;
}

function toBase64Url(bytes) {
    let bin = "";
    for (let i = 0; i < bytes.length; i++) {
        bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(str) {
    const pad = "=".repeat((4 - (str.length % 4)) % 4);
    const b64 = (str + pad).replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
        out[i] = bin.charCodeAt(i);
    }
    return out;
}

let cachedHmacSecret = "";
let cachedHmacKeyPromise = null;

function importHmacKey(secret) {
    const keyStr = String(secret);
    if (!cachedHmacKeyPromise || cachedHmacSecret !== keyStr) {
        cachedHmacSecret = keyStr;
        const enc = new TextEncoder().encode(keyStr);
        cachedHmacKeyPromise = crypto.subtle.importKey(
            "raw",
            enc,
            { name: "HMAC", hash: "SHA-256" },
            false,
            ["sign", "verify"]
        ).catch((err) => {
            if (cachedHmacSecret === keyStr) {
                cachedHmacKeyPromise = null;
            }
            throw err;
        });
    }
    return cachedHmacKeyPromise;
}

function normalizeClientIp(rawIp) {
    if (!rawIp || rawIp === "unknown") return "unknown";
    const clean = String(rawIp).trim().split("%")[0].toLowerCase();
    if (!clean) return "unknown";
    if (!clean.includes(":")) return clean;

    const halves = clean.split("::");
    if (halves.length > 2) return clean;

    const expandSide = (side) => {
        if (!side) return [];
        const parts = side.split(":");
        const out = [];
        for (let i = 0; i < parts.length; i++) {
            const p = parts[i];
            if (p.includes(".") && i === parts.length - 1) {
                const octets = p.split(".");
                if (octets.length !== 4) return null;
                const nums = octets.map((o) => Number(o));
                if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
                out.push(((nums[0] << 8) | nums[1]).toString(16).padStart(4, "0"));
                out.push(((nums[2] << 8) | nums[3]).toString(16).padStart(4, "0"));
            } else if (/^[0-9a-f]{1,4}$/.test(p)) {
                out.push(p.padStart(4, "0"));
            } else {
                return null;
            }
        }
        return out;
    };

    const left = expandSide(halves[0]);
    const right = halves.length === 2 ? expandSide(halves[1]) : [];
    if (!left || !right) return clean;

    const missing = 8 - (left.length + right.length);
    if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 0)) {
        return clean;
    }

    const groups = left.concat(new Array(missing).fill("0000"), right);
    if (groups.length !== 8) return clean;
    return `${groups.slice(0, 4).join(":")}::/64`;
}

async function readLimitedBody(request, maxBytes) {
    const clHeader = request.headers.get("Content-Length");
    if (clHeader !== null) {
        const trimmed = clHeader.trim();
        if (!/^\d+$/.test(trimmed)) {
            return { tooLarge: true, empty: false, text: null };
        }
        const cl = Number(trimmed);
        if (!Number.isSafeInteger(cl) || cl > maxBytes) {
            return { tooLarge: true, empty: false, text: null };
        }
    }
    if (!request.body) {
        return { tooLarge: false, empty: true, text: "" };
    }

    const reader = request.body.getReader();
    const chunks = [];
    let total = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value || value.byteLength === 0) continue;
            total += value.byteLength;
            if (total > maxBytes) {
                await reader.cancel().catch(() => {});
                return { tooLarge: true, empty: false, text: null };
            }
            chunks.push(value);
        }
    } finally {
        try {
            reader.releaseLock();
        } catch (_) {}
    }

    if (total === 0) {
        return { tooLarge: false, empty: true, text: "" };
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }
    const text = new TextDecoder().decode(bytes);
    return { tooLarge: false, empty: false, text };
}

function parseSingleByteRange(rangeHeader, totalSize) {
    const trimmed = String(rangeHeader || "").trim();
    const match = /^bytes=(\d*)-(\d*)$/i.exec(trimmed);
    if (!match) return null;

    const startStr = match[1];
    const endStr = match[2];
    if (!startStr && !endStr) {
        return { satisfiable: false, isBounded: false, length: 0 };
    }
    if (typeof totalSize !== "number" || totalSize <= 0) {
        return { satisfiable: false, isBounded: Boolean(startStr && endStr), length: 0 };
    }

    let start;
    let end;
    let isBounded = false;

    if (startStr === "") {
        const suffix = Number(endStr);
        if (!Number.isSafeInteger(suffix) || suffix <= 0) {
            return { satisfiable: false, isBounded: false, length: 0 };
        }
        start = Math.max(0, totalSize - suffix);
        end = totalSize - 1;
    } else if (endStr === "") {
        start = Number(startStr);
        if (!Number.isSafeInteger(start) || start < 0 || start >= totalSize) {
            return { satisfiable: false, isBounded: false, length: 0 };
        }
        end = totalSize - 1;
    } else {
        start = Number(startStr);
        const rawEnd = Number(endStr);
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(rawEnd) || start < 0 || rawEnd < start || start >= totalSize) {
            return { satisfiable: false, isBounded: true, length: 0 };
        }
        end = Math.min(rawEnd, totalSize - 1);
        isBounded = true;
    }

    return {
        satisfiable: true,
        isBounded,
        start,
        end,
        length: end - start + 1
    };
}

async function signMediaToken(secret, ipHash) {
    const payload = {
        exp: Date.now() + MEDIA_TOKEN_TTL_MS,
        iph: ipHash
    };
    const bodyStr = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
    const key = await importHmacKey(secret);
    const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(bodyStr));
    return {
        token: `${bodyStr}.${toBase64Url(new Uint8Array(sig))}`,
        expiresAt: payload.exp
    };
}

async function verifyMediaToken(token, secret, expectedIpHash) {
    if (!token || !secret) return false;
    const dot = token.indexOf(".");
    if (dot <= 0) return false;
    const bodyStr = token.slice(0, dot);
    const sigStr = token.slice(dot + 1);
    if (!bodyStr || !sigStr) return false;

    try {
        const key = await importHmacKey(secret);
        const sigBytes = fromBase64Url(sigStr);
        const ok = await crypto.subtle.verify("HMAC", key, sigBytes, new TextEncoder().encode(bodyStr));
        if (!ok) return false;

        const payloadJson = new TextDecoder().decode(fromBase64Url(bodyStr));
        const payload = JSON.parse(payloadJson);
        if (!payload || typeof payload.exp !== "number" || payload.exp <= Date.now()) return false;
        if (payload.iph !== expectedIpHash) return false;
        return true;
    } catch (_) {
        return false;
    }
}

function appendTokenToMediaUri(rawUri, encodedToken) {
    const clean = String(rawUri || "").trim();
    if (!clean || !encodedToken) return clean;
    // Only decorate relative or root-relative media paths. Never attach credentials
    // to absolute/protocol-relative URLs, data/blob URIs, or fragment-only lines.
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(clean)) return clean;
    if (clean.startsWith("//") || clean.startsWith("\\\\") || clean.startsWith("/\\")) return clean;
    if (clean.startsWith("?") || clean.startsWith("#")) return clean;
    if (!clean.startsWith("/") && !/^[A-Za-z0-9._~-]/.test(clean)) return clean;
    const sep = clean.includes("?") ? "&" : "?";
    return `${clean}${sep}token=${encodedToken}`;
}

function rewriteM3u8Playlist(playlistText, token) {
    if (!token) return playlistText;
    const encodedToken = encodeURIComponent(token);
    return playlistText
        .split(/\r?\n/)
        .map((line) => {
            const trimmed = line.trim();
            if (!trimmed) return line;
            if (trimmed.startsWith("#")) {
                return line.replace(/URI="([^"]+)"/g, (_, uri) => `URI="${appendTokenToMediaUri(uri, encodedToken)}"`);
            }
            return appendTokenToMediaUri(trimmed, encodedToken);
        })
        .join("\n");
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

async function hmacHex(secret, value) {
    if (!secret) throw new Error("HMAC secret is not configured");
    const key = await importHmacKey(secret);
    const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(String(value)));
    return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

function getCookieValue(request, name) {
    const raw = request.headers.get("Cookie") || "";
    if (!raw || !name) return "";
    for (const part of raw.split(";")) {
        const idx = part.indexOf("=");
        if (idx === -1) continue;
        const key = part.slice(0, idx).trim();
        if (key !== name) continue;
        const rawValue = part.slice(idx + 1).trim();
        try {
            return decodeURIComponent(rawValue);
        } catch (_) {
            return rawValue;
        }
    }
    return "";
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

function isLocalOrigin(origin) {
    return /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(String(origin || "").trim());
}

function withTimeout(task, ms, label, outerSignal) {
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    let timer = null;
    let work = null;
    const onOuterAbort = () => {
        if (controller) {
            controller.abort(outerSignal && outerSignal.reason ? outerSignal.reason : new Error(`${label} aborted`));
        }
    };

    if (outerSignal) {
        if (outerSignal.aborted) {
            onOuterAbort();
        } else {
            outerSignal.addEventListener("abort", onOuterAbort, { once: true });
        }
    }

    try {
        work = Promise.resolve(typeof task === "function" ? task(controller ? controller.signal : undefined) : task);
    } catch (err) {
        work = Promise.reject(err);
    }

    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => {
            if (controller) controller.abort(new Error(`${label} timed out after ${ms}ms`));
            reject(new Error(`${label} timed out after ${ms}ms`));
        }, ms);
    });

    return Promise.race([work, timeout]).finally(() => {
        if (timer !== null) clearTimeout(timer);
        if (outerSignal) outerSignal.removeEventListener("abort", onOuterAbort);
    });
}

export {
    ALLOWED_ORIGINS,
    EMAIL_RE,
    SLUG_RE,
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
    MEDIA_TOKEN_TTL_MS,
    MEDIA_KEY_RE,
    ALLOWED_TURNSTILE_HOSTNAMES,
    MEDIA_MIME_TYPES,
    corsHeaders,
    isLocalOrigin,
    toBase64Url,
    fromBase64Url,
    importHmacKey,
    normalizeClientIp,
    readLimitedBody,
    parseSingleByteRange,
    signMediaToken,
    verifyMediaToken,
    appendTokenToMediaUri,
    rewriteM3u8Playlist,
    escapeHtml,
    normalizeSlug,
    sha256Hex,
    hmacHex,
    getCookieValue,
    verifySecretToken,
    withTimeout
};
