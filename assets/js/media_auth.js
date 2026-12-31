(function () {
    const TOKEN_STORAGE_KEY = "bsod-media-token";
    const QUALITY_STORAGE_KEY = "bsod-media-quality";
    const PROBE_STORAGE_KEY = "bsod-media-probe-mbps";
    const PROBE_TTL_MS = 5 * 60 * 1000;
    const TOKEN_REFRESH_BUFFER_MS = 60000;
    const AUTO_4K_MIN_MBPS = 45;
    const TURNSTILE_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    const HLS_SRC = "/assets/js/vendor/hls.min.js?v=1.7.5";
    const DEFAULT_MEDIA_BASE = "https://api.bsod2528.site/media";
    const DEFAULT_UNLOCK_URL = "https://api.bsod2528.site/media/unlock";

    const scriptPromises = new Map();
    const videoHlsMap = new WeakMap();
    const unlockPromises = new Map();
    let renderQueue = Promise.resolve();

    function waitForGlobal(isReady, timeoutMs = 4000) {
        if (isReady()) return Promise.resolve();
        return new Promise((resolve, reject) => {
            const deadline = Date.now() + timeoutMs;
            function poll() {
                if (isReady()) {
                    resolve();
                } else if (Date.now() >= deadline) {
                    reject(new Error("Script global unavailable"));
                } else {
                    setTimeout(poll, 30);
                }
            }
            poll();
        });
    }

    function loadExternalScript(src, isReady) {
        if (isReady()) return Promise.resolve();
        if (scriptPromises.has(src)) return scriptPromises.get(src);

        const promise = new Promise((resolve, reject) => {
            let script = document.querySelector(`script[src="${src}"]`);
            let created = false;
            if (!script) {
                created = true;
                script = document.createElement("script");
                script.src = src;
                script.async = true;
                script.defer = true;
                document.head.appendChild(script);
            }
            script.addEventListener("load", () => {
                waitForGlobal(isReady).then(resolve, reject);
            }, { once: true });
            script.addEventListener("error", () => {
                if (created) script.remove();
                reject(new Error(`Failed to load ${src}`));
            }, { once: true });
        }).catch((err) => {
            scriptPromises.delete(src);
            throw err;
        });

        scriptPromises.set(src, promise);
        return promise;
    }

    function loadTurnstile() {
        return loadExternalScript(
            TURNSTILE_SRC,
            () => Boolean(window.turnstile && typeof window.turnstile.render === "function")
        );
    }

    function loadHls() {
        return loadExternalScript(HLS_SRC, () => Boolean(window.Hls));
    }

    function getCachedToken() {
        try {
            const raw = sessionStorage.getItem(TOKEN_STORAGE_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (
                parsed &&
                parsed.token === "cookie-session" &&
                typeof parsed.expiresAt === "number" &&
                parsed.expiresAt - Date.now() > TOKEN_REFRESH_BUFFER_MS
            ) {
                return parsed.token;
            }
            sessionStorage.removeItem(TOKEN_STORAGE_KEY);
        } catch (_) {}
        return null;
    }

    function saveCachedToken(token, expiresAt) {
        try {
            const exp = Number.isFinite(Number(expiresAt)) ? Number(expiresAt) : Date.now() + 2 * 60 * 60 * 1000;
            sessionStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify({ token, expiresAt: exp }));
        } catch (_) {}
    }

    function clearCachedToken() {
        try {
            sessionStorage.removeItem(TOKEN_STORAGE_KEY);
        } catch (_) {}
    }

    function getSavedQualityMode() {
        try {
            const val = sessionStorage.getItem(QUALITY_STORAGE_KEY);
            if (val === "auto" || val === "4k" || val === "1080p") return val;
        } catch (_) {}
        return "auto";
    }

    function getPreferredTier() {
        return getSavedQualityMode() === "4k" ? "4k" : "1080p";
    }

    function saveQualityMode(mode) {
        try {
            sessionStorage.setItem(QUALITY_STORAGE_KEY, mode);
        } catch (_) {}
    }

    function getCachedProbeMbps() {
        try {
            const raw = sessionStorage.getItem(PROBE_STORAGE_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (
                parsed &&
                typeof parsed.mbps === "number" &&
                Number.isFinite(parsed.mbps) &&
                typeof parsed.ts === "number" &&
                Date.now() - parsed.ts < PROBE_TTL_MS
            ) {
                return parsed.mbps;
            }
            sessionStorage.removeItem(PROBE_STORAGE_KEY);
        } catch (_) {}
        return null;
    }

    function saveCachedProbeMbps(mbps) {
        try {
            if (typeof mbps === "number" && Number.isFinite(mbps)) {
                sessionStorage.setItem(PROBE_STORAGE_KEY, JSON.stringify({ mbps, ts: Date.now() }));
            }
        } catch (_) {}
    }

    function canAttemptAuto4k() {
        const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
        if (conn) {
            if (conn.saveData) return false;
            if (typeof conn.downlink === "number" && conn.downlink > 0 && conn.downlink < 10) {
                return false;
            }
        }
        return true;
    }

    async function measureProbeMbps(probeUrl, signal) {
        const started = performance.now();
        const res = await fetch(probeUrl, {
            headers: { Range: "bytes=0-524287" },
            credentials: "include",
            signal
        });
        if (!res.ok) {
            const err = new Error(`Probe HTTP ${res.status}`);
            err.status = res.status;
            throw err;
        }
        const buf = await res.arrayBuffer();
        const elapsedSec = Math.max((performance.now() - started) / 1000, 0.005);
        return (buf.byteLength * 8) / elapsedSec / 1e6;
    }

    function getTurnstileTheme() {
        return document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
    }

    function isHlsUrl(url) {
        return String(url || "").split("?")[0].split("#")[0].toLowerCase().endsWith(".m3u8");
    }

    function buildAuthedUrl(base, key, token) {
        if (!key) return "";
        void token;
        const cleanBase = String(base || DEFAULT_MEDIA_BASE).replace(/\/+$/, "");
        const cleanKey = String(key).replace(/^\/+/, "");
        const encodedKey = cleanKey.split("/").map((seg) => encodeURIComponent(seg)).join("/");
        // Media auth is carried by the HttpOnly cookie set at unlock, never in the URL.
        return `${cleanBase}/${encodedKey}`;
    }

    function resolveVideoKey(videoEl, tier) {
        if (!videoEl) return "";
        const sdKey = videoEl.getAttribute("data-protected-src-1080p") || "";
        const hdKey = videoEl.getAttribute("data-protected-src") || "";
        const chosen = tier || getPreferredTier();
        if (chosen === "1080p" && sdKey) return sdKey;
        return hdKey || sdKey || "";
    }

    async function probeAuthFailure(url, onUnauthorized, signal) {
        if (!url || typeof onUnauthorized !== "function") return;
        try {
            const res = await fetch(url, { method: "HEAD", credentials: "include", signal });
            if (res.status === 401) {
                onUnauthorized();
            }
        } catch (_) {}
    }

    function destroyVideoHls(video, hlsInstances) {
        if (!video) return;
        const existing = videoHlsMap.get(video);
        if (existing) {
            videoHlsMap.delete(video);
            if (hlsInstances) hlsInstances.delete(existing);
            try {
                existing.destroy();
            } catch (_) {}
        }
    }

    async function attachVideoSource({ video, url, hlsInstances, signal, onUnauthorized }) {
        if (!video || !url || (signal && signal.aborted)) return;

        destroyVideoHls(video, hlsInstances);
        const listenerOpts = signal ? { signal } : undefined;

        if (isHlsUrl(url)) {
            if (video.canPlayType("application/vnd.apple.mpegurl")) {
                video.src = url;
                if (typeof onUnauthorized === "function") {
                    video.addEventListener("error", () => {
                        probeAuthFailure(url, onUnauthorized, signal);
                    }, listenerOpts);
                }
                return;
            }

            try {
                await loadHls();
            } catch (_) {
                if (signal && signal.aborted) return;
                video.src = url;
                return;
            }

            if (signal && signal.aborted) return;

            if (window.Hls && window.Hls.isSupported()) {
                const hls = new window.Hls({
                    xhrSetup: (xhr) => {
                        xhr.withCredentials = true;
                    }
                });
                videoHlsMap.set(video, hls);
                if (hlsInstances) hlsInstances.add(hls);
                if (signal) {
                    signal.addEventListener("abort", () => {
                        if (videoHlsMap.get(video) === hls) {
                            destroyVideoHls(video, hlsInstances);
                        } else {
                            if (hlsInstances) hlsInstances.delete(hls);
                            try { hls.destroy(); } catch (_) {}
                        }
                    }, { once: true });
                }
                hls.on(window.Hls.Events.ERROR, (_event, data) => {
                    if (signal && signal.aborted) return;
                    if (data && data.response && data.response.code === 401) {
                        if (typeof onUnauthorized === "function") onUnauthorized();
                        return;
                    }
                    if (data && data.fatal) {
                        if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR && !hls._bsodRetriedNet) {
                            hls._bsodRetriedNet = true;
                            hls.startLoad();
                        } else if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR && !hls._bsodRetriedMedia) {
                            hls._bsodRetriedMedia = true;
                            hls.recoverMediaError();
                        }
                    }
                });
                hls.loadSource(url);
                hls.attachMedia(video);
                const parentSlide = video.closest(".lg-slide");
                if (parentSlide && !parentSlide.classList.contains("is-active") && video.hasAttribute("autoplay")) {
                    video.removeAttribute("autoplay");
                    if (!video.paused) video.pause();
                }
                return;
            }
        }

        video.src = url;
        if (typeof onUnauthorized === "function") {
            video.addEventListener("error", () => {
                probeAuthFailure(url, onUnauthorized, signal);
            }, listenerOpts);
        }
    }

    function hydrateProtectedImage(img, url, backdropSelector, { signal, onUnauthorized } = {}) {
        if (!img || !url) return;
        img.loading = "eager";
        img.referrerPolicy = "no-referrer";
        const backdrop = backdropSelector && img.parentElement
            ? img.parentElement.querySelector(backdropSelector)
            : null;
        const syncBackdrop = () => {
            if (!backdrop || (signal && signal.aborted)) return;
            backdrop.loading = "eager";
            backdrop.referrerPolicy = "no-referrer";
            if (backdrop.getAttribute("src") !== url) {
                backdrop.src = url;
            }
        };

        if (img.getAttribute("src") !== url) {
            if (backdrop) {
                img.addEventListener("load", syncBackdrop, { once: true, signal });
            }
            if (typeof onUnauthorized === "function") {
                img.addEventListener("error", () => {
                    probeAuthFailure(url, onUnauthorized, signal);
                }, { once: true, signal });
            }
            img.src = url;
            if (img.complete && img.naturalWidth > 0) {
                syncBackdrop();
            }
        } else if (backdrop && backdrop.getAttribute("src") !== url) {
            syncBackdrop();
        }
    }

    async function exchangeTurnstileToken({ unlockUrl, turnstileToken }) {
        const targetUrl = unlockUrl || DEFAULT_UNLOCK_URL;
        const cached = getCachedToken();
        if (cached) {
            return { token: cached };
        }
        if (unlockPromises.has(targetUrl)) {
            return unlockPromises.get(targetUrl);
        }

        const promise = (async () => {
            const res = await fetch(targetUrl, {
                method: "POST",
                credentials: "include",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ turnstileToken })
            });
            const data = await res.json().catch(() => null);
            if (!res.ok || !data || !data.ok) {
                throw new Error((data && data.error) || "verification failed");
            }
            const expiresAt = Number.isFinite(Number(data.expiresAt))
                ? Number(data.expiresAt)
                : Date.now() + 2 * 60 * 60 * 1000;
            // The real bearer token stays in the HttpOnly cookie; keep only a
            // non-sensitive sentinel in sessionStorage to track the unlocked state.
            const sessionToken = "cookie-session";
            saveCachedToken(sessionToken, expiresAt);
            window.dispatchEvent(new CustomEvent("bsod:media-unlocked", {
                detail: { token: sessionToken, expiresAt }
            }));
            return { token: sessionToken, expiresAt };
        })().finally(() => {
            unlockPromises.delete(targetUrl);
        });

        unlockPromises.set(targetUrl, promise);
        return promise;
    }

    function createTurnstileInstance({ container, siteKey, signal, onVerified, onStatus, onError, onExpired }) {
        let widgetId = null;
        let removed = false;
        let mounting = false;
        let mountGeneration = 0;

        function remove() {
            removed = true;
            mountGeneration += 1;
            if (widgetId !== null && window.turnstile && typeof window.turnstile.remove === "function") {
                try {
                    window.turnstile.remove(widgetId);
                } catch (_) {}
            }
            widgetId = null;
            if (container) {
                container.textContent = "";
            }
        }

        function reset(statusMsg) {
            if (removed || (signal && signal.aborted)) return;
            if (widgetId !== null && window.turnstile && typeof window.turnstile.reset === "function") {
                if (typeof onStatus === "function" && statusMsg !== undefined) {
                    onStatus(statusMsg, false, false);
                }
                try {
                    window.turnstile.reset(widgetId);
                    return;
                } catch (_) {
                    widgetId = null;
                }
            }
            mount(false);
        }

        function mount(preserveStatus) {
            if (removed || !container || mounting || (signal && signal.aborted)) return;
            if (!siteKey) {
                if (typeof onError === "function") {
                    onError("turnstile site key is not configured", false);
                }
                return;
            }
            if (widgetId !== null && window.turnstile) {
                reset(preserveStatus ? undefined : "");
                return;
            }

            removed = false;
            mounting = true;
            const gen = ++mountGeneration;
            if (!preserveStatus && typeof onStatus === "function") {
                onStatus("loading verification...", false, false);
            }

            renderQueue = renderQueue
                .catch(() => {})
                .then(() => loadTurnstile())
                .then(() => {
                    if (removed || gen !== mountGeneration || (signal && signal.aborted) || !document.contains(container)) {
                        return;
                    }
                    if (!window.turnstile || typeof window.turnstile.render !== "function") {
                        throw new Error("verification widget unavailable");
                    }

                    container.textContent = "";
                    const slot = document.createElement("div");
                    slot.className = "lg-turnstile-slot";
                    container.appendChild(slot);

                    if (!preserveStatus && typeof onStatus === "function") {
                        onStatus("", false, false);
                    }

                    widgetId = window.turnstile.render(slot, {
                        sitekey: siteKey,
                        theme: getTurnstileTheme(),
                        callback: async (turnstileToken) => {
                            if (removed || gen !== mountGeneration || (signal && signal.aborted)) return;
                            if (typeof onVerified === "function") {
                                await onVerified(turnstileToken);
                            }
                        },
                        "error-callback": (code) => {
                            if (removed || gen !== mountGeneration) return;
                            if (typeof onError === "function") {
                                onError(
                                    code
                                        ? `verification error (${code}) — check allowed domain or retry`
                                        : "verification error",
                                    true
                                );
                            }
                        },
                        "expired-callback": () => {
                            if (removed || gen !== mountGeneration) return;
                            if (typeof onExpired === "function") {
                                onExpired();
                            }
                        }
                    });
                })
                .catch((err) => {
                    if (!removed && gen === mountGeneration && !(signal && signal.aborted) && typeof onError === "function") {
                        onError((err && err.message) || "failed to load verification widget", true);
                    }
                })
                .finally(() => {
                    mounting = false;
                });
        }

        if (signal) {
            signal.addEventListener("abort", remove, { once: true });
        }

        return {
            mount,
            reset,
            remove,
            isActive: () => !removed && widgetId !== null
        };
    }

    window.bsodMediaAuth = {
        DEFAULT_MEDIA_BASE,
        DEFAULT_UNLOCK_URL,
        AUTO_4K_MIN_MBPS,
        loadTurnstile,
        loadHls,
        exchangeTurnstileToken,
        createTurnstileInstance,
        getCachedToken,
        saveCachedToken,
        clearCachedToken,
        getSavedQualityMode,
        getPreferredTier,
        saveQualityMode,
        getCachedProbeMbps,
        saveCachedProbeMbps,
        canAttemptAuto4k,
        measureProbeMbps,
        getTurnstileTheme,
        isHlsUrl,
        buildAuthedUrl,
        resolveVideoKey,
        probeAuthFailure,
        destroyVideoHls,
        attachVideoSource,
        hydrateProtectedImage
    };
})();
