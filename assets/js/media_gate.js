(function () {
    const STALL_DOWNGRADE_MS = 1400;

    function setupQualityUI(root, controller, signal) {
        const wrap = root.querySelector(".lg-quality-wrap");
        if (!wrap) return null;
        const btn = wrap.querySelector(".lg-quality-btn");
        const valueEl = wrap.querySelector(".lg-quality-value");
        const menu = wrap.querySelector(".lg-quality-menu");
        if (!btn || !menu) return null;
        const autoHintEl = menu.querySelector("[data-auto-hint]");
        const opts = Array.from(menu.querySelectorAll(".lg-quality-opt[data-quality]"));

        function setMenuOpen(open) {
            wrap.classList.toggle("is-open", open);
            menu.setAttribute("aria-hidden", open ? "false" : "true");
            menu.inert = !open;
            btn.setAttribute("aria-expanded", open ? "true" : "false");
        }

        function closeMenu() {
            setMenuOpen(false);
        }

        function sync() {
            const mode = controller.getMode();
            const tier = controller.getResolvedTier();
            const label = mode === "auto" ? `auto (${tier})` : tier;
            if (valueEl) {
                valueEl.textContent = label;
            } else {
                btn.textContent = label;
            }
            if (autoHintEl) {
                autoHintEl.textContent = tier;
            }
            opts.forEach((opt) => {
                const selected = opt.getAttribute("data-quality") === mode;
                opt.classList.toggle("is-selected", selected);
                opt.setAttribute("aria-checked", selected ? "true" : "false");
            });
        }

        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            setMenuOpen(!wrap.classList.contains("is-open"));
        }, { signal });

        opts.forEach((opt) => {
            opt.addEventListener("click", (e) => {
                e.stopPropagation();
                const mode = opt.getAttribute("data-quality");
                closeMenu();
                controller.setMode(mode);
            }, { signal });
        });

        document.addEventListener("click", (e) => {
            if (wrap.classList.contains("is-open") && !wrap.contains(e.target)) {
                closeMenu();
            }
        }, { signal });

        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape" && wrap.classList.contains("is-open")) {
                closeMenu();
                btn.focus();
            }
        }, { signal });

        sync();
        return {
            wrap,
            sync,
            setVisible(visible) {
                wrap.hidden = !visible;
                if (!visible) closeMenu();
            }
        };
    }

    function setupProtectedGallery(root, galleryApi, signal) {
        const auth = window.bsodMediaAuth;
        if (!auth) return () => {};

        const mediaBase = root.dataset.mediaBase || auth.DEFAULT_MEDIA_BASE;
        const unlockUrl = root.dataset.unlockUrl || auth.DEFAULT_UNLOCK_URL;
        const siteKey = (root.dataset.turnstileKey || "").trim();
        const widgetEl = root.querySelector(".lg-gate-widget");
        const statusEl = root.querySelector(".lg-gate-status");

        const hlsInstances = new Set();
        let turnstileCtrl = null;
        let isLocked = true;
        let isRelocking = false;
        let mediaListenersAbort = null;

        function destroyHls() {
            for (const instance of Array.from(hlsInstances)) {
                hlsInstances.delete(instance);
                try {
                    instance.destroy();
                } catch (_) {}
            }
        }

        function setStatus(text, isError, allowRetry) {
            if (!statusEl) return;
            statusEl.textContent = "";
            if (text) {
                const msg = document.createElement("span");
                msg.textContent = text;
                statusEl.appendChild(msg);
            }
            if (allowRetry && turnstileCtrl) {
                const retryBtn = document.createElement("button");
                retryBtn.type = "button";
                retryBtn.className = "lg-gate-retry";
                retryBtn.textContent = "[retry]";
                retryBtn.addEventListener("click", () => {
                    setStatus("retrying verification...", false, false);
                    if (turnstileCtrl) {
                        turnstileCtrl.reset("retrying verification...");
                    }
                }, { once: true });
                statusEl.appendChild(retryBtn);
            }
            statusEl.classList.toggle("is-error", Boolean(isError && text));
        }

        function removeTurnstile() {
            if (turnstileCtrl) {
                turnstileCtrl.remove();
                turnstileCtrl = null;
            }
            if (statusEl) {
                statusEl.textContent = "";
                statusEl.classList.remove("is-error");
            }
        }

        function clearProtectedMedia() {
            if (mediaListenersAbort) {
                mediaListenersAbort.abort();
                mediaListenersAbort = null;
            }
            destroyHls();
            root.querySelectorAll("video[data-protected-src]").forEach((video) => {
                auth.destroyVideoHls(video, hlsInstances);
                if (!video.paused) video.pause();
                delete video.dataset.activeProtectedKey;
                video.removeAttribute("src");
                video.removeAttribute("poster");
                try {
                    video.load();
                } catch (_) {}
            });
            root.querySelectorAll("img[data-protected-src]").forEach((img) => {
                img.removeAttribute("src");
            });
        }

        function handleUnauthorized() {
            if (isRelocking || (signal && signal.aborted)) return;
            isRelocking = true;
            auth.clearCachedToken();
            lockGallery("session expired — please verify again");
        }

        function mountTurnstile(preserveStatus) {
            if (!widgetEl || (signal && signal.aborted)) return;
            if (turnstileCtrl && turnstileCtrl.isActive()) {
                if (!preserveStatus) {
                    turnstileCtrl.reset("");
                }
                return;
            }
            if (turnstileCtrl) {
                turnstileCtrl.remove();
            }

            turnstileCtrl = auth.createTurnstileInstance({
                container: widgetEl,
                siteKey,
                signal,
                onStatus: (msg, isErr, allowRetry) => {
                    setStatus(msg, isErr, allowRetry);
                },
                onError: (msg, allowRetry) => {
                    setStatus(msg, true, allowRetry);
                },
                onExpired: () => {
                    setStatus("verification expired", true, true);
                },
                onVerified: async (turnstileToken) => {
                    if (signal && signal.aborted) return;
                    setStatus("verifying...", false, false);
                    try {
                        const data = await auth.exchangeTurnstileToken({
                            unlockUrl,
                            turnstileToken
                        });
                        if (signal && signal.aborted) return;
                        unlockGallery(data.token);
                    } catch (err) {
                        if (err && err.name === "AbortError") return;
                        const isLocalDev = unlockUrl.indexOf("127.0.0.1:8787") !== -1;
                        const msg = (isLocalDev && err && err.name === "TypeError")
                            ? "dev worker not running on 127.0.0.1:8787 — start npx wrangler dev in scripts/stopcode-worker"
                            : ((err && err.message) || "verification failed");
                        setStatus(msg, true, true);
                    }
                }
            });

            turnstileCtrl.mount(preserveStatus);
        }

        function lockGallery(reason) {
            isLocked = true;
            clearProtectedMedia();
            root.classList.add("is-locked");
            setStatus(reason || "", Boolean(reason));
            mountTurnstile(Boolean(reason));
        }

        function unlockGallery(token) {
            isLocked = false;
            isRelocking = false;
            removeTurnstile();
            if (mediaListenersAbort) {
                mediaListenersAbort.abort();
            }
            mediaListenersAbort = new AbortController();
            const mediaSignal = mediaListenersAbort.signal;
            const hydratedVideos = new WeakSet();
            const videoAbortControllers = new WeakMap();
            const allSlides = Array.from(root.querySelectorAll(".lg-slide"));
            const videoSlides = allSlides.filter(
                (slide) => Boolean(slide.querySelector("video[data-protected-src]"))
            );
            videoSlides.forEach((slide) => {
                slide.querySelectorAll("video[data-protected-src]").forEach((v) => {
                    v.referrerPolicy = "no-referrer";
                    v.preload = "none";
                });
            });
            const hasMultiQuality = videoSlides.some(
                (slide) => Boolean(slide.querySelector("video[data-protected-src-1080p]"))
            );
            let qualityMode = hasMultiQuality ? auth.getSavedQualityMode() : "4k";
            let autoDowngraded = false;
            let resolvedTier = qualityMode === "4k" ? "4k" : "1080p";
            if (!hasMultiQuality) resolvedTier = "4k";
            let prefetchTimer = null;
            let probeStarted = false;
            const qualitySubscribers = new Set();

            function notifyQualitySubscribers() {
                if (qualityUi) qualityUi.sync();
                qualitySubscribers.forEach((cb) => {
                    try {
                        cb(qualityMode, resolvedTier);
                    } catch (_) {}
                });
            }

            const qualityController = {
                getMode: () => qualityMode,
                getResolvedTier: () => resolvedTier,
                setMode(nextMode) {
                    if (nextMode !== "auto" && nextMode !== "4k" && nextMode !== "1080p") return;
                    qualityMode = nextMode;
                    auth.saveQualityMode(nextMode);
                    autoDowngraded = false;
                    if (nextMode === "1080p") {
                        resolvedTier = "1080p";
                    } else if (nextMode === "4k") {
                        resolvedTier = "4k";
                    } else {
                        resolvedTier = "1080p";
                        runAutoProbe();
                    }
                    notifyQualitySubscribers();
                    applyTierToHydratedVideos();
                }
            };

            const qualityUi = hasMultiQuality ? setupQualityUI(root, qualityController, mediaSignal) : null;
            if (qualityUi) {
                qualityUi.setVisible(true);
            }

            mediaSignal.addEventListener("abort", () => {
                if (prefetchTimer !== null) {
                    clearTimeout(prefetchTimer);
                    prefetchTimer = null;
                }
                qualitySubscribers.clear();
                delete root.__bsodGalleryCtrl;
                if (qualityUi) qualityUi.setVisible(false);
            }, { once: true });

            function bindStallWatchdog(video, videoSignal) {
                if (!hasMultiQuality || !video.getAttribute("data-protected-src-1080p")) return;
                let stallTimer = null;
                const clearStallTimer = () => {
                    if (stallTimer !== null) {
                        clearTimeout(stallTimer);
                        stallTimer = null;
                    }
                };
                videoSignal.addEventListener("abort", clearStallTimer, { once: true });
                video.addEventListener("playing", clearStallTimer, { signal: videoSignal });
                video.addEventListener("canplaythrough", clearStallTimer, { signal: videoSignal });
                video.addEventListener("pause", clearStallTimer, { signal: videoSignal });
                video.addEventListener("ended", clearStallTimer, { signal: videoSignal });
                video.addEventListener("waiting", () => {
                    if (
                        qualityMode !== "auto" ||
                        resolvedTier !== "4k" ||
                        video.paused ||
                        video.ended ||
                        mediaSignal.aborted
                    ) {
                        return;
                    }
                    clearStallTimer();
                    stallTimer = setTimeout(() => {
                        stallTimer = null;
                        if (
                            qualityMode !== "auto" ||
                            resolvedTier !== "4k" ||
                            video.paused ||
                            mediaSignal.aborted
                        ) {
                            return;
                        }
                        autoDowngraded = true;
                        resolvedTier = "1080p";
                        notifyQualitySubscribers();
                        applyTierToHydratedVideos();
                    }, STALL_DOWNGRADE_MS);
                }, { signal: videoSignal });
            }

            function applyVideoQuality(video, onReadyOnce, preloadMode) {
                const targetKey = auth.resolveVideoKey(video, resolvedTier);
                if (!targetKey) return;
                const desiredPreload = preloadMode || "auto";
                if (video.dataset.activeProtectedKey === targetKey) {
                    if (desiredPreload === "auto" && video.preload !== "auto") {
                        video.preload = "auto";
                    }
                    if (typeof onReadyOnce === "function") onReadyOnce();
                    return;
                }

                const prevAbort = videoAbortControllers.get(video);
                if (prevAbort) prevAbort.abort();
                const localAbort = new AbortController();
                videoAbortControllers.set(video, localAbort);
                const onMediaAbort = () => localAbort.abort();
                mediaSignal.addEventListener("abort", onMediaAbort, { once: true });
                localAbort.signal.addEventListener("abort", () => {
                    mediaSignal.removeEventListener("abort", onMediaAbort);
                }, { once: true });

                const wasHydrated = video.dataset.activeProtectedKey !== undefined;
                const resumeTime = wasHydrated && Number.isFinite(video.currentTime) ? video.currentTime : 0;
                const wasPlaying = wasHydrated && !video.paused && !video.ended;

                video.dataset.activeProtectedKey = targetKey;
                video.referrerPolicy = "no-referrer";
                video.preload = desiredPreload;
                const url = auth.buildAuthedUrl(mediaBase, targetKey, token);

                if (typeof onReadyOnce === "function") {
                    video.addEventListener("canplaythrough", onReadyOnce, { once: true, signal: localAbort.signal });
                    video.addEventListener("error", onReadyOnce, { once: true, signal: localAbort.signal });
                }

                if (wasHydrated) {
                    video.addEventListener("loadedmetadata", () => {
                        if (localAbort.signal.aborted) return;
                        if (resumeTime > 0 && Number.isFinite(video.duration) && resumeTime < video.duration) {
                            try {
                                video.currentTime = resumeTime;
                            } catch (_) {}
                        }
                        if (wasPlaying) {
                            video.play().catch(() => {});
                        }
                    }, { once: true, signal: localAbort.signal });
                }

                bindStallWatchdog(video, localAbort.signal);
                auth.attachVideoSource({
                    video,
                    url,
                    hlsInstances,
                    signal: localAbort.signal,
                    onUnauthorized: handleUnauthorized
                });
            }

            function applyTierToHydratedVideos() {
                videoSlides.forEach((slide) => {
                    const isActive = slide.classList.contains("is-active");
                    slide.querySelectorAll("video[data-protected-src]").forEach((video) => {
                        if (hydratedVideos.has(video)) {
                            applyVideoQuality(video, null, isActive ? "auto" : "metadata");
                        }
                    });
                });
            }

            function applyProbeMbps(mbps) {
                if (mediaSignal.aborted || qualityMode !== "auto" || autoDowngraded) return;
                if (mbps >= auth.AUTO_4K_MIN_MBPS) {
                    resolvedTier = "4k";
                    notifyQualitySubscribers();
                    videoSlides.forEach((slide) => {
                        const isActive = slide.classList.contains("is-active");
                        slide.querySelectorAll("video[data-protected-src]").forEach((video) => {
                            if (hydratedVideos.has(video) && video.paused && video.currentTime === 0) {
                                applyVideoQuality(video, null, isActive ? "auto" : "metadata");
                            }
                        });
                    });
                }
            }

            function runAutoProbe() {
                if (
                    !hasMultiQuality ||
                    qualityMode !== "auto" ||
                    autoDowngraded ||
                    !auth.canAttemptAuto4k()
                ) {
                    return;
                }
                const firstSdVideo = videoSlides
                    .map((slide) => slide.querySelector("video[data-protected-src-1080p]"))
                    .find(Boolean);
                const probeKey = firstSdVideo ? firstSdVideo.getAttribute("data-protected-src-1080p") : "";
                if (!probeKey) return;
                const probeUrl = auth.buildAuthedUrl(mediaBase, probeKey, token);
                if (auth.isHlsUrl(probeUrl)) return;

                const cachedMbps = auth.getCachedProbeMbps();
                if (cachedMbps !== null) {
                    probeStarted = true;
                    applyProbeMbps(cachedMbps);
                    return;
                }

                if (probeStarted) return;
                probeStarted = true;

                auth.measureProbeMbps(probeUrl, mediaSignal)
                    .then((mbps) => {
                        auth.saveCachedProbeMbps(mbps);
                        applyProbeMbps(mbps);
                    })
                    .catch((err) => {
                        if (err && err.status === 401) {
                            handleUnauthorized();
                        }
                    });
            }

            runAutoProbe();

            function scheduleAdjacentPrefetch(activeSlideIdx) {
                if (isLocked || mediaSignal.aborted || activeSlideIdx < 0) return;
                if (prefetchTimer !== null) {
                    clearTimeout(prefetchTimer);
                    prefetchTimer = null;
                }
                const neighbors = [allSlides[activeSlideIdx + 1], allSlides[activeSlideIdx - 1]];
                neighbors.forEach((neighbor) => {
                    if (!neighbor) return;
                    const v = neighbor.querySelector("video[data-protected-src]");
                    if (v && !hydratedVideos.has(v)) {
                        hydrateSlideVideos(neighbor, "metadata");
                    }
                });
            }

            function hydrateSlideVideos(slideEl, preloadMode) {
                if (!slideEl || isLocked || mediaSignal.aborted) return;
                const mode = preloadMode === "metadata" ? "metadata" : "auto";
                const slideIdx = allSlides.indexOf(slideEl);

                slideEl.querySelectorAll("video[data-protected-src]").forEach((video) => {
                    if (hydratedVideos.has(video)) {
                        if (mode === "auto") {
                            applyVideoQuality(video, null, "auto");
                        }
                        return;
                    }
                    if (!auth.resolveVideoKey(video, resolvedTier)) return;
                    hydratedVideos.add(video);

                    if (mode === "auto") {
                        let advanced = false;
                        const advanceQueue = () => {
                            if (advanced) return;
                            advanced = true;
                            scheduleAdjacentPrefetch(slideIdx);
                        };
                        if (prefetchTimer !== null) clearTimeout(prefetchTimer);
                        prefetchTimer = setTimeout(advanceQueue, 6000);
                        applyVideoQuality(video, advanceQueue, "auto");
                    } else {
                        applyVideoQuality(video, null, "metadata");
                    }
                });

                if (mode === "auto" && !slideEl.querySelector("video[data-protected-src]")) {
                    scheduleAdjacentPrefetch(slideIdx);
                }
            }

            root.classList.remove("is-locked");
            setStatus("", false);

            root.querySelectorAll("[data-protected-poster]").forEach((el) => {
                const posterKey = el.getAttribute("data-protected-poster");
                if (posterKey) {
                    if ("referrerPolicy" in el) el.referrerPolicy = "no-referrer";
                    el.setAttribute("poster", auth.buildAuthedUrl(mediaBase, posterKey, token));
                }
            });

            root.querySelectorAll("img[data-protected-src].lg-preview").forEach((img) => {
                const key = img.getAttribute("data-protected-src");
                if (!key) return;
                auth.hydrateProtectedImage(img, auth.buildAuthedUrl(mediaBase, key, token), "img.lg-photo-backdrop[data-protected-src]", {
                    signal: mediaSignal,
                    onUnauthorized: handleUnauthorized
                });
            });

            root.querySelectorAll("img[data-protected-src]:not(.lg-preview):not(.lg-photo-backdrop)").forEach((img) => {
                const key = img.getAttribute("data-protected-src");
                if (!key) return;
                auth.hydrateProtectedImage(img, auth.buildAuthedUrl(mediaBase, key, token), null, {
                    signal: mediaSignal,
                    onUnauthorized: handleUnauthorized
                });
            });

            const trackEl = root.querySelector(".lg-track");
            if (trackEl) {
                trackEl.addEventListener("bsod:slidechange", (e) => {
                    const nextSlide = (e && e.detail && e.detail.slide) || trackEl.querySelector(".lg-slide.is-active");
                    hydrateSlideVideos(nextSlide, "auto");
                }, { signal: mediaSignal });
            }

            const initialSlide = root.querySelector(".lg-slide.is-active") || root.querySelector(".lg-slide");
            hydrateSlideVideos(initialSlide, "auto");

            root.__bsodGalleryCtrl = {
                hasQuality: hasMultiQuality,
                getQualityController: () => qualityController,
                subscribeQuality(cb) {
                    qualitySubscribers.add(cb);
                    return () => qualitySubscribers.delete(cb);
                },
                getVideoUrl(videoEl) {
                    if (!videoEl) return "";
                    const key = auth.resolveVideoKey(videoEl, resolvedTier);
                    return key ? auth.buildAuthedUrl(mediaBase, key, token) : "";
                },
                getImageUrl(imgEl) {
                    if (!imgEl) return "";
                    const key = imgEl.getAttribute("data-protected-src");
                    return key ? auth.buildAuthedUrl(mediaBase, key, token) : (imgEl.currentSrc || imgEl.getAttribute("src") || "");
                },
                getPosterUrl(videoEl) {
                    if (!videoEl) return "";
                    const key = videoEl.getAttribute("data-protected-poster");
                    return key ? auth.buildAuthedUrl(mediaBase, key, token) : (videoEl.getAttribute("poster") || "");
                },
                onUnauthorized: handleUnauthorized
            };

            if (galleryApi && typeof galleryApi.updateActiveUI === "function") {
                requestAnimationFrame(() => {
                    if (!(signal && signal.aborted)) {
                        galleryApi.updateActiveUI(0);
                    }
                });
            }
        }

        function onMediaUnlocked(e) {
            if (!isLocked || (signal && signal.aborted)) return;
            const sharedToken = (e && e.detail && e.detail.token) || auth.getCachedToken();
            if (sharedToken) unlockGallery(sharedToken);
        }

        function cleanup() {
            window.removeEventListener("bsod:media-unlocked", onMediaUnlocked);
            clearProtectedMedia();
            removeTurnstile();
        }

        if (signal) {
            signal.addEventListener("abort", cleanup, { once: true });
        }

        window.addEventListener("bsod:media-unlocked", onMediaUnlocked, signal ? { signal } : undefined);

        const cachedToken = auth.getCachedToken();
        if (cachedToken) {
            unlockGallery(cachedToken);
        } else {
            root.classList.add("is-locked");
            mountTurnstile();
        }

        return cleanup;
    }

    function setupPublicHlsVideos(root, signal) {
        const auth = window.bsodMediaAuth;
        const hlsInstances = new Set();
        root.querySelectorAll("video").forEach((video) => {
            const rawSrc = video.getAttribute("src") || "";
            if (rawSrc && auth && auth.isHlsUrl(rawSrc)) {
                auth.attachVideoSource({ video, url: rawSrc, hlsInstances, signal });
            }
        });

        function cleanup() {
            for (const instance of Array.from(hlsInstances)) {
                hlsInstances.delete(instance);
                try {
                    instance.destroy();
                } catch (_) {}
            }
        }

        if (signal) {
            signal.addEventListener("abort", cleanup, { once: true });
        }

        return cleanup;
    }

    window.bsodMediaGate = {
        setupQualityUI,
        setupProtectedGallery,
        setupPublicHlsVideos
    };
})();
