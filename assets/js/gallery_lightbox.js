(function () {
    function mountGalleryLightbox({ root, slides, galleryApi, fsBtn, kickerText, bindSlideClicks = true, signal }) {
        if (!root || !slides || slides.length === 0) {
            return () => {};
        }

        const resolvedFsBtn = fsBtn || root.querySelector(".lg-fs-btn");
        const resolvedKicker = kickerText || (root.querySelector(".lg-kicker") && root.querySelector(".lg-kicker").textContent) || "gallery";
        const total = slides.length;
        let closeCurrent = null;

        function formatAudioTime(sec) {
            if (!Number.isFinite(sec) || sec < 0) return "--:--";
            const m = Math.floor(sec / 60);
            const s = Math.floor(sec % 60);
            return `${m}:${String(s).padStart(2, "0")}`;
        }

        function readSlideMeta(slideEl) {
            const inlineVideo = slideEl.querySelector("video.lg-video, video");
            const inlineAudio = !inlineVideo ? slideEl.querySelector("audio.mv-audio, audio") : null;
            const inlineImg = !inlineVideo ? slideEl.querySelector("img.lg-preview, img.asc-img, img.mv-img") : null;
            const titleEl = slideEl.querySelector(".lg-title, .asc-title, .mv-title");
            const excerptEl = slideEl.querySelector(".lg-excerpt, .asc-excerpt, .mv-excerpt");
            const badgeEl = slideEl.querySelector(".lg-badge, .asc-no, .mv-badge");
            const dateEl = slideEl.querySelector(".lg-date, .asc-meta, .mv-date");
            const fallbackEl = slideEl.querySelector(".lg-fallback-label, .asc-fallback-label");

            let titleText = slideEl.getAttribute("data-title") || "";
            if (!titleText && titleEl) {
                const clone = titleEl.cloneNode(true);
                clone.querySelectorAll(".lg-open-cue").forEach((c) => c.remove());
                titleText = clone.textContent.trim();
            }

            const badgeText = slideEl.getAttribute("data-badge") || (badgeEl && badgeEl.textContent.trim()) || "";
            const excerptText = slideEl.getAttribute("data-excerpt") || (excerptEl && excerptEl.textContent.trim()) || "";
            const dateText = slideEl.getAttribute("data-date-display") || slideEl.getAttribute("data-date") || (dateEl && dateEl.textContent.trim()) || "";

            return {
                slideEl,
                kind: inlineVideo ? "video" : inlineAudio ? "audio" : inlineImg ? "image" : "card",
                inlineVideo,
                inlineAudio,
                inlineImg,
                href: slideEl.tagName === "A" ? (slideEl.getAttribute("href") || "") : (slideEl.getAttribute("data-href") || ""),
                fallbackLabel: (fallbackEl && fallbackEl.textContent.trim()) || "page",
                title: titleText,
                subtitle: slideEl.getAttribute("data-subtitle") || "",
                spotify: slideEl.getAttribute("data-spotify") || "",
                youtube: slideEl.getAttribute("data-youtube") || "",
                apple: slideEl.getAttribute("data-apple") || "",
                tidal: slideEl.getAttribute("data-tidal") || "",
                excerpt: excerptText,
                badge: badgeText,
                date: dateText
            };
        }

        function resolveSlideMedia(meta) {
            const ctrl = root.__bsodGalleryCtrl;
            if (meta.kind === "video" && meta.inlineVideo) {
                const url = ctrl ? ctrl.getVideoUrl(meta.inlineVideo) : (meta.inlineVideo.currentSrc || meta.inlineVideo.getAttribute("src") || "");
                const poster = ctrl ? ctrl.getPosterUrl(meta.inlineVideo) : (meta.inlineVideo.getAttribute("poster") || "");
                return {
                    url,
                    poster,
                    onUnauthorized: ctrl ? ctrl.onUnauthorized : null
                };
            }
            if (meta.kind === "audio" && meta.inlineAudio) {
                const audioUrl = ctrl && typeof ctrl.getAudioUrl === "function"
                    ? ctrl.getAudioUrl(meta.inlineAudio)
                    : (meta.inlineAudio.currentSrc || meta.inlineAudio.getAttribute("src") || "");
                const artUrl = meta.inlineImg
                    ? (ctrl ? ctrl.getImageUrl(meta.inlineImg) : (meta.inlineImg.currentSrc || meta.inlineImg.getAttribute("src") || ""))
                    : "";
                return {
                    url: artUrl,
                    audioUrl,
                    poster: "",
                    onUnauthorized: ctrl ? ctrl.onUnauthorized : null
                };
            }
            if (meta.inlineImg) {
                const url = ctrl ? ctrl.getImageUrl(meta.inlineImg) : (meta.inlineImg.currentSrc || meta.inlineImg.getAttribute("src") || "");
                return { url, poster: "", onUnauthorized: ctrl ? ctrl.onUnauthorized : null };
            }
            return { url: "", poster: "", onUnauthorized: null };
        }

        function openAt(startIndex) {
            if (root.classList.contains("is-locked") || (signal && signal.aborted)) return;
            if (typeof closeCurrent === "function") closeCurrent();

            const auth = window.bsodMediaAuth;
            const mountVctl = window.bsodMountVideoControls;
            const lastFocus = document.activeElement;
            const lbAbort = new AbortController();
            const lbSignal = lbAbort.signal;
            const lbHlsInstances = new Set();
            const items = slides.map(readSlideMeta);

            let activeIdx = Math.max(0, Math.min(total - 1, Number(startIndex) || 0));
            let syncScrollRaf = null;
            let dragRaf = null;
            let pendingDragLeft = null;
            let removeTimer = null;
            let unsubQuality = null;

            const startMeta = items[activeIdx];
            let initialResumeTime = 0;
            let initialWasPlaying = false;
            if (startMeta && startMeta.inlineVideo) {
                initialResumeTime = Number.isFinite(startMeta.inlineVideo.currentTime) ? startMeta.inlineVideo.currentTime : 0;
                initialWasPlaying = !startMeta.inlineVideo.paused && !startMeta.inlineVideo.ended;
                if (!startMeta.inlineVideo.paused) startMeta.inlineVideo.pause();
            }

            const overlay = document.createElement("div");
            overlay.className = "lg-lightbox";
            overlay.setAttribute("role", "dialog");
            overlay.setAttribute("aria-modal", "true");
            overlay.setAttribute("aria-label", `${resolvedKicker} fullscreen viewer`);

            const head = document.createElement("div");
            head.className = "lg-lb-head";

            const headLeft = document.createElement("div");
            headLeft.className = "lg-lb-head-left";
            const kickerEl = document.createElement("span");
            kickerEl.className = "lg-lb-kicker";
            kickerEl.textContent = resolvedKicker;
            const counterEl = document.createElement("span");
            counterEl.className = "lg-lb-counter";
            headLeft.appendChild(kickerEl);
            headLeft.appendChild(counterEl);

            const actionsEl = document.createElement("div");
            actionsEl.className = "lg-lb-actions";

            const ctrl = root.__bsodGalleryCtrl;
            let lbQualityBtn = null;
            const qc = ctrl && typeof ctrl.getQualityController === "function" ? ctrl.getQualityController() : null;
            if (ctrl && ctrl.hasQuality && qc) {
                lbQualityBtn = document.createElement("button");
                lbQualityBtn.type = "button";
                lbQualityBtn.className = "lg-lb-quality-btn";
                lbQualityBtn.setAttribute("aria-label", "Cycle video quality");
                const syncQualityBtn = () => {
                    const m = qc.getMode();
                    const t = qc.getResolvedTier();
                    lbQualityBtn.textContent = m === "auto" ? `quality: auto (${t})` : `quality: ${t}`;
                };
                syncQualityBtn();
                lbQualityBtn.addEventListener("click", () => {
                    const cur = qc.getMode();
                    const next = cur === "auto" ? "4k" : cur === "4k" ? "1080p" : "auto";
                    qc.setMode(next);
                }, { signal: lbSignal });
                unsubQuality = ctrl.subscribeQuality(() => {
                    syncQualityBtn();
                    const activeEntry = slideEntries[activeIdx];
                    if (activeEntry && activeEntry.meta.kind === "video" && activeEntry.videoEl) {
                        const resumeAt = Number.isFinite(activeEntry.videoEl.currentTime) ? activeEntry.videoEl.currentTime : 0;
                        const playingNow = !activeEntry.videoEl.paused && !activeEntry.videoEl.ended;
                        attachLightboxVideo(activeEntry, resumeAt, playingNow);
                    }
                });
                actionsEl.appendChild(lbQualityBtn);
            }

            const closeBtn = document.createElement("button");
            closeBtn.type = "button";
            closeBtn.className = "lg-lb-close";
            closeBtn.textContent = "[close]";
            closeBtn.setAttribute("aria-label", "Close fullscreen gallery");
            actionsEl.appendChild(closeBtn);

            head.appendChild(headLeft);
            head.appendChild(actionsEl);

            const stage = document.createElement("div");
            stage.className = "lg-lb-stage";
            const track = document.createElement("div");
            track.className = "lg-lb-track";
            stage.appendChild(track);

            let prevBtn = null;
            let nextBtn = null;
            if (total > 1) {
                prevBtn = document.createElement("button");
                prevBtn.type = "button";
                prevBtn.className = "lg-lb-arrow lg-lb-arrow--prev";
                prevBtn.textContent = "←";
                prevBtn.setAttribute("aria-label", "Previous media");

                nextBtn = document.createElement("button");
                nextBtn.type = "button";
                nextBtn.className = "lg-lb-arrow lg-lb-arrow--next";
                nextBtn.textContent = "→";
                nextBtn.setAttribute("aria-label", "Next media");

                stage.appendChild(prevBtn);
                stage.appendChild(nextBtn);
            }

            const foot = document.createElement("div");
            foot.className = "lg-lb-foot";
            const metaRow = document.createElement("div");
            metaRow.className = "lg-lb-meta";
            const copyBox = document.createElement("div");
            copyBox.className = "lg-lb-copy";
            const titleEl = document.createElement("div");
            titleEl.className = "lg-lb-title";
            const excerptEl = document.createElement("div");
            excerptEl.className = "lg-lb-excerpt";
            copyBox.appendChild(titleEl);
            copyBox.appendChild(excerptEl);

            const badgesBox = document.createElement("div");
            badgesBox.className = "lg-lb-badges";
            const dateBadgeEl = document.createElement("span");
            dateBadgeEl.className = "lg-lb-date";
            const badgeEl = document.createElement("span");
            badgeEl.className = "lg-lb-badge";
            const openLinkEl = document.createElement("a");
            openLinkEl.className = "lg-lb-open";
            openLinkEl.textContent = "open page →";
            openLinkEl.hidden = true;
            openLinkEl.addEventListener("click", () => {
                closeLightbox();
            }, { signal: lbSignal });
            badgesBox.appendChild(dateBadgeEl);
            badgesBox.appendChild(badgeEl);
            badgesBox.appendChild(openLinkEl);

            metaRow.appendChild(copyBox);
            metaRow.appendChild(badgesBox);
            foot.appendChild(metaRow);

            const lbDots = [];
            if (total > 1) {
                const dotsEl = document.createElement("div");
                dotsEl.className = "lg-lb-dots";
                for (let i = 0; i < total; i++) {
                    const dot = document.createElement("button");
                    dot.type = "button";
                    dot.className = "lg-lb-dot";
                    dot.setAttribute("aria-label", `Go to item ${i + 1}`);
                    dot.addEventListener("click", () => goToLightboxIndex(i), { signal: lbSignal });
                    dotsEl.appendChild(dot);
                    lbDots.push(dot);
                }
                foot.appendChild(dotsEl);
            }

            overlay.appendChild(head);
            overlay.appendChild(stage);
            overlay.appendChild(foot);

            let suppressBackdropClick = false;
            const attachMediaHref = (node, href) => {
                if (!href) return node;
                const link = document.createElement("a");
                link.className = "lg-lb-media-link";
                link.href = href;
                link.draggable = false;
                link.addEventListener("click", (e) => {
                    if (suppressBackdropClick) {
                        suppressBackdropClick = false;
                        e.preventDefault();
                        return;
                    }
                    closeLightbox();
                }, { signal: lbSignal });
                link.appendChild(node);
                return link;
            };

            const dock = window.bsodDockPlayer || null;
            const slideEntries = items.map((meta, idx) => {
                const slide = document.createElement("div");
                slide.className = "lg-lb-slide"
                    + (meta.kind === "video" ? " lg-lb-slide--video" : "")
                    + (meta.kind === "audio" ? " lg-lb-slide--audio" : "");
                let videoEl = null;
                let imgEl = null;
                let audioUi = null;
                if (meta.kind === "video") {
                    videoEl = document.createElement("video");
                    videoEl.className = "lg-lb-media lg-lb-video";
                    videoEl.controls = false;
                    videoEl.playsInline = true;
                    videoEl.preload = "auto";
                    if (root.dataset.lgProtected === "true") {
                        videoEl.referrerPolicy = "no-referrer";
                        videoEl.setAttribute("controlsList", "nodownload");
                        videoEl.addEventListener("contextmenu", (e) => e.preventDefault(), { signal: lbSignal });
                    }
                    slide.appendChild(videoEl);
                    if (typeof mountVctl === "function") {
                        mountVctl(videoEl, slide, {
                            signal: lbSignal,
                            showFullscreen: true,
                            onFullscreen: () => {
                                if (document.fullscreenElement) {
                                    document.exitFullscreen().catch(() => {});
                                } else if (slide.requestFullscreen) {
                                    slide.requestFullscreen().catch(() => {});
                                } else if (videoEl.webkitEnterFullscreen) {
                                    try { videoEl.webkitEnterFullscreen(); } catch (_) {}
                                }
                            }
                        });
                    }
                } else if (meta.kind === "audio") {
                    const panel = document.createElement("div");
                    panel.className = "lg-lb-audio-panel";

                    const kickerBadge = document.createElement("div");
                    kickerBadge.className = "lg-lb-audio-kicker";
                    kickerBadge.textContent = `>_ ${meta.badge || "audio"}`;
                    panel.appendChild(kickerBadge);

                    const bar = document.createElement("div");
                    bar.className = "lg-lb-audio-bar";
                    const playBtn = document.createElement("button");
                    playBtn.type = "button";
                    playBtn.className = "lg-lb-audio-play";
                    playBtn.setAttribute("aria-label", `Play ${meta.title || "audio"}`);
                    const playIcon = document.createElement("span");
                    playIcon.className = "lg-lb-audio-icon";
                    playIcon.setAttribute("aria-hidden", "true");
                    playBtn.appendChild(playIcon);

                    const seekEl = document.createElement("div");
                    seekEl.className = "lg-lb-audio-seek";
                    seekEl.setAttribute("role", "slider");
                    seekEl.tabIndex = 0;
                    seekEl.setAttribute("aria-label", "Seek audio");
                    seekEl.setAttribute("aria-valuemin", "0");
                    seekEl.setAttribute("aria-valuemax", "100");
                    seekEl.setAttribute("aria-valuenow", "0");
                    const seekFill = document.createElement("div");
                    seekFill.className = "lg-lb-audio-seek-fill";
                    seekEl.appendChild(seekFill);

                    const timeEl = document.createElement("span");
                    timeEl.className = "lg-lb-audio-time";
                    timeEl.textContent = "0:00 / --:--";

                    bar.appendChild(playBtn);
                    bar.appendChild(seekEl);
                    bar.appendChild(timeEl);
                    panel.appendChild(bar);
                    slide.appendChild(panel);

                    const buildMeta = (audioUrl) => {
                        const pageUrl = meta.href || window.location.pathname;
                        const links = [{ label: "page", url: pageUrl, external: false }];
                        if (meta.spotify) links.push({ label: "spotify", url: meta.spotify, external: true });
                        if (meta.youtube) links.push({ label: "yt music", url: meta.youtube, external: true });
                        if (meta.apple) links.push({ label: "apple", url: meta.apple, external: true });
                        if (meta.tidal) links.push({ label: "tidal", url: meta.tidal, external: true });
                        return { src: audioUrl, title: meta.title || "audio snippet", subtitle: meta.subtitle || "", pageUrl, links };
                    };

                    playBtn.addEventListener("click", (e) => {
                        e.stopPropagation();
                        const info = resolveSlideMedia(meta);
                        if (!info.audioUrl || !dock) return;
                        dock.togglePlay(buildMeta(info.audioUrl));
                    }, { signal: lbSignal });

                    let dragging = false;
                    const scrubAt = (clientX) => {
                        const info = resolveSlideMedia(meta);
                        if (!info.audioUrl || !dock) return;
                        const rect = seekEl.getBoundingClientRect();
                        if (!rect.width) return;
                        const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
                        if (dock.getSnapshot().src !== info.audioUrl) {
                            dock.loadTrack(buildMeta(info.audioUrl));
                        }
                        dock.seekRatio(ratio);
                    };
                    seekEl.addEventListener("pointerdown", (e) => {
                        e.stopPropagation();
                        dragging = true;
                        scrubAt(e.clientX);
                    }, { signal: lbSignal });
                    window.addEventListener("pointermove", (e) => {
                        if (dragging) scrubAt(e.clientX);
                    }, { signal: lbSignal });
                    window.addEventListener("pointerup", () => {
                        dragging = false;
                    }, { signal: lbSignal });

                    audioUi = { bar, playBtn, seekEl, seekFill, timeEl };
                } else if (meta.kind === "image") {
                    imgEl = document.createElement("img");
                    imgEl.className = "lg-lb-media";
                    imgEl.alt = meta.title || "gallery photo";
                    imgEl.decoding = "async";
                    imgEl.draggable = false;
                    if (root.dataset.lgProtected === "true") {
                        imgEl.referrerPolicy = "no-referrer";
                        imgEl.addEventListener("contextmenu", (e) => e.preventDefault(), { signal: lbSignal });
                    }
                    slide.appendChild(attachMediaHref(imgEl, meta.href));
                } else {
                    const card = document.createElement("div");
                    card.className = "lg-lb-fallback";
                    const fLbl = document.createElement("span");
                    fLbl.className = "lg-lb-fallback-label";
                    fLbl.textContent = meta.fallbackLabel || "page";
                    const fTitle = document.createElement("div");
                    fTitle.className = "lg-lb-fallback-title";
                    fTitle.textContent = meta.title || "";
                    card.appendChild(fLbl);
                    card.appendChild(fTitle);
                    slide.appendChild(attachMediaHref(card, meta.href));
                }
                track.appendChild(slide);
                return { idx, meta, slide, videoEl, imgEl, audioUi, loadedUrl: "", videoAbort: null };
            });

            let unsubAudioDock = null;
            if (dock && slideEntries.some((en) => en.audioUi)) {
                unsubAudioDock = dock.subscribe((snap) => {
                    slideEntries.forEach((en) => {
                        if (!en.audioUi) return;
                        const info = resolveSlideMedia(en.meta);
                        const isMine = Boolean(info.audioUrl) && snap.src === info.audioUrl;
                        const playing = isMine && snap.playing;
                        en.audioUi.bar.classList.toggle("is-playing", playing);
                        en.audioUi.playBtn.setAttribute("aria-pressed", String(playing));
                        en.audioUi.seekFill.style.width = `${isMine ? snap.pct : 0}%`;
                        en.audioUi.seekEl.setAttribute("aria-valuenow", String(Math.round(isMine ? snap.pct : 0)));
                        const ownDur = en.meta.inlineAudio && Number.isFinite(en.meta.inlineAudio.duration) ? en.meta.inlineAudio.duration : 0;
                        const dur = isMine && snap.duration > 0 ? snap.duration : ownDur;
                        en.audioUi.timeEl.textContent = info.audioUrl
                            ? `${formatAudioTime(isMine ? snap.currentTime : 0)} / ${formatAudioTime(dur > 0 ? dur : NaN)}`
                            : "locked";
                    });
                });
            }

            function detachLightboxVideo(entry) {
                if (!entry || !entry.videoEl) return;
                if (auth) auth.destroyVideoHls(entry.videoEl, lbHlsInstances);
                if (entry.videoAbort) {
                    entry.videoAbort.abort();
                    entry.videoAbort = null;
                }
                try {
                    if (!entry.videoEl.paused) entry.videoEl.pause();
                    entry.videoEl.removeAttribute("src");
                    entry.videoEl.load();
                } catch (_) {}
                entry.loadedUrl = "";
            }

            function attachLightboxVideo(entry, resumeTime, autoPlay) {
                if (!entry || !entry.videoEl || lbSignal.aborted) return;
                const info = resolveSlideMedia(entry.meta);
                if (!info.url) return;
                if (info.poster) {
                    entry.videoEl.poster = info.poster;
                }
                if (entry.loadedUrl === info.url) {
                    if (resumeTime > 0 && Number.isFinite(entry.videoEl.duration) && resumeTime < entry.videoEl.duration) {
                        entry.videoEl.currentTime = resumeTime;
                    }
                    if (autoPlay && entry.videoEl.paused) {
                        entry.videoEl.play().catch(() => {});
                    }
                    return;
                }
                if (entry.videoAbort) entry.videoAbort.abort();
                const localAbort = new AbortController();
                entry.videoAbort = localAbort;
                const onLbAbort = () => localAbort.abort();
                lbSignal.addEventListener("abort", onLbAbort, { once: true });
                localAbort.signal.addEventListener("abort", () => {
                    lbSignal.removeEventListener("abort", onLbAbort);
                }, { once: true });

                entry.loadedUrl = info.url;
                if (resumeTime > 0 || autoPlay) {
                    entry.videoEl.addEventListener("loadedmetadata", () => {
                        if (localAbort.signal.aborted) return;
                        if (resumeTime > 0 && Number.isFinite(entry.videoEl.duration) && resumeTime < entry.videoEl.duration) {
                            try {
                                entry.videoEl.currentTime = resumeTime;
                            } catch (_) {}
                        }
                        if (autoPlay) {
                            entry.videoEl.play().catch(() => {});
                        }
                    }, { once: true, signal: localAbort.signal });
                }

                if (auth) {
                    auth.attachVideoSource({
                        video: entry.videoEl,
                        url: info.url,
                        hlsInstances: lbHlsInstances,
                        signal: localAbort.signal,
                        onUnauthorized: () => {
                            closeLightbox();
                            if (typeof info.onUnauthorized === "function") info.onUnauthorized();
                        }
                    });
                } else {
                    entry.videoEl.src = info.url;
                }
            }

            function syncLightboxUI(idx, useInitialResume) {
                activeIdx = Math.max(0, Math.min(total - 1, idx));
                counterEl.textContent = total > 1 ? `${activeIdx + 1} / ${total}` : "1 / 1";
                if (prevBtn) prevBtn.disabled = activeIdx <= 0;
                if (nextBtn) nextBtn.disabled = activeIdx >= total - 1;
                lbDots.forEach((d, i) => d.classList.toggle("is-active", i === activeIdx));

                const activeEntry = slideEntries[activeIdx];
                if (activeEntry) {
                    const m = activeEntry.meta;
                    titleEl.textContent = "";
                    if (m.title && m.href) {
                        const tLink = document.createElement("a");
                        tLink.className = "lg-lb-title-link";
                        tLink.href = m.href;
                        tLink.textContent = m.title;
                        tLink.addEventListener("click", () => closeLightbox(), { signal: lbSignal });
                        titleEl.appendChild(tLink);
                    } else if (m.title) {
                        titleEl.textContent = m.title;
                    }
                    titleEl.hidden = !m.title;
                    excerptEl.textContent = m.excerpt || "";
                    excerptEl.hidden = !m.excerpt;
                    dateBadgeEl.textContent = m.date || "";
                    dateBadgeEl.hidden = !m.date;
                    badgeEl.textContent = m.badge || "";
                    badgeEl.hidden = !m.badge;
                    if (m.href) {
                        openLinkEl.href = m.href;
                        openLinkEl.hidden = false;
                    } else {
                        openLinkEl.removeAttribute("href");
                        openLinkEl.hidden = true;
                    }
                    metaRow.hidden = !m.title && !m.excerpt && !m.date && !m.badge && !m.href;
                }

                slideEntries.forEach((entry, i) => {
                    const dist = Math.abs(i - activeIdx);
                    if (entry.imgEl && dist <= 1 && !entry.loadedUrl) {
                        const info = resolveSlideMedia(entry.meta);
                        if (info.url) {
                            entry.loadedUrl = info.url;
                            entry.imgEl.src = info.url;
                        }
                    }
                    if (entry.videoEl) {
                        if (i === activeIdx) {
                            const rTime = useInitialResume ? initialResumeTime : 0;
                            const playIt = useInitialResume ? initialWasPlaying : false;
                            attachLightboxVideo(entry, rTime, playIt);
                        } else {
                            if (!entry.videoEl.paused) entry.videoEl.pause();
                            if (dist > 1 && entry.loadedUrl) {
                                detachLightboxVideo(entry);
                            }
                        }
                    }
                });
            }

            function goToLightboxIndex(idx, instant) {
                const clamped = Math.max(0, Math.min(total - 1, idx));
                const targetLeft = clamped * track.clientWidth;
                syncLightboxUI(clamped, false);
                track.scrollTo({
                    left: targetLeft,
                    behavior: instant ? "auto" : "smooth"
                });
            }

            function closeLightbox(immediate) {
                if (lbSignal.aborted) return;
                lbAbort.abort();
                if (unsubQuality) {
                    unsubQuality();
                    unsubQuality = null;
                }
                if (unsubAudioDock) {
                    unsubAudioDock();
                    unsubAudioDock = null;
                }
                if (syncScrollRaf !== null) {
                    cancelAnimationFrame(syncScrollRaf);
                    syncScrollRaf = null;
                }
                if (dragRaf !== null) {
                    cancelAnimationFrame(dragRaf);
                    dragRaf = null;
                }
                pendingDragLeft = null;
                if (removeTimer !== null) {
                    clearTimeout(removeTimer);
                    removeTimer = null;
                }

                const curEntry = slideEntries[activeIdx];
                if (curEntry && curEntry.videoEl && curEntry.meta.inlineVideo) {
                    const iv = curEntry.meta.inlineVideo;
                    const t = Number.isFinite(curEntry.videoEl.currentTime) ? curEntry.videoEl.currentTime : 0;
                    const shouldPlay = !curEntry.videoEl.paused && !curEntry.videoEl.ended;
                    if (t > 0 && Number.isFinite(iv.duration) && t < iv.duration) {
                        try {
                            iv.currentTime = t;
                        } catch (_) {}
                    }
                    if (shouldPlay) {
                        iv.play().catch(() => {});
                    }
                }

                slideEntries.forEach(detachLightboxVideo);
                for (const h of Array.from(lbHlsInstances)) {
                    lbHlsInstances.delete(h);
                    try { h.destroy(); } catch (_) {}
                }

                if (galleryApi && typeof galleryApi.goToIndex === "function") {
                    galleryApi.goToIndex(activeIdx);
                }

                document.documentElement.classList.remove("lg-lb-open");
                overlay.classList.remove("is-open");
                if (immediate === true) {
                    overlay.remove();
                } else {
                    removeTimer = setTimeout(() => {
                        removeTimer = null;
                        overlay.remove();
                    }, 200);
                }

                if (lastFocus && typeof lastFocus.focus === "function" && document.contains(lastFocus)) {
                    lastFocus.focus({ preventScroll: true });
                }
                if (closeCurrent === closeLightbox) {
                    closeCurrent = null;
                }
            }

            closeCurrent = closeLightbox;

            track.addEventListener("scroll", () => {
                if (syncScrollRaf !== null) return;
                syncScrollRaf = requestAnimationFrame(() => {
                    syncScrollRaf = null;
                    if (!track.clientWidth) return;
                    const nextIdx = Math.round(track.scrollLeft / track.clientWidth);
                    if (nextIdx !== activeIdx) {
                        syncLightboxUI(nextIdx, false);
                    }
                });
            }, { passive: true, signal: lbSignal });

            let dragStartX = null;
            let dragStartScroll = 0;
            track.addEventListener("mousedown", (e) => {
                if (e.button !== 0 || total <= 1) return;
                if (e.target.closest("video, audio, button, .vctl-bar, .lg-lb-audio-bar, a:not(.lg-lb-media-link)")) return;
                dragStartX = e.clientX;
                dragStartScroll = track.scrollLeft;
                suppressBackdropClick = false;
                track.style.scrollSnapType = "none";
            }, { signal: lbSignal });

            window.addEventListener("mousemove", (e) => {
                if (dragStartX === null) return;
                pendingDragLeft = dragStartScroll - (e.clientX - dragStartX);
                if (dragRaf === null) {
                    dragRaf = requestAnimationFrame(() => {
                        dragRaf = null;
                        if (pendingDragLeft !== null) {
                            track.scrollLeft = pendingDragLeft;
                        }
                    });
                }
            }, { signal: lbSignal });

            window.addEventListener("mouseup", (e) => {
                if (dragStartX === null) return;
                if (dragRaf !== null) {
                    cancelAnimationFrame(dragRaf);
                    dragRaf = null;
                }
                pendingDragLeft = null;
                const dx = e.clientX - dragStartX;
                dragStartX = null;
                track.style.scrollSnapType = "";
                if (Math.abs(dx) > 6) {
                    suppressBackdropClick = true;
                }
                if (Math.abs(dx) > 48) {
                    goToLightboxIndex(activeIdx + (dx < 0 ? 1 : -1));
                } else {
                    goToLightboxIndex(activeIdx);
                }
            }, { signal: lbSignal });

            if (prevBtn) prevBtn.addEventListener("click", () => goToLightboxIndex(activeIdx - 1), { signal: lbSignal });
            if (nextBtn) nextBtn.addEventListener("click", () => goToLightboxIndex(activeIdx + 1), { signal: lbSignal });
            closeBtn.addEventListener("click", () => closeLightbox(false), { signal: lbSignal });

            stage.addEventListener("click", (e) => {
                if (suppressBackdropClick) {
                    suppressBackdropClick = false;
                    return;
                }
                if (e.target === stage || e.target === track || e.target.classList.contains("lg-lb-slide")) {
                    closeLightbox(false);
                }
            }, { signal: lbSignal });

            document.addEventListener("keydown", (e) => {
                if (e.key === "Escape") {
                    e.preventDefault();
                    closeLightbox(false);
                } else if (e.key === "ArrowRight" && total > 1) {
                    e.preventDefault();
                    goToLightboxIndex(activeIdx + 1);
                } else if (e.key === "ArrowLeft" && total > 1) {
                    e.preventDefault();
                    goToLightboxIndex(activeIdx - 1);
                }
            }, { signal: lbSignal });

            document.body.appendChild(overlay);
            document.documentElement.classList.add("lg-lb-open");

            const initialTrackWidth = track.clientWidth;
            syncLightboxUI(activeIdx, true);
            track.scrollLeft = activeIdx * initialTrackWidth;

            requestAnimationFrame(() => {
                if (!lbSignal.aborted) {
                    overlay.classList.add("is-open");
                    closeBtn.focus({ preventScroll: true });
                }
            });
        }

        if (resolvedFsBtn) {
            resolvedFsBtn.addEventListener("click", () => {
                const curIdx = Math.max(0, slides.findIndex((s) => s.classList.contains("is-active")));
                openAt(curIdx);
            }, signal ? { signal } : undefined);
        }

        if (bindSlideClicks) {
            slides.forEach((slideEl, idx) => {
                if (!slideEl.classList.contains("lg-slide--video") && slideEl.tagName !== "A") {
                    slideEl.addEventListener("click", () => {
                        openAt(idx);
                    }, signal ? { signal } : undefined);
                }
            });
        }

        const cleanupLb = () => {
            if (typeof closeCurrent === "function") {
                closeCurrent(true);
            }
        };
        cleanupLb.openAt = openAt;
        if (signal) {
            signal.addEventListener("abort", cleanupLb, { once: true });
        }
        return cleanupLb;
    }

    window.bsodMountGalleryLightbox = mountGalleryLightbox;
})();
