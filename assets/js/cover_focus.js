(function () {
    var FOCUS_GRID = 48;
    var FOCUS_CACHE_PREFIX = "bsod-focus-v3:";
    var focusScratchCanvas = null;
    var focusScratchCtx = null;
    var focusMemCache = new Map();
    var gifPixelCache = new Map();
    var gifResolvedPixels = new Map();
    var boundAutoFocus = new WeakMap();

    function getFocusSrcKey(img) {
        return img.currentSrc || img.src || img.getAttribute("src") || "";
    }

    function isGifSrc(srcKey) {
        return /\.gif(\?|#|$)/i.test(srcKey);
    }

    function isSameOriginUrl(urlStr) {
        if (!urlStr) return false;
        try {
            var parsed = new URL(urlStr, window.location.href);
            return parsed.origin === window.location.origin;
        } catch (_) {
            return false;
        }
    }

    function ensureFocusScratchCtx(gridSize) {
        if (!focusScratchCanvas) {
            focusScratchCanvas = document.createElement("canvas");
            focusScratchCanvas.width = gridSize;
            focusScratchCanvas.height = gridSize;
            focusScratchCtx = focusScratchCanvas.getContext("2d", { willReadFrequently: true });
        }
        return focusScratchCtx;
    }

    function scoreGridPixels(data, GRID, imAr, targetAr) {
        var total = GRID * GRID;
        var gray = new Float32Array(total);
        var minLum = 1;
        var maxLum = 0;
        for (var i = 0, p = 0; i < total; i++, p += 4) {
            var lumVal = (0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]) / 255;
            gray[i] = lumVal;
            if (lumVal < minLum) minLum = lumVal;
            if (lumVal > maxLum) maxLum = lumVal;
        }

        var att = new Float32Array(total);
        var rowSum = new Float32Array(GRID);
        var skinRowSum = new Float32Array(GRID);
        var maxEdge = 0;
        for (var y = 0; y < GRID; y++) {
            var ry = (y + 0.5) / GRID;
            var yPrev = y > 0 ? y - 1 : 0;
            var yNext = y < GRID - 1 ? y + 1 : GRID - 1;
            var upperPrior = 0.018 * Math.max(0, 1 - ry / 0.5);
            var rSum = 0;
            var sRow = 0;

            for (var x = 0; x < GRID; x++) {
                var idx = y * GRID + x;
                var q = idx * 4;
                var r = data[q];
                var g = data[q + 1];
                var b = data[q + 2];
                var lum = gray[idx];

                var xPrev = x > 0 ? x - 1 : 0;
                var xNext = x < GRID - 1 ? x + 1 : GRID - 1;
                var gx = Math.abs(gray[y * GRID + xNext] - gray[y * GRID + xPrev]);
                var gy = Math.abs(gray[yNext * GRID + x] - gray[yPrev * GRID + x]);
                var rawEdge = Math.hypot(gx, gy);
                if (rawEdge > maxEdge) maxEdge = rawEdge;
                var edge = Math.min(rawEdge, 0.16) * 1.25;

                var mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
                var mn = r < g ? (r < b ? r : b) : (g < b ? g : b);
                var sat = (mx - mn) / (mx + 1);
                var skin = 0;
                if (
                    r > 60 && g > 40 && b > 20 &&
                    r > g && r > b &&
                    r - g >= 8 && r - g <= 95 &&
                    sat < 0.72
                ) {
                    skin = ry < 0.52 ? 0.75 : 0.15;
                }

                var whitePenalty = (lum > 0.78 && sat < 0.20 && ry > 0.48) ? 0.25 : 0;
                var rx = (x + 0.5) / GRID;
                var horizBias = 1 - 0.35 * Math.abs(rx - 0.5);
                var skinContrib = skin * horizBias;
                var score = (edge + skin + upperPrior - whitePenalty) * horizBias;
                var clamped = score > 0 ? score : 0;
                att[idx] = clamped;
                rSum += clamped;
                if (skinContrib > 0) sRow += skinContrib;
            }
            rowSum[y] = rSum;
            skinRowSum[y] = sRow;
        }

        // Animated title GIFs often begin with a solid uniform fade-in frame.
        if (maxLum - minLum < 0.08 && maxEdge < 0.05) {
            return { pos: "50% 0%", empty: true };
        }

        if (imAr < targetAr * 0.98) {
            var winH = Math.max(4, Math.min(GRID - 1, Math.round(GRID * (imAr / targetAr))));
            var upperLimit = Math.min(GRID, Math.ceil(GRID * 0.62));
            var upperSkinTotal = 0;
            var upperSkinWeightedY = 0;
            for (var sr = 0; sr < upperLimit; sr++) {
                upperSkinTotal += skinRowSum[sr];
                upperSkinWeightedY += (sr + 0.5) * skinRowSum[sr];
            }
            var hasUpperPortrait = upperSkinTotal > 1.5;
            var skinCenterY = hasUpperPortrait ? (upperSkinWeightedY / upperSkinTotal) : 0;
            var isWideCrop = targetAr >= 2.1 || (targetAr / Math.max(0.01, imAr)) >= 1.6;
            var framingScale = hasUpperPortrait
                ? Math.min(upperSkinTotal * 0.65, 28) * (isWideCrop ? 1.25 : 1.0)
                : 0;

            var bestY = 0;
            var bestScoreY = -1e9;
            for (var y0 = 0; y0 <= GRID - winH; y0++) {
                var sumY = 0;
                for (var k = 0; k < winH; k++) sumY += rowSum[y0 + k];

                // Symmetric edge-cut penalties so neither top nor bottom crop boundary slices a face/subject.
                if (y0 > 0 && skinRowSum[y0 - 1] > 0.25 && (skinRowSum[y0] > skinRowSum[y0 - 1] * 1.25 || skinRowSum[y0] > 0.25)) {
                    sumY -= Math.min(skinRowSum[y0 - 1], skinRowSum[y0]) * 1.8;
                }
                if (y0 + winH < GRID && skinRowSum[y0 + winH - 1] > 0.25 && skinRowSum[y0 + winH] > 0.25) {
                    sumY -= Math.min(skinRowSum[y0 + winH - 1], skinRowSum[y0 + winH]) * 1.8;
                }

                if (hasUpperPortrait) {
                    var desiredCenterY = y0 + winH * 0.44;
                    var distRatio = Math.abs(skinCenterY - desiredCenterY) / Math.max(1, winH * 0.5);
                    sumY += framingScale * Math.exp(-2.0 * distRatio * distRatio);
                }

                if (sumY > bestScoreY) {
                    bestScoreY = sumY;
                    bestY = y0;
                }
            }
            var pctY = Math.round((100 * bestY) / Math.max(1, GRID - winH));
            return { pos: "50% " + pctY + "%", empty: false };
        }

        if (imAr > targetAr * 1.02) {
            var winW = Math.max(4, Math.min(GRID - 1, Math.round(GRID * (targetAr / imAr))));
            var colSum = new Float32Array(GRID);
            for (var cx = 0; cx < GRID; cx++) {
                var cs = 0;
                for (var cy = 0; cy < GRID; cy++) cs += att[cy * GRID + cx];
                colSum[cx] = cs;
            }
            var bestX = 0;
            var bestScoreX = -1e9;
            for (var x0 = 0; x0 <= GRID - winW; x0++) {
                var sumX = 0;
                for (var kx = 0; kx < winW; kx++) sumX += colSum[x0 + kx];
                if (sumX > bestScoreX) {
                    bestScoreX = sumX;
                    bestX = x0;
                }
            }
            var pctX = Math.round((100 * bestX) / Math.max(1, GRID - winW));
            return { pos: pctX + "% 50%", empty: false };
        }

        return { pos: "50% 50%", empty: false };
    }

    function computeAutoFocusPosition(img, targetAr) {
        var ctx = ensureFocusScratchCtx(FOCUS_GRID);
        if (!ctx) return { pos: "50% 25%", empty: false, error: true };

        var data;
        try {
            ctx.clearRect(0, 0, FOCUS_GRID, FOCUS_GRID);
            ctx.drawImage(img, 0, 0, FOCUS_GRID, FOCUS_GRID);
            data = ctx.getImageData(0, 0, FOCUS_GRID, FOCUS_GRID).data;
        } catch (_) {
            return { pos: "50% 25%", empty: false, error: true };
        }

        var imAr = img.naturalWidth / img.naturalHeight;
        return scoreGridPixels(data, FOCUS_GRID, imAr, targetAr);
    }

    function decodeGifMiddlePixels(srcKey) {
        if (gifPixelCache.has(srcKey)) {
            return gifPixelCache.get(srcKey);
        }
        if (typeof window.ImageDecoder !== "function" || !isSameOriginUrl(srcKey)) {
            gifResolvedPixels.set(srcKey, null);
            var resolvedNull = Promise.resolve(null);
            gifPixelCache.set(srcKey, resolvedNull);
            return resolvedNull;
        }

        var promise = (async function () {
            var decoder = null;
            try {
                var supported = await window.ImageDecoder.isTypeSupported("image/gif");
                if (!supported) return null;

                var res = await fetch(srcKey, { credentials: "include" });
                if (!res || !res.ok) return null;
                var buf = await res.arrayBuffer();

                decoder = new window.ImageDecoder({ data: buf, type: "image/gif" });
                await decoder.tracks.ready;

                var track = decoder.tracks.selectedTrack;
                var frameCount = track && track.frameCount ? track.frameCount : 1;
                var candidates = [];
                if (frameCount > 1) {
                    candidates.push(Math.floor(frameCount * 0.5));
                    if (frameCount > 3) {
                        candidates.push(Math.floor(frameCount * 0.75));
                        candidates.push(Math.floor(frameCount * 0.25));
                    }
                } else {
                    candidates.push(0);
                }

                var ctx = ensureFocusScratchCtx(FOCUS_GRID);
                if (!ctx) return null;

                for (var i = 0; i < candidates.length; i++) {
                    var result = await decoder.decode({ frameIndex: candidates[i] });
                    var frame = result && result.image ? result.image : null;
                    if (!frame) continue;
                    var sampled = null;
                    try {
                        ctx.clearRect(0, 0, FOCUS_GRID, FOCUS_GRID);
                        ctx.drawImage(frame, 0, 0, FOCUS_GRID, FOCUS_GRID);
                        sampled = new Uint8ClampedArray(
                            ctx.getImageData(0, 0, FOCUS_GRID, FOCUS_GRID).data
                        );
                    } finally {
                        if (typeof frame.close === "function") frame.close();
                    }
                    if (sampled && !scoreGridPixels(sampled, FOCUS_GRID, 1, 1).empty) {
                        return sampled;
                    }
                }
                return null;
            } catch (_) {
                return null;
            } finally {
                if (decoder && typeof decoder.close === "function") {
                    try { decoder.close(); } catch (_) {}
                }
            }
        })().then(function (pixels) {
            gifResolvedPixels.set(srcKey, pixels || null);
            return pixels || null;
        });

        gifPixelCache.set(srcKey, promise);
        return promise;
    }

    function commitFocusResult(img, srcKey, arKey, cacheKey, pos) {
        focusMemCache.set(cacheKey, pos);
        try {
            window.sessionStorage.setItem(cacheKey, pos);
        } catch (_) {}
        img.style.objectPosition = pos;
        img.dataset.focusAr = arKey;
        img.dataset.focusSrc = srcKey;
    }

    function applyAutoFocusImage(img, retryTimers, signal) {
        if (!img) return;
        var manualPos = img.dataset.focus ? img.dataset.focus.trim() : "";
        if (manualPos) {
            if (img.style.objectPosition !== manualPos) {
                img.style.objectPosition = manualPos;
            }
            img.dataset.focusAr = "manual";
            return;
        }
        if (!img.complete || img.naturalWidth <= 0 || img.naturalHeight <= 0) return;
        if (window.getComputedStyle(img).objectFit !== "cover") return;

        var cw = img.clientWidth;
        var ch = img.clientHeight;
        if (cw < 20 || ch < 20) return;

        var targetAr = cw / ch;
        var arKey = String(Math.round(targetAr * 20));
        var srcKey = getFocusSrcKey(img);
        if (img.dataset.focusAr === arKey && img.dataset.focusSrc === srcKey) return;

        if (img.dataset.focusSrc !== srcKey || img.dataset.focusAr !== arKey) {
            delete img.dataset.focusRetries;
        }

        var imAr = img.naturalWidth / img.naturalHeight;
        if (Math.abs(imAr - targetAr) <= 0.04) {
            img.style.objectPosition = "50% 50%";
            img.dataset.focusAr = arKey;
            img.dataset.focusSrc = srcKey;
            return;
        }

        var cacheKey = FOCUS_CACHE_PREFIX + srcKey + "@" + arKey;
        var pos = focusMemCache.get(cacheKey);
        if (!pos) {
            try {
                pos = window.sessionStorage.getItem(cacheKey);
            } catch (_) {}
        }
        if (pos) {
            focusMemCache.set(cacheKey, pos);
            img.style.objectPosition = pos;
            img.dataset.focusAr = arKey;
            img.dataset.focusSrc = srcKey;
            return;
        }

        var isGif = isGifSrc(srcKey);
        if (isGif && gifResolvedPixels.has(srcKey)) {
            var cachedGifPixels = gifResolvedPixels.get(srcKey);
            if (cachedGifPixels) {
                var gifRes = scoreGridPixels(cachedGifPixels, FOCUS_GRID, imAr, targetAr);
                commitFocusResult(img, srcKey, arKey, cacheKey, gifRes.pos);
                return;
            }
        }

        var res = computeAutoFocusPosition(img, targetAr);
        if (res.error) {
            commitFocusResult(img, srcKey, arKey, cacheKey, res.pos);
            return;
        }

        if (isGif && !gifResolvedPixels.has(srcKey) && typeof window.ImageDecoder === "function" && isSameOriginUrl(srcKey)) {
            img.style.objectPosition = res.empty ? "50% 0%" : res.pos;
            decodeGifMiddlePixels(srcKey).then(function () {
                if (signal && signal.aborted) return;
                if (!img.isConnected) return;
                if (getFocusSrcKey(img) !== srcKey) return;
                var cwNow = img.clientWidth;
                var chNow = img.clientHeight;
                if (cwNow < 20 || chNow < 20) return;
                var arNow = String(Math.round((cwNow / chNow) * 20));
                if (arNow !== arKey) return;
                applyAutoFocusImage(img, retryTimers, signal);
            });
            return;
        }

        if (res.empty) {
            pos = isGif ? "50% 0%" : "50% 25%";
            commitFocusResult(img, srcKey, arKey, cacheKey, pos);
            return;
        }

        commitFocusResult(img, srcKey, arKey, cacheKey, res.pos);
    }

    function mountAutoFocusCovers(container, selector, signal) {
        if (!container) return;
        var sel = selector || "img";
        var retryTimers = new Set();
        var observedRo = new WeakSet();
        var observedIo = new WeakSet();
        var ro = null;
        var io = null;
        var mo = null;

        function observeImage(img) {
            if (!(img instanceof Element)) return;
            if (ro && !observedRo.has(img)) {
                observedRo.add(img);
                ro.observe(img);
            }
            if (ro) {
                var wrap = img.closest(".b-media-wrapper, .lg-media-wrap, .asc-media-wrap");
                if (wrap && !observedRo.has(wrap)) {
                    observedRo.add(wrap);
                    ro.observe(wrap);
                }
            }
            if (io && !observedIo.has(img)) {
                observedIo.add(img);
                io.observe(img);
            }
        }

        var scan = function () {
            container.querySelectorAll(sel).forEach(function (img) {
                observeImage(img);
                applyAutoFocusImage(img, retryTimers, signal);
            });
        };

        var containerMap = boundAutoFocus.get(container);
        if (containerMap && containerMap.has(sel)) {
            containerMap.get(sel)();
            return;
        }

        if (!containerMap) {
            containerMap = new Map();
            boundAutoFocus.set(container, containerMap);
        }
        containerMap.set(sel, scan);

        var onLoad = function (e) {
            var target = e.target;
            if (target && target.tagName === "IMG" && target.matches(sel)) {
                observeImage(target);
                applyAutoFocusImage(target, retryTimers, signal);
            }
        };
        container.addEventListener("load", onLoad, { capture: true, signal: signal });

        var onTransitionEnd = function (e) {
            if (e.propertyName !== "height" && e.propertyName !== "max-height") return;
            var target = e.target;
            if (!(target instanceof Element)) return;
            if (target.matches(sel)) {
                applyAutoFocusImage(target, retryTimers, signal);
            } else {
                target.querySelectorAll(sel).forEach(function (img) {
                    applyAutoFocusImage(img, retryTimers, signal);
                });
            }
        };
        container.addEventListener("transitionend", onTransitionEnd, { passive: true, signal: signal });

        var resizeTimer = 0;
        var scheduleScan = function () {
            if (resizeTimer) window.clearTimeout(resizeTimer);
            resizeTimer = window.setTimeout(scan, 100);
        };
        window.addEventListener("resize", scheduleScan, { passive: true, signal: signal });
        window.addEventListener("orientationchange", scheduleScan, { passive: true, signal: signal });

        var containerEl = container === document
            ? null
            : (container === document.documentElement ? document.body : container);

        if (typeof window.ResizeObserver === "function") {
            ro = new window.ResizeObserver(function (entries) {
                var needsFullScan = false;
                var imgsToSync = new Set();
                for (var i = 0; i < entries.length; i++) {
                    var target = entries[i].target;
                    if (containerEl && target === containerEl) {
                        needsFullScan = true;
                    } else if (target instanceof Element && target.matches(sel)) {
                        imgsToSync.add(target);
                    } else if (target instanceof Element) {
                        target.querySelectorAll(sel).forEach(function (img) {
                            imgsToSync.add(img);
                        });
                    }
                }
                imgsToSync.forEach(function (img) {
                    applyAutoFocusImage(img, retryTimers, signal);
                });
                if (needsFullScan) {
                    scheduleScan();
                }
            });
            if (containerEl instanceof Element && !observedRo.has(containerEl)) {
                observedRo.add(containerEl);
                ro.observe(containerEl);
            }
        }

        if (typeof window.IntersectionObserver === "function") {
            io = new window.IntersectionObserver(function (entries) {
                for (var i = 0; i < entries.length; i++) {
                    var entry = entries[i];
                    if (entry.isIntersecting) {
                        applyAutoFocusImage(entry.target, retryTimers, signal);
                    }
                }
            });
        }

        if (typeof window.MutationObserver === "function") {
            var moRoot = container === document ? (document.body || document.documentElement) : container;
            if (moRoot instanceof Node) {
                mo = new window.MutationObserver(function (mutations) {
                    for (var i = 0; i < mutations.length; i++) {
                        var added = mutations[i].addedNodes;
                        for (var j = 0; j < added.length; j++) {
                            var node = added[j];
                            if (!(node instanceof Element)) continue;
                            if (node.matches(sel)) {
                                observeImage(node);
                                applyAutoFocusImage(node, retryTimers, signal);
                            } else {
                                node.querySelectorAll(sel).forEach(function (img) {
                                    observeImage(img);
                                    applyAutoFocusImage(img, retryTimers, signal);
                                });
                            }
                        }
                    }
                });
                mo.observe(moRoot, { childList: true, subtree: true });
            }
        }

        scan();

        if (signal) {
            signal.addEventListener("abort", function () {
                if (resizeTimer) window.clearTimeout(resizeTimer);
                retryTimers.forEach(function (tid) {
                    window.clearTimeout(tid);
                });
                retryTimers.clear();
                if (ro) {
                    ro.disconnect();
                    ro = null;
                }
                if (io) {
                    io.disconnect();
                    io = null;
                }
                if (mo) {
                    mo.disconnect();
                    mo = null;
                }
                var map = boundAutoFocus.get(container);
                if (map) {
                    map.delete(sel);
                    if (map.size === 0) boundAutoFocus.delete(container);
                }
            }, { once: true });
        }
    }

    window.bsodAutoFocusCovers = mountAutoFocusCovers;
})();
