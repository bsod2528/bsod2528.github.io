(function () {
    var activeRaf = null;
    var TOP_OFFSET_PX = 16;

    function cancelScroll() {
        if (activeRaf !== null) {
            cancelAnimationFrame(activeRaf);
            activeRaf = null;
        }
    }

    function easeInOutCubic(t) {
        return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    }

    function smoothScrollToY(targetY) {
        cancelScroll();
        var maxY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
        var clampedTarget = Math.max(0, Math.min(maxY, Math.round(targetY)));
        var startY = window.scrollY || window.pageYOffset || 0;
        var delta = clampedTarget - startY;
        if (Math.abs(delta) < 2) {
            window.scrollTo(0, clampedTarget);
            return;
        }

        var duration = Math.min(680, Math.max(340, Math.abs(delta) * 0.42));
        var startTime = null;

        function step(now) {
            if (startTime === null) startTime = now;
            var elapsed = now - startTime;
            var progress = Math.min(1, elapsed / duration);
            var eased = easeInOutCubic(progress);
            window.scrollTo(0, startY + delta * eased);

            if (progress < 1) {
                activeRaf = requestAnimationFrame(step);
            } else {
                activeRaf = null;
            }
        }

        activeRaf = requestAnimationFrame(step);
    }

    function findHashTarget(hash) {
        if (!hash || hash === "#") return null;
        var raw = hash.slice(1);
        var el = document.getElementById(raw);
        if (el) return el;
        try {
            return document.getElementById(decodeURIComponent(raw));
        } catch (_) {
            return null;
        }
    }

    window.addEventListener("wheel", cancelScroll, { passive: true });
    window.addEventListener("touchstart", cancelScroll, { passive: true });
    window.addEventListener("keydown", function (e) {
        if (
            e.key === "ArrowUp" ||
            e.key === "ArrowDown" ||
            e.key === "PageUp" ||
            e.key === "PageDown" ||
            e.key === "Home" ||
            e.key === "End" ||
            e.key === " "
        ) {
            cancelScroll();
        }
    });

    document.addEventListener("click", function (e) {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
            return;
        }
        var anchor = e.target instanceof Element ? e.target.closest("a[href]") : null;
        if (!anchor) return;
        if (anchor.target && anchor.target !== "_self") return;

        var rawHref = anchor.getAttribute("href");
        if (!rawHref || rawHref.indexOf("#") === -1) return;

        var url;
        try {
            url = new URL(anchor.href, window.location.href);
        } catch (_) {
            return;
        }

        if (
            url.origin !== window.location.origin ||
            url.pathname !== window.location.pathname ||
            url.search !== window.location.search ||
            !url.hash
        ) {
            return;
        }

        var target = findHashTarget(url.hash);
        if (!target) return;

        e.preventDefault();

        // Defer one frame so mobile TOC collapse updates layout height before measuring target top.
        requestAnimationFrame(function () {
            var y = target.getBoundingClientRect().top + (window.scrollY || window.pageYOffset || 0) - TOP_OFFSET_PX;
            smoothScrollToY(y);
            if (window.history && window.history.replaceState) {
                window.history.replaceState(window.history.state, "", url.hash);
            }
        });
    });

    function mountScrollGallery(opts) {
        var track = opts.track;
        var slides = opts.slides || [];
        var dotsWrap = opts.dotsWrap;
        var counterEl = opts.counterEl;
        var prevBtn = opts.prevBtn;
        var nextBtn = opts.nextBtn;
        var dotClass = opts.dotClass || "asc-dot";
        var dotLabelPrefix = opts.dotLabelPrefix || "Go to slide ";
        var signal = opts.signal;

        var total = slides.length;
        if (!track || total === 0) return null;

        var localAbort = new AbortController();
        var activeSignal = localAbort.signal;
        var destroyed = false;

        function onExternalAbort() {
            destroy();
        }
        if (signal) {
            if (signal.aborted) return null;
            signal.addEventListener("abort", onExternalAbort, { once: true });
        }

        var listenerOpts = { signal: activeSignal };
        var passiveListenerOpts = { passive: true, signal: activeSignal };
        var activeIdx = 0;
        var hScrollRaf = null;
        var scrollSyncRaf = null;
        var isGliding = false;
        var dots = [];
        var fillEl = null;
        var snapCache = { positions: [], maxScroll: 0 };
        var resizeObserver = null;

        function refreshSnapCache() {
            var maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
            var positions = slides.map(function (slide) {
                return Math.max(0, Math.min(maxScroll, slide.offsetLeft));
            });
            snapCache = { positions: positions, maxScroll: maxScroll };
            return snapCache;
        }

        function getSnapState() {
            if (snapCache.positions.length !== total) {
                return refreshSnapCache();
            }
            return snapCache;
        }

        function syncFlowProgress(scrollLeftOpt) {
            if (!fillEl) return;
            var state = getSnapState();
            var maxScroll = state.maxScroll;
            if (maxScroll <= 1 || total <= 1) {
                fillEl.style.transform = "translate3d(0%, 0, 0)";
                return;
            }
            var snaps = state.positions;
            var rawLeft = typeof scrollLeftOpt === "number" ? scrollLeftOpt : track.scrollLeft;
            var sLeft = Math.max(0, Math.min(maxScroll, rawLeft));
            var exactIdx = 0;

            for (var i = 0; i < snaps.length - 1; i++) {
                var a = snaps[i];
                var b = snaps[i + 1];
                if (sLeft <= b || i === snaps.length - 2) {
                    var span = b - a;
                    var frac = span > 0 ? Math.max(0, Math.min(1, (sLeft - a) / span)) : 0;
                    exactIdx = i + frac;
                    break;
                }
            }

            var shiftPct = exactIdx * 100;
            fillEl.style.transform = "translate3d(" + shiftPct.toFixed(3) + "%, 0, 0)";
        }

        function cancelHorizontalGlide() {
            if (hScrollRaf !== null) {
                cancelAnimationFrame(hScrollRaf);
                hScrollRaf = null;
            }
            if (isGliding) {
                isGliding = false;
                track.style.scrollSnapType = "";
            }
        }

        function smoothScrollTrackTo(targetLeft) {
            cancelHorizontalGlide();
            var state = getSnapState();
            var maxScroll = state.maxScroll;
            var clamped = Math.max(0, Math.min(maxScroll, Math.round(targetLeft)));
            var startLeft = track.scrollLeft;
            var delta = clamped - startLeft;
            if (Math.abs(delta) < 2) {
                track.scrollLeft = clamped;
                syncFlowProgress(clamped);
                return;
            }

            isGliding = true;
            track.style.scrollSnapType = "none";
            var duration = Math.min(540, Math.max(320, Math.abs(delta) * 0.48));
            var startTime = null;

            function step(now) {
                if (!isGliding || destroyed) return;
                if (startTime === null) startTime = now;
                var elapsed = now - startTime;
                var progress = Math.min(1, elapsed / duration);
                var eased = easeInOutCubic(progress);
                var nextLeft = startLeft + delta * eased;
                track.scrollLeft = nextLeft;
                syncFlowProgress(nextLeft);

                if (progress < 1) {
                    hScrollRaf = requestAnimationFrame(step);
                } else {
                    hScrollRaf = null;
                    isGliding = false;
                    track.style.scrollSnapType = "";
                    syncFlowProgress(nextLeft);
                }
            }

            hScrollRaf = requestAnimationFrame(step);
        }

        if (dotsWrap) {
            dotsWrap.textContent = "";
            fillEl = document.createElement("span");
            fillEl.className = "scrub-fill";
            fillEl.setAttribute("aria-hidden", "true");
            fillEl.style.width = (100 / total).toFixed(4) + "%";
            dotsWrap.appendChild(fillEl);

            slides.forEach(function (slide, idx) {
                var dot = document.createElement("button");
                dot.type = "button";
                dot.className = idx === 0 ? dotClass + " is-active" : dotClass;
                var title = slide.getAttribute("data-title");
                dot.setAttribute("aria-label", title ? "Show " + title : dotLabelPrefix + (idx + 1));
                dot.setAttribute("aria-pressed", idx === 0 ? "true" : "false");
                dot.addEventListener(
                    "click",
                    function () {
                        goToIndex(idx);
                    },
                    listenerOpts
                );
                dotsWrap.appendChild(dot);
                dots.push(dot);
            });
        }

        function updateActiveUI(idx) {
            activeIdx = Math.max(0, Math.min(total - 1, idx));
            var scrollLeftNow = fillEl ? track.scrollLeft : 0;

            track.classList.toggle("is-at-end", activeIdx >= total - 1);
            slides.forEach(function (slide, i) {
                var on = i === activeIdx;
                slide.classList.toggle("is-active", on);
                if (!on) {
                    slide.querySelectorAll("video").forEach(function (v) {
                        if (!v.paused) v.pause();
                    });
                }
            });
            dots.forEach(function (dot, i) {
                var on = i === activeIdx;
                dot.classList.toggle("is-active", on);
                dot.setAttribute("aria-pressed", on ? "true" : "false");
            });
            if (counterEl) {
                counterEl.textContent = activeIdx + 1 + " / " + total;
            }
            if (prevBtn) {
                prevBtn.disabled = activeIdx <= 0;
            }
            if (nextBtn) {
                nextBtn.disabled = activeIdx >= total - 1;
            }
            if (fillEl) {
                syncFlowProgress(scrollLeftNow);
            }
            track.dispatchEvent(new CustomEvent("bsod:slidechange", {
                detail: { index: activeIdx, slide: slides[activeIdx] || null }
            }));
        }

        function goToIndex(idx) {
            var clamped = Math.max(0, Math.min(total - 1, idx));
            var state = refreshSnapCache();
            var targetLeft = state.positions[clamped] || 0;
            updateActiveUI(clamped);
            smoothScrollTrackTo(targetLeft);
        }

        function detectClosestSlide() {
            if (isGliding) return;
            var state = getSnapState();
            var scrollLeft = track.scrollLeft;
            var maxScroll = state.maxScroll;
            syncFlowProgress(scrollLeft);
            if (maxScroll > 0 && Math.abs(scrollLeft - maxScroll) <= 4) {
                updateActiveUI(total - 1);
                return;
            }
            var snaps = state.positions;
            var bestIdx = 0;
            var bestDist = Infinity;
            snaps.forEach(function (snapLeft, idx) {
                var dist = Math.abs(snapLeft - scrollLeft);
                if (dist < bestDist) {
                    bestDist = dist;
                    bestIdx = idx;
                }
            });
            updateActiveUI(bestIdx);
        }

        function onResize() {
            refreshSnapCache();
            syncFlowProgress();
        }

        window.addEventListener("resize", onResize, { passive: true });
        if (typeof ResizeObserver === "function") {
            resizeObserver = new ResizeObserver(onResize);
            resizeObserver.observe(track);
            if (slides[0]) resizeObserver.observe(slides[0]);
        }

        track.addEventListener(
            "scroll",
            function () {
                if (isGliding) return;
                if (scrollSyncRaf !== null) return;
                scrollSyncRaf = requestAnimationFrame(function () {
                    scrollSyncRaf = null;
                    detectClosestSlide();
                });
            },
            passiveListenerOpts
        );

        track.addEventListener("wheel", cancelHorizontalGlide, passiveListenerOpts);
        track.addEventListener("touchstart", cancelHorizontalGlide, passiveListenerOpts);
        track.addEventListener("pointerdown", cancelHorizontalGlide, passiveListenerOpts);

        track.addEventListener(
            "keydown",
            function (e) {
                if (e.key === "ArrowRight") {
                    e.preventDefault();
                    goToIndex(activeIdx + 1);
                } else if (e.key === "ArrowLeft") {
                    e.preventDefault();
                    goToIndex(activeIdx - 1);
                }
            },
            listenerOpts
        );

        if (prevBtn) {
            prevBtn.addEventListener(
                "click",
                function () {
                    goToIndex(activeIdx - 1);
                },
                listenerOpts
            );
        }

        if (nextBtn) {
            nextBtn.addEventListener(
                "click",
                function () {
                    goToIndex(activeIdx + 1);
                },
                listenerOpts
            );
        }

        function destroy() {
            if (destroyed) return;
            destroyed = true;
            cancelHorizontalGlide();
            if (scrollSyncRaf !== null) {
                cancelAnimationFrame(scrollSyncRaf);
                scrollSyncRaf = null;
            }
            window.removeEventListener("resize", onResize);
            if (resizeObserver) {
                resizeObserver.disconnect();
                resizeObserver = null;
            }
            if (signal) {
                signal.removeEventListener("abort", onExternalAbort);
            }
            localAbort.abort();
        }

        refreshSnapCache();
        updateActiveUI(0);
        return {
            goToIndex: goToIndex,
            updateActiveUI: updateActiveUI,
            refreshLayout: onResize,
            destroy: destroy,
            slides: slides,
            track: track
        };
    }

    document.addEventListener("click", function (e) {
        var foldBtn = e.target instanceof Element ? e.target.closest(".lg-fold-btn, .asc-fold-btn") : null;
        if (!foldBtn) return;
        var isArchive = foldBtn.classList.contains("asc-fold-btn");
        var gallery = foldBtn.closest(isArchive ? ".asc-year-group" : ".latest-gallery");
        if (!gallery) return;
        var isOpen = gallery.classList.toggle("is-open");
        foldBtn.setAttribute("aria-expanded", String(isOpen));
        foldBtn.setAttribute("aria-label", isOpen ? "Collapse gallery" : "Expand gallery");
        foldBtn.textContent = isOpen ? "[-]" : "[+]";
        gallery.querySelectorAll("video").forEach(function (v) {
            if (v.dataset.bsodCustomControls === "1") {
                if (!isOpen && !v.paused) v.pause();
                return;
            }
            if (!isOpen) {
                if (!v.paused) v.pause();
                if (v.hasAttribute("controls")) {
                    v.dataset.hadControls = "1";
                    v.removeAttribute("controls");
                }
            } else if (v.dataset.hadControls === "1") {
                v.setAttribute("controls", "");
            }
        });
    });

    window.bsodSmoothScrollTo = smoothScrollToY;
    window.bsodMountScrollGallery = mountScrollGallery;
})();
