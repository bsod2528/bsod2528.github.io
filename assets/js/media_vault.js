(function () {
    const VIEW_STORAGE_KEY = "bsod-media-vault-view";

    let activeVaultCleanup = null;

    function getAuth() {
        return window.bsodMediaAuth || {};
    }

    function readToken() {
        return (getAuth().getCachedToken && getAuth().getCachedToken()) || "";
    }

    function formatAudioTime(sec) {
        if (!Number.isFinite(sec) || sec < 0) return "--:--";
        const m = Math.floor(sec / 60);
        const s = Math.floor(sec % 60);
        return `${m}:${String(s).padStart(2, "0")}`;
    }

    function buildAudioTrackMeta(card, src) {
        const pageUrl = card.getAttribute("data-href") || window.location.pathname;
        const links = [{ label: "page", url: pageUrl, external: false }];
        if (card.dataset.spotify) links.push({ label: "spotify", url: card.dataset.spotify, external: true });
        if (card.dataset.youtube) links.push({ label: "yt music", url: card.dataset.youtube, external: true });
        if (card.dataset.apple) links.push({ label: "apple", url: card.dataset.apple, external: true });
        if (card.dataset.tidal) links.push({ label: "tidal", url: card.dataset.tidal, external: true });
        return {
            src: src || "",
            title: card.getAttribute("data-title") || "audio snippet",
            subtitle: card.getAttribute("data-subtitle") || "",
            pageUrl,
            links
        };
    }

    function shuffleInPlace(arr) {
        for (let i = arr.length - 1; i > 0; i -= 1) {
            const j = Math.floor(Math.random() * (i + 1));
            const tmp = arr[i];
            arr[i] = arr[j];
            arr[j] = tmp;
        }
        return arr;
    }

    function interleaveVaultCards(rawCards) {
        const buckets = { cover: [], frame: [], audio: [], music: [], video: [], locked: [] };
        rawCards.forEach((card) => {
            if (card.classList.contains("mv-card--audio")) {
                buckets.audio.push(card);
            } else if (card.dataset.mvProtected === "true") {
                buckets.locked.push(card);
            } else if (card.classList.contains("mv-card--video")) {
                buckets.video.push(card);
            } else if (card.classList.contains("mv-card--music")) {
                buckets.music.push(card);
            } else if (card.classList.contains("mv-card--cover")) {
                buckets.cover.push(card);
            } else {
                buckets.frame.push(card);
            }
        });

        Object.keys(buckets).forEach((key) => shuffleInPlace(buckets[key]));

        const cycle = ["cover", "frame", "audio", "music", "frame", "cover", "video", "frame", "locked"];
        const out = [];
        let added = true;
        while (added) {
            added = false;
            for (const key of cycle) {
                if (buckets[key].length > 0) {
                    out.push(buckets[key].shift());
                    added = true;
                }
            }
        }
        return out;
    }

    function nudgeVerificationGate() {
        const gate = document.getElementById("mv-gate");
        if (!gate) return;
        gate.hidden = false;
        gate.scrollIntoView({ behavior: "smooth", block: "center" });
        const card = gate.querySelector(".lg-gate-card");
        if (!card) return;
        card.classList.remove("is-nudged");
        void card.offsetWidth;
        card.classList.add("is-nudged");
    }

    function initMediaVault(signal) {
        if (typeof activeVaultCleanup === "function") {
            activeVaultCleanup();
            activeVaultCleanup = null;
        }

        const activeSignal = signal || window.bsodCurrentSignal;
        const wrap = document.getElementById("mv-wrap") || document.querySelector(".mv-wrap");
        const sheet = document.getElementById("mv-sheet");
        const grid = document.getElementById("mv-grid");
        if (!wrap || !sheet || !grid) return;

        if (typeof window.bsodAutoFocusCovers === "function") {
            window.bsodAutoFocusCovers(wrap, ".mv-banner-img", activeSignal);
        } else {
            document.addEventListener("DOMContentLoaded", () => {
                if (typeof window.bsodAutoFocusCovers === "function") {
                    window.bsodAutoFocusCovers(wrap, ".mv-banner-img", activeSignal);
                }
            }, { once: true, signal: activeSignal });
        }

        const mediaBase = (wrap.getAttribute("data-media-base") || "https://api.bsod2528.site/media").replace(/\/+$/, "");
        const cards = interleaveVaultCards(Array.from(grid.querySelectorAll(".mv-card")));
        const frag = document.createDocumentFragment();
        cards.forEach((card) => frag.appendChild(card));
        grid.appendChild(frag);
        const tabs = Array.from(sheet.querySelectorAll(".mv-tab[data-mv-cat]"));
        const viewBtns = Array.from(sheet.querySelectorAll(".mv-view-btn[data-mv-view]"));
        const searchInput = document.getElementById("mv-search-input");
        const visibleCountEl = document.getElementById("mv-visible-count");
        const emptyEl = document.getElementById("mv-empty");
        const slideshowBtn = document.getElementById("mv-slideshow-btn");

        const localAbort = new AbortController();
        const combinedSignal = localAbort.signal;
        if (activeSignal) {
            if (activeSignal.aborted) return;
            activeSignal.addEventListener("abort", () => cleanupVault(), { once: true });
        }

        let currentCat = "all";
        let currentQuery = "";
        let activeLightboxCleanup = null;
        let lightboxAbort = null;
        let visibleCards = cards.slice();
        let activeToken = readToken();
        let masonryRaf = null;
        let lastMasonryWidth = 0;
        const measuredCardHeights = new WeakMap();
        let masonryObserver = null;
        let hoveredCard = null;
        let hoverDimTimer = null;
        const audioEntries = [];
        let unsubAudioDock = null;
        const doodlePool = [];
        const sessionSalt = Math.random().toString(36).slice(2, 10);

        function clearGapDoodles() {
            while (doodlePool.length > 0) {
                const el = doodlePool.pop();
                if (el && el.parentNode === grid) {
                    grid.removeChild(el);
                }
            }
        }

        function createDoodleEl() {
            const el = document.createElement("div");
            el.className = "mv-gap-doodle";
            el.setAttribute("aria-hidden", "true");
            return el;
        }

        function renderDoodleSlots(slots) {
            const renderSvg = window.bsodRenderVaultDoodleSvg;
            if (typeof renderSvg !== "function" || slots.length === 0) {
                clearGapDoodles();
                return;
            }
            while (doodlePool.length > slots.length) {
                const extra = doodlePool.pop();
                if (extra && extra.parentNode === grid) {
                    grid.removeChild(extra);
                }
            }
            while (doodlePool.length < slots.length) {
                const node = createDoodleEl();
                doodlePool.push(node);
                grid.appendChild(node);
            }
            slots.forEach((slot, idx) => {
                const el = doodlePool[idx];
                if (!el) return;
                if (slot.positioned) {
                    el.style.width = `${slot.w}px`;
                    el.style.height = `${slot.h}px`;
                    el.style.left = `${slot.x}px`;
                    el.style.top = `${slot.y}px`;
                } else {
                    el.style.width = "";
                    el.style.height = "";
                    el.style.left = "";
                    el.style.top = "";
                }
                const targetW = slot.w || el.clientWidth || 240;
                const targetH = slot.h || el.clientHeight || 160;
                const key = `${slot.signature}|${slot.col}|${idx}|${Math.round(targetW / 10)}|${Math.round(targetH / 10)}`;
                if (el.dataset.doodleKey !== key) {
                    el.dataset.doodleKey = key;
                    el.innerHTML = renderSvg({
                        w: targetW,
                        h: targetH,
                        col: slot.col,
                        slotIndex: idx,
                        signature: slot.signature
                    });
                }
            });
        }

        function syncGridDoodles() {
            if (sheet.getAttribute("data-view") !== "grid" || visibleCards.length === 0) {
                if (sheet.getAttribute("data-view") === "grid") clearGapDoodles();
                return;
            }
            const colStr = window.getComputedStyle(grid).gridTemplateColumns || "";
            const cols = colStr.trim() ? colStr.trim().split(/\s+/).length : 1;
            const remainder = visibleCards.length % cols;
            if (cols <= 1 || remainder === 0) {
                clearGapDoodles();
                return;
            }
            const trailing = cols - remainder;
            const refCard = visibleCards[visibleCards.length - 1];
            const slotW = refCard ? refCard.offsetWidth : 280;
            const slotH = Math.max(110, refCard ? refCard.offsetHeight : 160);
            const sig = `grid|${sessionSalt}|${currentCat}|${currentQuery.trim()}|${visibleCards.length}|${cols}`;
            const slots = [];
            for (let i = 0; i < trailing; i += 1) {
                slots.push({
                    positioned: false,
                    col: remainder + i,
                    w: slotW,
                    h: slotH,
                    signature: sig
                });
            }
            renderDoodleSlots(slots);
        }

        grid.__bsodGalleryCtrl = {
            hasQuality: false,
            getQualityController: () => null,
            subscribeQuality: () => () => {},
            getVideoUrl(videoEl) {
                if (!videoEl) return "";
                const auth = getAuth();
                const resolvedTier = auth.getPreferredTier ? auth.getPreferredTier() : "1080p";
                const key = auth.resolveVideoKey ? auth.resolveVideoKey(videoEl, resolvedTier) : "";
                if (key) {
                    const tok = activeToken || readToken();
                    if (!tok) return "";
                    return auth.buildAuthedUrl ? auth.buildAuthedUrl(mediaBase, key, tok) : "";
                }
                return videoEl.currentSrc || videoEl.getAttribute("src") || "";
            },
            getImageUrl(imgEl) {
                if (!imgEl) return "";
                const auth = getAuth();
                const key = imgEl.getAttribute("data-protected-src");
                if (key) {
                    const tok = activeToken || readToken();
                    return tok && auth.buildAuthedUrl ? auth.buildAuthedUrl(mediaBase, key, tok) : "";
                }
                return imgEl.currentSrc || imgEl.getAttribute("src") || "";
            },
            getPosterUrl(videoEl) {
                if (!videoEl) return "";
                return videoEl.getAttribute("poster") || "";
            },
            getAudioUrl(audioEl) {
                if (!audioEl) return "";
                const auth = getAuth();
                const key = audioEl.getAttribute("data-protected-src");
                if (key) {
                    const tok = activeToken || readToken();
                    return tok && auth.buildAuthedUrl ? auth.buildAuthedUrl(mediaBase, key, tok) : "";
                }
                return audioEl.currentSrc || audioEl.getAttribute("src") || "";
            },
            onUnauthorized() {
                activeToken = "";
                syncProtectedCards("");
                if (wallGate && typeof wallGate.relock === "function") {
                    wallGate.relock("session expired — verify again to continue streaming");
                }
            }
        };

        const gateSection = document.getElementById("mv-gate");
        const wallGate = (function setupWallGate() {
            const auth = getAuth();
            if (!gateSection || !auth || typeof auth.createTurnstileInstance !== "function") {
                return null;
            }
            const unlockUrl = gateSection.getAttribute("data-unlock-url") || auth.DEFAULT_UNLOCK_URL;
            const siteKey = (gateSection.getAttribute("data-turnstile-key") || "").trim();
            const widgetEl = gateSection.querySelector(".lg-gate-widget");
            const statusEl = gateSection.querySelector(".lg-gate-status");
            const statusTextEl = gateSection.querySelector(".lg-gate-status-text");
            const retryBtn = gateSection.querySelector(".lg-gate-retry");

            const setStatus = (msg, isError, showRetry) => {
                if (statusTextEl) statusTextEl.textContent = msg || "";
                if (statusEl) statusEl.classList.toggle("is-error", Boolean(isError));
                if (retryBtn) retryBtn.hidden = !showRetry;
            };

            const tsCtrl = auth.createTurnstileInstance({
                container: widgetEl,
                siteKey,
                signal: combinedSignal,
                onVerified: async (turnstileToken) => {
                    setStatus("verifying session...", false, false);
                    try {
                        const res = await auth.exchangeTurnstileToken({ unlockUrl, turnstileToken });
                        setStatus("", false, false);
                        gateSection.hidden = true;
                        syncProtectedCards(res.token);
                    } catch (err) {
                        setStatus((err && err.message) || "verification failed", true, true);
                    }
                },
                onStatus: (msg, isErr, showRetry) => setStatus(msg, isErr, showRetry),
                onError: (msg, showRetry) => setStatus(msg, true, showRetry),
                onExpired: () => {
                    setStatus("verification expired — resetting...", false, false);
                    tsCtrl.reset();
                }
            });

            if (retryBtn) {
                retryBtn.addEventListener("click", () => {
                    tsCtrl.reset("retrying verification...");
                }, { signal: combinedSignal });
            }

            if (activeToken) {
                gateSection.hidden = true;
            } else {
                gateSection.hidden = false;
                tsCtrl.mount(false);
            }

            return {
                relock(reason) {
                    if (auth.clearCachedToken) auth.clearCachedToken();
                    gateSection.hidden = false;
                    tsCtrl.reset(reason || "");
                },
                hide() {
                    gateSection.hidden = true;
                    tsCtrl.remove();
                }
            };
        })();

        const dock = window.bsodDockPlayer || null;

        function syncAudioBars(snap) {
            const curSnap = snap || (dock ? dock.getSnapshot() : { src: "", playing: false, pct: 0, currentTime: 0, duration: 0, error: false });
            audioEntries.forEach((entry) => {
                const locked = entry.isProtected && !activeToken;
                const isMine = !locked && Boolean(entry.src) && curSnap.src === entry.src;
                const playing = isMine && curSnap.playing;
                entry.card.classList.toggle("is-playing", playing);
                if (entry.playBtn) {
                    entry.playBtn.setAttribute("aria-pressed", String(playing));
                    entry.playBtn.setAttribute("aria-label", `${playing ? "Pause" : "Play"} ${entry.meta.title}`);
                }
                const pct = isMine ? curSnap.pct : 0;
                const cur = isMine ? curSnap.currentTime : 0;
                const dur = isMine && curSnap.duration > 0 ? curSnap.duration : entry.duration;
                if (entry.seekFill) entry.seekFill.style.width = `${pct}%`;
                if (entry.seekEl) entry.seekEl.setAttribute("aria-valuenow", String(Math.round(pct)));
                if (entry.timeEl) {
                    if (locked) {
                        entry.timeEl.textContent = "locked";
                    } else if (isMine && curSnap.error) {
                        entry.timeEl.textContent = "error";
                    } else {
                        entry.timeEl.textContent = `${formatAudioTime(cur)} / ${formatAudioTime(dur > 0 ? dur : NaN)}`;
                    }
                }
            });
        }

        cards.forEach((card) => {
            if (!card.classList.contains("mv-card--audio")) return;
            const audio = card.querySelector("audio.mv-audio");
            const playBtn = card.querySelector(".mv-audio-play");
            const seekEl = card.querySelector(".mv-audio-seek");
            const seekFill = card.querySelector(".mv-audio-seek-fill");
            const timeEl = card.querySelector(".mv-audio-time");
            if (!audio || !playBtn) return;

            const isProtected = card.dataset.mvProtected === "true";
            const initialSrc = isProtected ? "" : (audio.getAttribute("src") || audio.currentSrc || "");
            const entry = {
                card,
                audio,
                playBtn,
                seekEl,
                seekFill,
                timeEl,
                isProtected,
                src: initialSrc,
                duration: 0,
                meta: buildAudioTrackMeta(card, initialSrc)
            };
            audioEntries.push(entry);

            audio.addEventListener("loadedmetadata", () => {
                if (Number.isFinite(audio.duration) && audio.duration > 0) {
                    entry.duration = audio.duration;
                    syncAudioBars();
                }
            }, { signal: combinedSignal });

            audio.addEventListener("error", () => {
                const auth = getAuth();
                if (!isProtected || !entry.src || !auth.probeAuthFailure) return;
                auth.probeAuthFailure(entry.src, () => {
                    activeToken = "";
                    syncProtectedCards("");
                }, combinedSignal);
            }, { signal: combinedSignal });

            playBtn.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (entry.isProtected && (!activeToken || !entry.src)) {
                    nudgeVerificationGate();
                    return;
                }
                if (dock) {
                    dock.togglePlay(entry.meta);
                }
            }, { signal: combinedSignal });

            if (seekEl) {
                let dragging = false;
                const scrubAt = (clientX) => {
                    if ((entry.isProtected && (!activeToken || !entry.src)) || !dock) return;
                    const rect = seekEl.getBoundingClientRect();
                    if (!rect.width) return;
                    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
                    if (dock.getSnapshot().src !== entry.src) {
                        dock.loadTrack(entry.meta);
                    }
                    dock.seekRatio(ratio);
                };
                seekEl.addEventListener("pointerdown", (e) => {
                    e.stopPropagation();
                    if (entry.isProtected && (!activeToken || !entry.src)) {
                        nudgeVerificationGate();
                        return;
                    }
                    dragging = true;
                    scrubAt(e.clientX);
                }, { signal: combinedSignal });
                window.addEventListener("pointermove", (e) => {
                    if (dragging) scrubAt(e.clientX);
                }, { signal: combinedSignal });
                window.addEventListener("pointerup", () => {
                    dragging = false;
                }, { signal: combinedSignal });
                seekEl.addEventListener("keydown", (e) => {
                    if (!dock || (entry.isProtected && (!activeToken || !entry.src))) return;
                    const snap = dock.getSnapshot();
                    if (snap.src !== entry.src || snap.duration <= 0) return;
                    if (e.key === "ArrowRight") {
                        dock.seekRatio((snap.currentTime + 2) / snap.duration);
                    } else if (e.key === "ArrowLeft") {
                        dock.seekRatio((snap.currentTime - 2) / snap.duration);
                    }
                }, { signal: combinedSignal });
            }
        });

        if (dock && audioEntries.length > 0) {
            unsubAudioDock = dock.subscribe(syncAudioBars);
        }

        function syncProtectedCards(token) {
            const auth = getAuth();
            activeToken = token || "";
            const isUnlocked = Boolean(activeToken);
            cards.forEach((card) => {
                if (card.dataset.mvProtected !== "true") return;
                card.classList.toggle("is-locked", !isUnlocked);
                card.dataset.mvLocked = isUnlocked ? "false" : "true";

                card.querySelectorAll("img[data-protected-src].mv-img").forEach((img) => {
                    const key = img.getAttribute("data-protected-src");
                    if (!isUnlocked || !key || !auth.buildAuthedUrl) {
                        img.removeAttribute("src");
                        return;
                    }
                    const nextUrl = auth.buildAuthedUrl(mediaBase, key, activeToken);
                    if (auth.hydrateProtectedImage) {
                        auth.hydrateProtectedImage(img, nextUrl, "img.mv-backdrop[data-protected-src]", {
                            signal: combinedSignal,
                            onUnauthorized: () => {
                                activeToken = "";
                                syncProtectedCards("");
                            }
                        });
                    }
                });

                card.querySelectorAll("img[data-protected-src].mv-backdrop").forEach((backdrop) => {
                    if (!isUnlocked) {
                        backdrop.removeAttribute("src");
                    }
                });

                card.querySelectorAll("video[data-protected-src]").forEach((video) => {
                    if (!isUnlocked) {
                        if (!video.paused) video.pause();
                        video.removeAttribute("src");
                        try { video.load(); } catch (_) {}
                        return;
                    }
                    const key = auth.resolveVideoKey ? auth.resolveVideoKey(video) : "";
                    if (!key || !auth.buildAuthedUrl) return;
                    const nextUrl = auth.buildAuthedUrl(mediaBase, key, activeToken);
                    if (video.getAttribute("src") !== nextUrl) {
                        video.referrerPolicy = "no-referrer";
                        video.preload = "metadata";
                        video.src = `${nextUrl}#t=0.35`;
                    }
                });

                card.querySelectorAll("audio[data-protected-src]").forEach((audio) => {
                    const entry = audioEntries.find((en) => en.audio === audio);
                    if (!isUnlocked) {
                        if (!audio.paused) audio.pause();
                        audio.removeAttribute("src");
                        try { audio.load(); } catch (_) {}
                        if (entry) {
                            entry.src = "";
                            entry.duration = 0;
                            entry.meta.src = "";
                        }
                        return;
                    }
                    const key = audio.getAttribute("data-protected-src");
                    if (!key || !auth.buildAuthedUrl) return;
                    const nextUrl = auth.buildAuthedUrl(mediaBase, key, activeToken);
                    if (entry) {
                        entry.src = nextUrl;
                        entry.meta.src = nextUrl;
                    }
                    if (audio.getAttribute("src") !== nextUrl) {
                        audio.referrerPolicy = "no-referrer";
                        audio.preload = "metadata";
                        audio.src = nextUrl;
                    }
                });
            });
            syncAudioBars();
            scheduleMasonryLayout();
        }

        function rebuildLightbox() {
            if (lightboxAbort) {
                lightboxAbort.abort();
                lightboxAbort = null;
            }
            if (typeof activeLightboxCleanup === "function") {
                activeLightboxCleanup();
                activeLightboxCleanup = null;
            }
            if (typeof window.bsodMountGalleryLightbox !== "function" || visibleCards.length === 0) {
                return;
            }
            lightboxAbort = new AbortController();
            activeLightboxCleanup = window.bsodMountGalleryLightbox({
                root: grid,
                slides: visibleCards,
                kickerText: "media wall",
                bindSlideClicks: false,
                signal: lightboxAbort.signal
            });
        }

        function clearMasonryInlineStyles() {
            grid.classList.remove("is-masonry-ready", "is-laid-out");
            grid.style.height = "";
            clearGapDoodles();
            cards.forEach((card) => {
                card.style.width = "";
                card.style.left = "";
                card.style.top = "";
            });
        }

        function getMasonryMetrics(width) {
            if (width >= 940) return { cols: 4, gap: 12 };
            if (width >= 660) return { cols: 3, gap: 11 };
            if (width >= 320) return { cols: 2, gap: 9 };
            return { cols: 1, gap: 9 };
        }

        function layoutMasonry() {
            masonryRaf = null;
            if (sheet.getAttribute("data-view") !== "masonry") {
                clearMasonryInlineStyles();
                syncGridDoodles();
                return;
            }

            const gridWidth = grid.clientWidth;
            if (gridWidth <= 0) return;
            lastMasonryWidth = gridWidth;

            if (visibleCards.length === 0) {
                grid.classList.add("is-masonry-ready");
                grid.style.height = "0px";
                clearGapDoodles();
                return;
            }

            const { cols, gap } = getMasonryMetrics(gridWidth);
            const colWidth = Math.max(120, Math.floor((gridWidth - gap * (cols - 1)) / cols));

            grid.classList.add("is-masonry-ready");
            visibleCards.forEach((card) => {
                card.style.width = `${colWidth}px`;
            });

            const colHeights = new Array(cols).fill(0);
            const colItems = new Array(cols).fill(0);
            const sinceColDoodle = new Array(cols).fill(0);
            const placements = [];
            const doodleSlots = [];

            let seedH = 2166136261 >>> 0;
            const layoutSeedStr = `${sessionSalt}|${currentCat}|${currentQuery.trim()}|${visibleCards.length}|${cols}`;
            for (let si = 0; si < layoutSeedStr.length; si += 1) {
                seedH ^= layoutSeedStr.charCodeAt(si);
                seedH = Math.imul(seedH, 16777619);
            }
            let layoutRng = seedH >>> 0 || 1;
            const nextLayoutInt = (mod) => {
                layoutRng = (Math.imul(layoutRng, 1664525) + 1013904223) >>> 0;
                return layoutRng % mod;
            };

            const allowInlineDoodles = cols >= 2 && visibleCards.length >= 6;
            const maxInlineDoodles = allowInlineDoodles ? Math.min(8, Math.max(2, Math.floor(visibleCards.length / 5))) : 0;
            let inlineCount = 0;
            let lastInlineCol = -1;
            let sinceGlobalDoodle = 0;
            let nextGapCadence = 3 + nextLayoutInt(3);

            visibleCards.forEach((card, cardIdx) => {
                let bestCol = 0;
                for (let i = 1; i < cols; i += 1) {
                    if (colHeights[i] < colHeights[bestCol]) {
                        bestCol = i;
                    }
                }
                const x = bestCol * (colWidth + gap);
                const y = colHeights[bestCol];
                const h = card.offsetHeight || 0;
                measuredCardHeights.set(card, h);
                colHeights[bestCol] = y + h + gap;
                colItems[bestCol] += 1;
                sinceColDoodle[bestCol] += 1;
                sinceGlobalDoodle += 1;
                placements.push({ card, x, y });

                if (
                    allowInlineDoodles
                    && inlineCount < maxInlineDoodles
                    && cardIdx >= 2
                    && cardIdx < visibleCards.length - cols
                    && bestCol !== lastInlineCol
                    && sinceColDoodle[bestCol] >= 1
                    && sinceGlobalDoodle >= nextGapCadence
                ) {
                    const doodleH = 108 + nextLayoutInt(56);
                    doodleSlots.push({
                        positioned: true,
                        col: bestCol,
                        x,
                        y: colHeights[bestCol],
                        w: colWidth,
                        h: doodleH,
                        signature: `inline|${layoutSeedStr}|${inlineCount}`
                    });
                    colHeights[bestCol] += doodleH + gap;
                    sinceColDoodle[bestCol] = 0;
                    sinceGlobalDoodle = 0;
                    lastInlineCol = bestCol;
                    inlineCount += 1;
                    nextGapCadence = 4 + nextLayoutInt(3);
                }
            });

            placements.forEach(({ card, x, y }) => {
                card.style.left = `${x}px`;
                card.style.top = `${y}px`;
            });

            const totalHeight = Math.max(0, Math.max(...colHeights) - gap);
            grid.style.height = `${totalHeight}px`;

            if (cols > 1) {
                const placementHash = colHeights.map((v) => Math.round(v / 16)).join(",");
                const sig = `masonry|${sessionSalt}|${currentCat}|${currentQuery.trim()}|${visibleCards.length}|${cols}|${placementHash}`;
                for (let col = 0; col < cols; col += 1) {
                    const colBottom = colItems[col] > 0 ? Math.max(0, colHeights[col] - gap) : 0;
                    const gapY = colItems[col] > 0 ? colBottom + gap : 0;
                    const gapH = Math.round(totalHeight - gapY);
                    if (gapH >= 48) {
                        doodleSlots.push({
                            positioned: true,
                            col,
                            x: col * (colWidth + gap),
                            y: gapY,
                            w: colWidth,
                            h: gapH,
                            signature: sig
                        });
                    }
                }
            }
            renderDoodleSlots(doodleSlots);

            if (!grid.classList.contains("is-laid-out")) {
                requestAnimationFrame(() => {
                    if (!combinedSignal.aborted && sheet.getAttribute("data-view") === "masonry") {
                        grid.classList.add("is-laid-out");
                    }
                });
            }
        }

        function scheduleMasonryLayout() {
            if (masonryRaf !== null) return;
            masonryRaf = requestAnimationFrame(layoutMasonry);
        }

        if (typeof ResizeObserver === "function") {
            masonryObserver = new ResizeObserver((entries) => {
                if (sheet.getAttribute("data-view") !== "masonry") return;
                let needsRelayout = false;
                for (const entry of entries) {
                    if (entry.target === grid) {
                        const w = Math.round(entry.contentRect.width);
                        if (Math.abs(w - lastMasonryWidth) >= 1) {
                            needsRelayout = true;
                            break;
                        }
                    } else if (!entry.target.hidden) {
                        const prevH = measuredCardHeights.get(entry.target);
                        const nextH = entry.target.offsetHeight || 0;
                        if (prevH === undefined || Math.abs(nextH - prevH) >= 1) {
                            needsRelayout = true;
                            break;
                        }
                    }
                }
                if (needsRelayout) scheduleMasonryLayout();
            });
            masonryObserver.observe(grid);
            cards.forEach((card) => masonryObserver.observe(card));
        }

        cards.forEach((card) => {
            card.querySelectorAll("img.mv-img").forEach((img) => {
                img.addEventListener("load", scheduleMasonryLayout, { signal: combinedSignal });
            });
            card.querySelectorAll("video.mv-video").forEach((video) => {
                video.addEventListener("loadedmetadata", scheduleMasonryLayout, { signal: combinedSignal });
            });
        });

        window.addEventListener("resize", () => {
            if (sheet.getAttribute("data-view") === "masonry") {
                scheduleMasonryLayout();
            } else {
                syncGridDoodles();
            }
        }, { signal: combinedSignal });

        function clearHoverDim() {
            if (hoverDimTimer !== null) {
                clearTimeout(hoverDimTimer);
                hoverDimTimer = null;
            }
            if (hoveredCard) {
                hoveredCard.classList.remove("is-hover-active");
                hoveredCard = null;
            }
            grid.classList.remove("is-hover-dim");
        }

        function setHoveredCard(card) {
            if (hoverDimTimer !== null) {
                clearTimeout(hoverDimTimer);
                hoverDimTimer = null;
            }
            if (card && !card.hidden) {
                if (hoveredCard && hoveredCard !== card) {
                    hoveredCard.classList.remove("is-hover-active");
                }
                hoveredCard = card;
                hoveredCard.classList.add("is-hover-active");
                grid.classList.add("is-hover-dim");
                return;
            }
            hoverDimTimer = setTimeout(() => {
                hoverDimTimer = null;
                clearHoverDim();
            }, 35);
        }

        const supportsFineHover = typeof window.matchMedia === "function"
            && window.matchMedia("(hover: hover) and (pointer: fine)").matches;

        if (supportsFineHover) {
            grid.addEventListener("pointerover", (e) => {
                if (e.pointerType && e.pointerType !== "mouse" && e.pointerType !== "pen") return;
                const card = e.target instanceof Element ? e.target.closest(".mv-card") : null;
                if (card && grid.contains(card)) {
                    setHoveredCard(card);
                }
            }, { signal: combinedSignal });

            grid.addEventListener("pointerout", (e) => {
                if (e.pointerType && e.pointerType !== "mouse" && e.pointerType !== "pen") return;
                const fromCard = e.target instanceof Element ? e.target.closest(".mv-card") : null;
                if (!fromCard) return;
                const relCard = e.relatedTarget instanceof Element ? e.relatedTarget.closest(".mv-card") : null;
                if (relCard && grid.contains(relCard)) return;
                setHoveredCard(null);
            }, { signal: combinedSignal });

            grid.addEventListener("pointerleave", () => {
                setHoveredCard(null);
            }, { signal: combinedSignal });
        }

        function applyFilters() {
            const q = currentQuery.trim().toLowerCase();
            const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
            const nextVisible = [];

            cards.forEach((card) => {
                const cats = (card.getAttribute("data-mv-cats") || "").split(/\s+/);
                const matchesCat = currentCat === "all" || cats.includes(currentCat);
                const hay = card.getAttribute("data-mv-search") || "";
                const matchesQuery = tokens.length === 0 || tokens.every((t) => hay.includes(t));
                const show = matchesCat && matchesQuery;
                card.hidden = !show;
                if (show) nextVisible.push(card);
            });

            visibleCards = nextVisible;
            if (visibleCountEl) {
                visibleCountEl.textContent = `${visibleCards.length} visible`;
            }
            if (emptyEl) {
                emptyEl.hidden = visibleCards.length > 0;
            }
            if (slideshowBtn) {
                slideshowBtn.disabled = visibleCards.length === 0;
            }
            if (hoveredCard && hoveredCard.hidden) {
                clearHoverDim();
            }
            if (sheet.getAttribute("data-view") === "masonry") {
                layoutMasonry();
            } else {
                clearMasonryInlineStyles();
                syncGridDoodles();
            }
            rebuildLightbox();
        }

        function setViewMode(mode, persist) {
            const next = mode === "grid" ? "grid" : "masonry";
            sheet.setAttribute("data-view", next);
            grid.classList.toggle("mv-grid--masonry", next === "masonry");
            grid.classList.toggle("mv-grid--grid", next === "grid");
            viewBtns.forEach((btn) => {
                btn.classList.toggle("is-active", btn.getAttribute("data-mv-view") === next);
            });
            if (next === "masonry") {
                layoutMasonry();
            } else {
                clearMasonryInlineStyles();
                syncGridDoodles();
            }
            if (persist) {
                try { sessionStorage.setItem(VIEW_STORAGE_KEY, next); } catch (_) {}
            }
        }

        function openCardLightbox(card) {
            if (!card) return;
            if (card.dataset.mvProtected === "true" && !activeToken && !readToken()) {
                nudgeVerificationGate();
                return;
            }
            const idx = visibleCards.indexOf(card);
            if (idx >= 0 && activeLightboxCleanup && typeof activeLightboxCleanup.openAt === "function") {
                activeLightboxCleanup.openAt(idx);
            }
        }

        tabs.forEach((tab) => {
            tab.addEventListener("click", () => {
                const cat = tab.getAttribute("data-mv-cat") || "all";
                if (cat === currentCat) return;
                currentCat = cat;
                tabs.forEach((t) => {
                    const active = t === tab;
                    t.classList.toggle("is-active", active);
                    t.setAttribute("aria-selected", active ? "true" : "false");
                });
                applyFilters();
            }, { signal: combinedSignal });
        });

        viewBtns.forEach((btn) => {
            btn.addEventListener("click", () => {
                const mode = btn.getAttribute("data-mv-view");
                if (mode) setViewMode(mode, true);
            }, { signal: combinedSignal });
        });

        if (searchInput) {
            searchInput.addEventListener("input", () => {
                currentQuery = searchInput.value || "";
                applyFilters();
            }, { signal: combinedSignal });
        }

        if (slideshowBtn) {
            slideshowBtn.addEventListener("click", () => {
                const firstPlayable = visibleCards.find(
                    (c) => !(c.dataset.mvProtected === "true" && !activeToken && !readToken())
                );
                if (!firstPlayable) {
                    nudgeVerificationGate();
                    return;
                }
                openCardLightbox(firstPlayable);
            }, { signal: combinedSignal });
        }

        grid.addEventListener("click", (e) => {
            const stageBtn = e.target instanceof Element
                ? e.target.closest(".mv-stage")
                : null;
            if (stageBtn) {
                const card = stageBtn.closest(".mv-card");
                if (card) {
                    e.preventDefault();
                    openCardLightbox(card);
                }
            }
        }, { signal: combinedSignal });

        function onUnlocked(e) {
            const tok = (e && e.detail && e.detail.token) || readToken();
            if (tok) {
                if (wallGate) wallGate.hide();
                syncProtectedCards(tok);
            }
        }
        window.addEventListener("bsod:media-unlocked", onUnlocked, { signal: combinedSignal });

        let initialView = "masonry";
        try {
            const saved = sessionStorage.getItem(VIEW_STORAGE_KEY);
            if (saved === "grid" || saved === "masonry") initialView = saved;
        } catch (_) {}
        setViewMode(initialView, false);

        if (activeToken) {
            syncProtectedCards(activeToken);
        }
        applyFilters();

        function cleanupVault() {
            localAbort.abort();
            if (typeof unsubAudioDock === "function") {
                unsubAudioDock();
                unsubAudioDock = null;
            }
            clearHoverDim();
            if (masonryRaf !== null) {
                cancelAnimationFrame(masonryRaf);
                masonryRaf = null;
            }
            if (masonryObserver) {
                masonryObserver.disconnect();
                masonryObserver = null;
            }
            clearMasonryInlineStyles();
            if (lightboxAbort) {
                lightboxAbort.abort();
                lightboxAbort = null;
            }
            if (typeof activeLightboxCleanup === "function") {
                activeLightboxCleanup();
                activeLightboxCleanup = null;
            }
            cards.forEach((card) => {
                card.querySelectorAll("video[data-protected-src], audio[data-protected-src]").forEach((media) => {
                    if (!media.paused) media.pause();
                    media.removeAttribute("src");
                    try { media.load(); } catch (_) {}
                });
            });
            delete grid.__bsodGalleryCtrl;
        }

        activeVaultCleanup = cleanupVault;
    }

    window.bsodHooks = window.bsodHooks || {};
    window.bsodHooks.mediaVault = initMediaVault;
    window.bsodHooks.mediaVaultCleanup = function () {
        if (typeof activeVaultCleanup === "function") {
            activeVaultCleanup();
            activeVaultCleanup = null;
        }
    };

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => {
            initMediaVault(window.bsodCurrentSignal);
        });
    } else {
        initMediaVault(window.bsodCurrentSignal);
    }
})();
