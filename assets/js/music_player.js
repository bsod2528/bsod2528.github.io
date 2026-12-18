(function () {
    let activeUnsubs = [];

    function initMusicPlayers() {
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
            });
            if (top) top.addEventListener("click", toggle);
        });

        activeUnsubs.forEach((unsub) => {
            try { unsub(); } catch (_) {}
        });
        activeUnsubs = [];

        const dock = window.bsodDockPlayer;
        const players = Array.from(document.querySelectorAll("[data-music-player]"));
        if (!players.length || !dock) return;

        function formatTime(sec) {
            if (!Number.isFinite(sec) || sec < 0) return "--:--";
            const m = Math.floor(sec / 60);
            const s = Math.floor(sec % 60);
            return `${m}:${String(s).padStart(2, "0")}`;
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

            const src = audio.getAttribute("src") || audio.currentSrc || "";
            player.dataset.src = src;
            const pageUrl = player.dataset.pageUrl || window.location.pathname;
            const links = [
                { label: "page", url: pageUrl, external: false }
            ];
            if (player.dataset.spotify) links.push({ label: "spotify", url: player.dataset.spotify, external: true });
            if (player.dataset.youtube) links.push({ label: "yt music", url: player.dataset.youtube, external: true });
            if (player.dataset.apple) links.push({ label: "apple", url: player.dataset.apple, external: true });
            if (player.dataset.tidal) links.push({ label: "tidal", url: player.dataset.tidal, external: true });

            const trackMeta = {
                src,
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
            });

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
                });
            }

            function syncFromDock(snap) {
                const isMine = snap.src === src;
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
                    timeEl.textContent = isMine && snap.error
                        ? "unavailable"
                        : `${formatTime(cur)} / ${formatTime(dur > 0 ? dur : NaN)}`;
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

            activeUnsubs.push(dock.subscribe(syncFromDock));

            btn.addEventListener("click", () => {
                dock.togglePlay(trackMeta);
            });

            if (seekEl) {
                let dragging = false;
                const scrubAt = (clientX) => {
                    const rect = seekEl.getBoundingClientRect();
                    if (!rect.width) return;
                    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
                    if (dock.getSnapshot().src !== src) {
                        dock.loadTrack(trackMeta);
                    }
                    dock.seekRatio(ratio);
                };
                seekEl.addEventListener("pointerdown", (e) => {
                    dragging = true;
                    scrubAt(e.clientX);
                });
                window.addEventListener("pointermove", (e) => {
                    if (dragging) scrubAt(e.clientX);
                });
                window.addEventListener("pointerup", () => {
                    dragging = false;
                });
                seekEl.addEventListener("keydown", (e) => {
                    const snap = dock.getSnapshot();
                    if (snap.src !== src || snap.duration <= 0) return;
                    if (e.key === "ArrowRight") {
                        dock.seekRatio((snap.currentTime + 2) / snap.duration);
                    } else if (e.key === "ArrowLeft") {
                        dock.seekRatio((snap.currentTime - 2) / snap.duration);
                    }
                });
            }

            if (muteBtn) {
                muteBtn.addEventListener("click", () => dock.toggleMute());
            }

            volStepBtns.forEach((b) => {
                b.addEventListener("click", () => {
                    const cur = dock.getSnapshot().volume;
                    dock.setVolume(cur + (Number(b.dataset.volStep) || 0));
                });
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
                });
                window.addEventListener("pointermove", (e) => {
                    if (volDragging) scrubVol(e.clientX);
                });
                window.addEventListener("pointerup", () => {
                    volDragging = false;
                });
                volSlider.addEventListener("keydown", (e) => {
                    const cur = dock.getSnapshot().volume;
                    if (e.key === "ArrowRight" || e.key === "ArrowUp") {
                        e.preventDefault();
                        dock.setVolume(cur + 0.05);
                    } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
                        e.preventDefault();
                        dock.setVolume(cur - 0.05);
                    }
                });
            }
        });
    }

    window.bsodHooks = window.bsodHooks || {};
    window.bsodHooks.musicPlayer = initMusicPlayers;
    initMusicPlayers();
})();
