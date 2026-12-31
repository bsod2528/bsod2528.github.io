(function () {
    if (window.bsodHooks && typeof window.bsodHooks.musicPlayer === "function") {
        if (document.readyState !== "loading") {
            window.bsodHooks.musicPlayer(window.bsodCurrentSignal);
        }
        return;
    }

    let activeCleanup = null;

    function cleanupMusicPlayers() {
        if (typeof activeCleanup === "function") {
            try {
                activeCleanup();
            } catch (_) {}
            activeCleanup = null;
        }
    }

    function initMusicPlayers(signal) {
        cleanupMusicPlayers();

        const activeSignal = signal || window.bsodCurrentSignal;
        const localAbort = new AbortController();
        const combinedSignal = localAbort.signal;
        const evtOpt = { signal: combinedSignal };
        const unsubs = [];
        let turnstileCtrl = null;
        let gateEl = null;

        if (activeSignal) {
            if (activeSignal.aborted) return;
            activeSignal.addEventListener("abort", cleanupMusicPlayers, { once: true });
        }

        document.querySelectorAll(".spotify-player").forEach((card) => {
            if (card.dataset.spBound === "1") return;
            card.dataset.spBound = "1";
            const top = card.querySelector(".spotify-player-top");
            const btn = card.querySelector(".spotify-fold-btn");
            const clip = card.querySelector(".spotify-fold-clip");
            if (!btn) return;

            const toggle = (e) => {
                if (e && e.target && e.target.closest("a")) return;
                const open = card.classList.toggle("is-open");
                btn.setAttribute("aria-expanded", String(open));
                btn.textContent = open ? "[-]" : "[+]";
                if (clip) clip.setAttribute("aria-hidden", String(!open));
            };

            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                toggle();
            }, evtOpt);
            if (top) top.addEventListener("click", toggle, evtOpt);
        });

        const dock = window.bsodDockPlayer;
        const players = Array.from(document.querySelectorAll("[data-music-player]"));
        if (!players.length || !dock) {
            activeCleanup = () => {
                localAbort.abort();
            };
            return;
        }

        function formatTime(sec) {
            if (!Number.isFinite(sec) || sec < 0) return "--:--";
            const m = Math.floor(sec / 60);
            const s = Math.floor(sec % 60);
            return `${m}:${String(s).padStart(2, "0")}`;
        }

        const auth = window.bsodMediaAuth || null;
        const protectedEntries = [];
        let activeToken = auth && typeof auth.getCachedToken === "function" ? auth.getCachedToken() : "";
        let isLocked = true;
        let isRelocking = false;

        function nudgeGate() {
            if (!gateEl) return;
            gateEl.scrollIntoView({ behavior: "smooth", block: "center" });
            gateEl.classList.remove("is-nudged");
            void gateEl.offsetWidth;
            gateEl.classList.add("is-nudged");
        }

        players.forEach((player) => {
            if (player.dataset.mpBound === "1") return;
            player.dataset.mpBound = "1";

            const audio = player.querySelector("audio");
            const btn = player.querySelector(".music-player-btn");
            const titleEl = player.querySelector(".music-player-title");
            const subEl = player.querySelector(".music-player-sub");
            const timeEl = player.querySelector(".music-player-time");
            const seekEl = player.querySelector(".music-seek");
            const seekFill = player.querySelector(".music-seek-fill");
            const foldBtn = player.querySelector(".music-player-fold-btn");
            const foldClip = player.querySelector(".music-player-fold-clip");
            const muteBtn = player.querySelector(".music-vol-mute");
            const volStepBtns = Array.from(player.querySelectorAll("[data-vol-step]"));
            const volSlider = player.querySelector(".music-vol-slider");
            const volFill = player.querySelector(".music-vol-fill");
            const volPct = player.querySelector(".music-vol-pct");
            if (!audio || !btn) return;

            const protectedKey = (player.getAttribute("data-protected-src") || "").trim();
            const isProtected = Boolean(protectedKey);
            let activeSrc = isProtected ? "" : (audio.getAttribute("src") || audio.currentSrc || "");
            player.dataset.src = activeSrc;

            const pageUrl = player.dataset.pageUrl || window.location.pathname;
            const links = [
                { label: "page", url: pageUrl, external: false }
            ];
            if (player.dataset.spotify) links.push({ label: "spotify", url: player.dataset.spotify, external: true });
            if (player.dataset.youtube) links.push({ label: "yt music", url: player.dataset.youtube, external: true });
            if (player.dataset.apple) links.push({ label: "apple", url: player.dataset.apple, external: true });
            if (player.dataset.tidal) links.push({ label: "tidal", url: player.dataset.tidal, external: true });

            const trackMeta = {
                src: activeSrc,
                title: titleEl ? titleEl.textContent : "audio snippet",
                subtitle: subEl ? subEl.textContent : "",
                pageUrl,
                links
            };

            let ownDuration = 0;
            audio.addEventListener("loadedmetadata", () => {
                if (Number.isFinite(audio.duration) && audio.duration > 0) {
                    ownDuration = audio.duration;
                    syncFromDock(dock.getSnapshot());
                }
            }, evtOpt);

            if (foldBtn) {
                foldBtn.addEventListener("click", () => {
                    const isOpen = player.classList.toggle("is-open");
                    foldBtn.setAttribute("aria-expanded", String(isOpen));
                    foldBtn.textContent = isOpen ? "[-]" : "[+]";
                    foldBtn.setAttribute(
                        "aria-label",
                        isOpen ? "Hide volume rocker" : "Show volume rocker"
                    );
                    if (foldClip) foldClip.setAttribute("aria-hidden", String(!isOpen));
                }, evtOpt);
            }

            function syncFromDock(snap) {
                const isMine = Boolean(activeSrc) && snap.src === activeSrc;
                const playing = isMine && snap.playing;
                player.classList.toggle("is-playing", playing);
                btn.setAttribute("aria-pressed", String(playing));
                btn.setAttribute("aria-label", `${playing ? "Pause" : "Play"} ${trackMeta.title}`);

                const pct = isMine ? snap.pct : 0;
                const cur = isMine ? snap.currentTime : 0;
                const dur = isMine && snap.duration > 0 ? snap.duration : ownDuration;

                if (seekFill) seekFill.style.width = `${pct}%`;
                if (seekEl) seekEl.setAttribute("aria-valuenow", String(Math.round(pct)));
                if (timeEl) {
                    if (isProtected && isLocked) {
                        timeEl.textContent = "locked";
                    } else if (isMine && snap.error) {
                        timeEl.textContent = "unavailable";
                    } else {
                        timeEl.textContent = `${formatTime(cur)} / ${formatTime(dur > 0 ? dur : NaN)}`;
                    }
                }

                if (volFill) volFill.style.width = `${snap.volInt}%`;
                if (volSlider) volSlider.setAttribute("aria-valuenow", String(snap.volInt));
                if (volPct) volPct.textContent = `${snap.volInt}%`;
                if (muteBtn) {
                    muteBtn.textContent = snap.volInt === 0 ? "muted" : "vol";
                    muteBtn.classList.toggle("is-muted", snap.volInt === 0);
                    muteBtn.setAttribute("aria-pressed", String(snap.volInt === 0));
                }
            }

            unsubs.push(dock.subscribe(syncFromDock));

            btn.addEventListener("click", () => {
                if (isProtected && (isLocked || !activeSrc)) {
                    nudgeGate();
                    return;
                }
                dock.togglePlay(trackMeta);
            }, evtOpt);

            if (seekEl) {
                let dragging = false;
                const scrubAt = (clientX) => {
                    if (isProtected && (isLocked || !activeSrc)) return;
                    const rect = seekEl.getBoundingClientRect();
                    if (!rect.width) return;
                    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
                    if (dock.getSnapshot().src !== activeSrc) {
                        dock.loadTrack(trackMeta);
                    }
                    dock.seekRatio(ratio);
                };
                seekEl.addEventListener("pointerdown", (e) => {
                    if (isProtected && (isLocked || !activeSrc)) {
                        nudgeGate();
                        return;
                    }
                    dragging = true;
                    scrubAt(e.clientX);
                }, evtOpt);
                window.addEventListener("pointermove", (e) => {
                    if (dragging) scrubAt(e.clientX);
                }, evtOpt);
                window.addEventListener("pointerup", () => {
                    dragging = false;
                }, evtOpt);
                seekEl.addEventListener("keydown", (e) => {
                    if (isProtected && (isLocked || !activeSrc)) return;
                    const snap = dock.getSnapshot();
                    if (snap.src !== activeSrc || snap.duration <= 0) return;
                    if (e.key === "ArrowRight") {
                        dock.seekRatio((snap.currentTime + 2) / snap.duration);
                    } else if (e.key === "ArrowLeft") {
                        dock.seekRatio((snap.currentTime - 2) / snap.duration);
                    }
                }, evtOpt);
            }

            if (muteBtn) {
                muteBtn.addEventListener("click", () => dock.toggleMute(), evtOpt);
            }

            volStepBtns.forEach((b) => {
                b.addEventListener("click", () => {
                    const cur = dock.getSnapshot().volume;
                    dock.setVolume(cur + (Number(b.dataset.volStep) || 0));
                }, evtOpt);
            });

            if (volSlider) {
                let volDragging = false;
                const scrubVol = (clientX) => {
                    const rect = volSlider.getBoundingClientRect();
                    if (!rect.width) return;
                    dock.setVolume((clientX - rect.left) / rect.width);
                };
                volSlider.addEventListener("pointerdown", (e) => {
                    volDragging = true;
                    scrubVol(e.clientX);
                }, evtOpt);
                window.addEventListener("pointermove", (e) => {
                    if (volDragging) scrubVol(e.clientX);
                }, evtOpt);
                window.addEventListener("pointerup", () => {
                    volDragging = false;
                }, evtOpt);
                volSlider.addEventListener("keydown", (e) => {
                    const cur = dock.getSnapshot().volume;
                    if (e.key === "ArrowRight" || e.key === "ArrowUp") {
                        e.preventDefault();
                        dock.setVolume(cur + 0.05);
                    } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
                        e.preventDefault();
                        dock.setVolume(cur - 0.05);
                    }
                }, evtOpt);
            }

            if (isProtected) {
                protectedEntries.push({
                    player,
                    audio,
                    protectedKey,
                    mediaBase: player.getAttribute("data-media-base") || (auth ? auth.DEFAULT_MEDIA_BASE : "https://api.bsod2528.site/media"),
                    setSource(nextUrl) {
                        activeSrc = nextUrl || "";
                        trackMeta.src = activeSrc;
                        player.dataset.src = activeSrc;
                        if (!activeSrc) {
                            ownDuration = 0;
                            if (!audio.paused) audio.pause();
                            audio.removeAttribute("src");
                            try { audio.load(); } catch (_) {}
                        } else if (audio.getAttribute("src") !== activeSrc) {
                            audio.referrerPolicy = "no-referrer";
                            audio.preload = "metadata";
                            audio.src = activeSrc;
                        }
                        syncFromDock(dock.getSnapshot());
                    }
                });

                audio.addEventListener("error", () => {
                    if (isLocked || !activeSrc || !auth || typeof auth.probeAuthFailure !== "function") return;
                    auth.probeAuthFailure(activeSrc, handleUnauthorized, combinedSignal);
                }, evtOpt);
            }
        });

        function setGateStatus(text, isErr, allowRetry) {
            if (!gateEl) return;
            const statusEl = gateEl.querySelector(".lg-gate-status");
            if (!statusEl) return;
            statusEl.textContent = "";
            if (text) {
                const span = document.createElement("span");
                span.textContent = text;
                statusEl.appendChild(span);
            }
            if (allowRetry && turnstileCtrl) {
                const retryBtn = document.createElement("button");
                retryBtn.type = "button";
                retryBtn.className = "lg-gate-retry";
                retryBtn.textContent = "[retry]";
                retryBtn.addEventListener("click", () => {
                    setGateStatus("retrying verification...", false, false);
                    if (turnstileCtrl) turnstileCtrl.reset("retrying verification...");
                }, { once: true });
                statusEl.appendChild(retryBtn);
            }
            statusEl.classList.toggle("is-error", Boolean(isErr && text));
        }

        function removeGate() {
            if (turnstileCtrl) {
                turnstileCtrl.remove();
                turnstileCtrl = null;
            }
            if (gateEl) {
                gateEl.remove();
                gateEl = null;
            }
        }

        function ensureGate(reason) {
            if (!protectedEntries.length || !auth || typeof auth.createTurnstileInstance !== "function") return;
            const firstPlayer = protectedEntries[0].player;
            if (!gateEl && firstPlayer.parentNode) {
                gateEl = document.createElement("div");
                gateEl.className = "music-snippets-gate";
                gateEl.setAttribute("role", "region");
                gateEl.setAttribute("aria-label", "Audio snippet verification gate");
                gateEl.innerHTML =
                    '<div class="lg-gate-prompt">&gt;_ human verification required to stream protected audio snippets</div>' +
                    '<div class="lg-gate-widget"></div>' +
                    '<div class="lg-gate-status" aria-live="polite">loading verification...</div>';
                firstPlayer.parentNode.insertBefore(gateEl, firstPlayer);
            }

            const widgetEl = gateEl ? gateEl.querySelector(".lg-gate-widget") : null;
            const siteKey = (firstPlayer.getAttribute("data-turnstile-key") || "").trim();
            const unlockUrl = firstPlayer.getAttribute("data-unlock-url") || auth.DEFAULT_UNLOCK_URL;
            if (!widgetEl) return;

            if (!turnstileCtrl) {
                turnstileCtrl = auth.createTurnstileInstance({
                    container: widgetEl,
                    siteKey,
                    signal: combinedSignal,
                    onStatus: (msg, isErr, allowRetry) => {
                        setGateStatus(msg, isErr, allowRetry);
                    },
                    onError: (msg, allowRetry) => {
                        setGateStatus(msg, true, allowRetry);
                    },
                    onExpired: () => {
                        setGateStatus("verification expired", true, true);
                    },
                    onVerified: async (turnstileToken) => {
                        if (combinedSignal.aborted) return;
                        setGateStatus("verifying...", false, false);
                        try {
                            const data = await auth.exchangeTurnstileToken({
                                unlockUrl,
                                turnstileToken
                            });
                            if (combinedSignal.aborted) return;
                            unlockProtectedPlayers(data.token);
                        } catch (err) {
                            if (err && err.name === "AbortError") return;
                            setGateStatus((err && err.message) || "verification failed", true, true);
                        }
                    }
                });
            }

            if (reason) setGateStatus(reason, true, false);
            turnstileCtrl.mount(Boolean(reason));
        }

        function handleUnauthorized() {
            if (isRelocking || combinedSignal.aborted || !auth) return;
            isRelocking = true;
            isLocked = true;
            activeToken = "";
            auth.clearCachedToken();
            protectedEntries.forEach((entry) => {
                entry.player.classList.add("is-locked");
                entry.setSource("");
            });
            ensureGate("session expired — please verify again");
        }

        function unlockProtectedPlayers(token) {
            if (!token || !auth || combinedSignal.aborted) return;
            isLocked = false;
            isRelocking = false;
            activeToken = token;
            removeGate();
            protectedEntries.forEach((entry) => {
                entry.player.classList.remove("is-locked");
                const url = auth.buildAuthedUrl(entry.mediaBase, entry.protectedKey, activeToken);
                entry.setSource(url);
            });
        }

        if (protectedEntries.length > 0 && auth) {
            window.addEventListener("bsod:media-unlocked", (e) => {
                if (!isLocked || combinedSignal.aborted) return;
                const sharedToken = (e && e.detail && e.detail.token) || auth.getCachedToken();
                if (sharedToken) unlockProtectedPlayers(sharedToken);
            }, evtOpt);

            if (activeToken) {
                unlockProtectedPlayers(activeToken);
            } else {
                ensureGate("");
            }
        } else {
            isLocked = false;
        }

        activeCleanup = () => {
            unsubs.forEach((unsub) => {
                try { unsub(); } catch (_) {}
            });
            removeGate();
            localAbort.abort();
        };
    }

    window.bsodHooks = window.bsodHooks || {};
    window.bsodHooks.musicPlayer = initMusicPlayers;
    window.bsodHooks.musicPlayerCleanup = cleanupMusicPlayers;

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => {
            initMusicPlayers(window.bsodCurrentSignal);
        }, { once: true });
    } else {
        initMusicPlayers(window.bsodCurrentSignal);
    }
})();
