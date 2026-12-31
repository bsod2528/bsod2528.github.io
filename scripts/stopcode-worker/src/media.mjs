import {
    ALLOWED_ORIGINS,
    MEDIA_KEY_RE,
    ALLOWED_TURNSTILE_HOSTNAMES,
    MEDIA_MIME_TYPES,
    MEDIA_TOKEN_TTL_MS,
    corsHeaders,
    getCookieValue,
    hmacHex,
    normalizeClientIp,
    readLimitedBody,
    parseSingleByteRange,
    signMediaToken,
    verifyMediaToken,
    withTimeout
} from "./utils.mjs";

const MEDIA_TOKEN_COOKIE = "bsod_media_token";

function buildMediaCookie(token) {
    const maxAge = Math.max(1, Math.floor(MEDIA_TOKEN_TTL_MS / 1000));
    return `${MEDIA_TOKEN_COOKIE}=${encodeURIComponent(token)}; Path=/media; HttpOnly; Secure; SameSite=None; Max-Age=${maxAge}`;
}

export async function handleMediaUnlock(request, env, stub) {
    const origin = request.headers.get("Origin") || "";
    const headers = corsHeaders(origin);

    if (!ALLOWED_ORIGINS.has(origin)) {
        return Response.json({ error: "Forbidden origin" }, { status: 403, headers });
    }

    const turnstileSecret = env.TURNSTILE_SECRET_KEY;
    const signingSecret = env.MEDIA_SIGNING_SECRET;
    if (!turnstileSecret || !signingSecret) {
        return Response.json(
            { error: "Turnstile media gate is not configured on the Worker yet." },
            { status: 503, headers }
        );
    }

    let bodyRead;
    try {
        bodyRead = await readLimitedBody(request, 4096);
    } catch (_) {
        return Response.json({ error: "Invalid request body" }, { status: 400, headers });
    }
    if (bodyRead.tooLarge) {
        return Response.json({ error: "Payload too large" }, { status: 413, headers });
    }
    if (bodyRead.empty) {
        return Response.json({ error: "Invalid JSON payload" }, { status: 400, headers });
    }

    let body;
    try {
        body = JSON.parse(bodyRead.text);
    } catch (_) {
        return Response.json({ error: "Invalid JSON payload" }, { status: 400, headers });
    }

    const turnstileToken = String(body?.turnstileToken || "").trim();
    if (!turnstileToken) {
        return Response.json({ error: "Missing Turnstile verification token" }, { status: 400, headers });
    }

    const rawClientIp = request.headers.get("CF-Connecting-IP") || "unknown";
    const normalizedIp = normalizeClientIp(rawClientIp);
    const unlockRateKey = `unlock:${await hmacHex(signingSecret, `unlock-rate:${normalizedIp}`)}`;
    if (!(await stub.checkUnlockRate(unlockRateKey))) {
        return Response.json(
            { error: "Too many verification attempts. Please wait a few minutes and try again." },
            { status: 429, headers }
        );
    }

    const verifyForm = new URLSearchParams();
    verifyForm.set("secret", turnstileSecret);
    verifyForm.set("response", turnstileToken);
    if (rawClientIp !== "unknown") {
        verifyForm.set("remoteip", rawClientIp);
    }

    let verifyData;
    try {
        const verifyRes = await withTimeout(
            (signal) => fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
                method: "POST",
                headers: { "Content-Type": "application/x-www-form-urlencoded" },
                body: verifyForm.toString(),
                signal
            }),
            8000,
            "Turnstile verify",
            request.signal
        );
        verifyData = await verifyRes.json();
    } catch (err) {
        console.error("Turnstile verification failed:", err && err.message ? err.message : "unknown error");
        return Response.json(
            { error: "Turnstile verification failed" },
            { status: 502, headers }
        );
    }

    if (!verifyData || verifyData.success !== true) {
        return Response.json(
            { error: "Human verification failed. Please retry.", codes: verifyData?.["error-codes"] || [] },
            { status: 403, headers }
        );
    }

    if (verifyData.hostname) {
        const verifiedHost = String(verifyData.hostname).trim().toLowerCase();
        if (!ALLOWED_TURNSTILE_HOSTNAMES.has(verifiedHost)) {
            return Response.json(
                { error: "Turnstile verification hostname mismatch." },
                { status: 403, headers }
            );
        }
    }

    const ipHash = (await hmacHex(signingSecret, `media-ip:${normalizedIp}`)).slice(0, 32);
    const { token, expiresAt } = await signMediaToken(signingSecret, ipHash);
    return Response.json(
        { ok: true, expiresAt },
        {
            headers: {
                ...headers,
                "Cache-Control": "no-store",
                "Set-Cookie": buildMediaCookie(token)
            }
        }
    );
}

const MAX_EDGE_CACHE_BYTES = 500 * 1024 * 1024;
const EDGE_WARM_TIMEOUT_MS = 45000;
const inFlightEdgeCache = new Set();

function applyCachedHitHeaders(cachedHeaders, baseHeaders, mediaCacheControl) {
    const outHeaders = new Headers(cachedHeaders);
    for (const [key, value] of Object.entries(baseHeaders)) {
        outHeaders.set(key, value);
    }
    outHeaders.set("Cache-Control", mediaCacheControl);
    outHeaders.set("Vary", "Origin");
    outHeaders.set("X-Media-Cache", "HIT");
    return outHeaders;
}

async function warmEdgeMediaCache(env, edgeCache, edgeCacheKey, objectKey, contentType) {
    if (!edgeCache || inFlightEdgeCache.has(edgeCacheKey)) return;
    inFlightEdgeCache.add(edgeCacheKey);
    let fullObj = null;
    let timer = null;
    let timedOut = false;
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    try {
        const timeoutPromise = new Promise((_, reject) => {
            timer = setTimeout(() => {
                timedOut = true;
                if (controller) controller.abort();
                if (fullObj && fullObj.body) {
                    fullObj.body.cancel().catch(() => {});
                }
                reject(new Error("Edge cache warm timed out"));
            }, EDGE_WARM_TIMEOUT_MS);
        });

        const warmWork = (async () => {
            fullObj = await env.MEDIA_BUCKET.get(objectKey);
            if (timedOut) {
                if (fullObj && fullObj.body) await fullObj.body.cancel().catch(() => {});
                fullObj = null;
                return;
            }
            if (!fullObj) return;
            if (typeof fullObj.size !== "number" || fullObj.size <= 0 || fullObj.size > MAX_EDGE_CACHE_BYTES) {
                if (fullObj.body) await fullObj.body.cancel().catch(() => {});
                fullObj = null;
                return;
            }
            const cacheHeaders = new Headers();
            cacheHeaders.set("Cache-Control", "public, max-age=86400");
            cacheHeaders.set("Content-Type", contentType);
            cacheHeaders.set("Accept-Ranges", "bytes");
            cacheHeaders.set("Content-Length", String(fullObj.size));
            if (fullObj.httpEtag) {
                cacheHeaders.set("ETag", fullObj.httpEtag);
            }
            const bodyStream = fullObj.body;
            fullObj = null;
            await edgeCache.put(
                new Request(edgeCacheKey, { method: "GET", signal: controller ? controller.signal : undefined }),
                new Response(bodyStream, { status: 200, headers: cacheHeaders })
            );
        })();

        await Promise.race([warmWork, timeoutPromise]);
    } catch (_) {
        if (fullObj && fullObj.body) {
            await fullObj.body.cancel().catch(() => {});
        }
    } finally {
        if (timer !== null) clearTimeout(timer);
        inFlightEdgeCache.delete(edgeCacheKey);
    }
}

export async function handleMediaServe(request, env, ctx, url) {
    const origin = request.headers.get("Origin") || "";
    const baseHeaders = {
        ...corsHeaders(origin),
        "Cache-Control": "private, no-store"
    };

    if (origin && !ALLOWED_ORIGINS.has(origin)) {
        return Response.json({ error: "Forbidden origin" }, { status: 403, headers: baseHeaders });
    }

    if (!env.MEDIA_BUCKET) {
        return Response.json(
            { error: "MEDIA_BUCKET R2 binding is not configured yet." },
            { status: 503, headers: baseHeaders }
        );
    }

    const signingSecret = env.MEDIA_SIGNING_SECRET;
    if (!signingSecret) {
        return Response.json(
            { error: "Media signing secret is not configured on the Worker yet." },
            { status: 503, headers: baseHeaders }
        );
    }

    const authHeader = request.headers.get("Authorization") || "";
    const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const cookieToken = getCookieValue(request, MEDIA_TOKEN_COOKIE);
    const providedToken = String(bearer || cookieToken || "").trim();
    const normalizedIp = normalizeClientIp(request.headers.get("CF-Connecting-IP"));
    const verificationSecrets = [signingSecret, env.MEDIA_SIGNING_SECRET_PREVIOUS].filter(Boolean);
    let tokenValid = false;
    for (const candidateSecret of verificationSecrets) {
        const expectedIpHash = (await hmacHex(candidateSecret, `media-ip:${normalizedIp}`)).slice(0, 32);
        if (await verifyMediaToken(providedToken, candidateSecret, expectedIpHash)) {
            tokenValid = true;
            break;
        }
    }

    if (!tokenValid) {
        return Response.json({ error: "Unauthorized" }, { status: 401, headers: baseHeaders });
    }

    let rawKey = url.pathname.slice("/media/".length);
    try {
        rawKey = decodeURIComponent(rawKey);
    } catch (_) {
        return Response.json({ error: "Invalid media path" }, { status: 400, headers: baseHeaders });
    }

    const objectKey = rawKey.replace(/^\/+/, "");
    if (
        !MEDIA_KEY_RE.test(objectKey) ||
        objectKey !== objectKey.trim() ||
        objectKey.includes("//") ||
        objectKey.includes("\\") ||
        /(?:^|\/)\.\.?(?:\/|$)/.test(objectKey)
    ) {
        return Response.json({ error: "Invalid media key" }, { status: 400, headers: baseHeaders });
    }

    const lastSlash = objectKey.lastIndexOf("/");
    const lastDot = objectKey.lastIndexOf(".");
    if (lastDot <= lastSlash + 1) {
        return Response.json({ error: "Invalid media key" }, { status: 400, headers: baseHeaders });
    }
    const ext = objectKey.slice(lastDot + 1).toLowerCase();
    const contentType = MEDIA_MIME_TYPES[ext];
    if (!contentType) {
        return Response.json({ error: "Unsupported media type" }, { status: 403, headers: baseHeaders });
    }

    const isEdgeCacheable = ext !== "key" && typeof caches !== "undefined" && caches.default;
    const edgeCache = isEdgeCacheable ? caches.default : null;
    const edgeCacheKey = isEdgeCacheable
        ? new URL(`/__r2cache/v2/${encodeURI(objectKey)}`, url.origin).toString()
        : "";

    if (ext === "m3u8") {
        let rawText = null;
        let etag = "";
        let cacheStatus = "MISS";

        if (edgeCache) {
            const cachedPlaylist = await edgeCache.match(new Request(edgeCacheKey, { method: "GET" }));
            if (cachedPlaylist) {
                rawText = await cachedPlaylist.text();
                etag = cachedPlaylist.headers.get("ETag") || "";
                cacheStatus = "HIT";
            }
        }

        if (rawText === null) {
            const obj = await env.MEDIA_BUCKET.get(objectKey);
            if (!obj) {
                return Response.json({ error: "Not found" }, { status: 404, headers: baseHeaders });
            }
            etag = obj.httpEtag || "";
            rawText = await obj.text();
            if (edgeCache && ctx && typeof ctx.waitUntil === "function") {
                const playlistHeaders = new Headers({
                    "Content-Type": contentType,
                    "Cache-Control": "public, max-age=60"
                });
                if (etag) playlistHeaders.set("ETag", etag);
                ctx.waitUntil(
                    edgeCache.put(
                        new Request(edgeCacheKey, { method: "GET" }),
                        new Response(rawText, { status: 200, headers: playlistHeaders })
                    ).catch(() => {})
                );
            }
        }

        // Auth is carried by the HttpOnly cookie / Authorization header, so playlists
        // are returned as stored rather than injecting credentials into every segment URI.
        const bodyBytes = new TextEncoder().encode(rawText);
        const playlistRespHeaders = {
            ...baseHeaders,
            "Content-Type": contentType,
            "Content-Length": String(bodyBytes.byteLength)
        };
        if (edgeCache) playlistRespHeaders["X-Media-Cache"] = cacheStatus;
        if (etag) playlistRespHeaders["ETag"] = etag;
        return new Response(request.method === "HEAD" ? null : bodyBytes, {
            status: 200,
            headers: playlistRespHeaders
        });
    }

    const mediaCacheControl = ext === "key" ? "private, no-store" : "private, max-age=3600";
    const rangeHeader = request.headers.get("range") || "";
    const hasRange = Boolean(rangeHeader);

    if (edgeCache) {
        const matchHeaders = new Headers();
        if (hasRange) {
            matchHeaders.set("Range", rangeHeader);
        }
        const cached = await edgeCache.match(
            new Request(edgeCacheKey, { method: "GET", headers: matchHeaders })
        );
        if (cached) {
            if (request.method === "HEAD" && cached.body) {
                cached.body.cancel().catch(() => {});
            }
            return new Response(request.method === "HEAD" ? null : cached.body, {
                status: cached.status,
                headers: applyCachedHitHeaders(cached.headers, baseHeaders, mediaCacheControl)
            });
        }
    }

    if (request.method === "HEAD") {
        let meta;
        try {
            meta = await env.MEDIA_BUCKET.head(objectKey);
        } catch (_) {
            return Response.json({ error: "Upstream media storage error" }, { status: 502, headers: baseHeaders });
        }
        if (!meta) {
            return Response.json({ error: "Not found" }, { status: 404, headers: baseHeaders });
        }
        const headHeaders = new Headers(baseHeaders);
        headHeaders.set("Cache-Control", mediaCacheControl);
        headHeaders.set("Content-Type", contentType);
        headHeaders.set("Accept-Ranges", "bytes");
        headHeaders.set("Vary", "Origin");
        if (meta.httpEtag) {
            headHeaders.set("ETag", meta.httpEtag);
        }
        if (edgeCache) {
            headHeaders.set("X-Media-Cache", "MISS");
        }
        if (hasRange) {
            const parsed = parseSingleByteRange(rangeHeader, meta.size);
            if (parsed) {
                if (!parsed.satisfiable) {
                    const total = typeof meta.size === "number" ? meta.size : 0;
                    headHeaders.set("Content-Range", `bytes */${total}`);
                    return new Response(null, { status: 416, headers: headHeaders });
                }
                headHeaders.set("Content-Range", `bytes ${parsed.start}-${parsed.end}/${meta.size}`);
                headHeaders.set("Content-Length", String(parsed.length));
                return new Response(null, { status: 206, headers: headHeaders });
            }
        }
        if (typeof meta.size === "number") {
            headHeaders.set("Content-Length", String(meta.size));
        }
        return new Response(null, { status: 200, headers: headHeaders });
    }

    let obj;
    try {
        obj = await env.MEDIA_BUCKET.get(objectKey, hasRange ? { range: request.headers } : undefined);
    } catch (err) {
        const msg = String(err?.message || "");
        if (hasRange && /range|416|10039|satisfiable/i.test(msg)) {
            let total = 0;
            try {
                const meta = await env.MEDIA_BUCKET.head(objectKey);
                if (!meta) {
                    return Response.json({ error: "Not found" }, { status: 404, headers: baseHeaders });
                }
                if (typeof meta.size === "number") total = meta.size;
            } catch (_) {}
            return new Response(null, {
                status: 416,
                headers: {
                    ...baseHeaders,
                    "Content-Range": `bytes */${total}`
                }
            });
        }
        return Response.json({ error: "Upstream media storage error" }, { status: 502, headers: baseHeaders });
    }
    if (!obj) {
        return Response.json({ error: "Not found" }, { status: 404, headers: baseHeaders });
    }

    const parsedRange = hasRange ? parseSingleByteRange(rangeHeader, obj.size) : null;
    if (hasRange && (
        obj.size === 0 ||
        (obj.range && Number(obj.range.length) === 0) ||
        (parsedRange && !parsedRange.satisfiable)
    )) {
        if (obj.body) await obj.body.cancel().catch(() => {});
        const total = typeof obj.size === "number" ? obj.size : 0;
        return new Response(null, {
            status: 416,
            headers: {
                ...baseHeaders,
                "Content-Range": `bytes */${total}`
            }
        });
    }

    const respHeaders = new Headers(baseHeaders);
    respHeaders.set("Cache-Control", mediaCacheControl);
    respHeaders.set("Content-Type", contentType);
    respHeaders.set("Accept-Ranges", "bytes");
    respHeaders.set("Vary", "Origin");
    if (obj.httpEtag) {
        respHeaders.set("ETag", obj.httpEtag);
    }
    if (edgeCache) {
        respHeaders.set("X-Media-Cache", "MISS");
    }

    if (hasRange && obj.range && typeof obj.size === "number" && obj.size > 0 && Number(obj.range.length) > 0) {
        const offset = Number(obj.range.offset) || 0;
        const length = Number(obj.range.length) || 0;
        const end = Math.max(offset, offset + length - 1);
        const isTinyProbe = Boolean(parsedRange && parsedRange.isBounded && parsedRange.length < 8192);

        if (
            edgeCache &&
            !isTinyProbe &&
            obj.size <= MAX_EDGE_CACHE_BYTES &&
            ctx &&
            typeof ctx.waitUntil === "function"
        ) {
            ctx.waitUntil(warmEdgeMediaCache(env, edgeCache, edgeCacheKey, objectKey, contentType));
        }

        respHeaders.set("Content-Range", `bytes ${offset}-${end}/${obj.size}`);
        respHeaders.set("Content-Length", String(length));
        return new Response(obj.body, {
            status: 206,
            headers: respHeaders
        });
    }

    let responseBody = obj.body;
    if (
        edgeCache &&
        !hasRange &&
        typeof obj.size === "number" &&
        obj.size > 0 &&
        obj.size <= MAX_EDGE_CACHE_BYTES &&
        ctx &&
        typeof ctx.waitUntil === "function"
    ) {
        ctx.waitUntil(warmEdgeMediaCache(env, edgeCache, edgeCacheKey, objectKey, contentType));
    }

    if (typeof obj.size === "number") {
        respHeaders.set("Content-Length", String(obj.size));
    }

    return new Response(responseBody, {
        status: 200,
        headers: respHeaders
    });
}
