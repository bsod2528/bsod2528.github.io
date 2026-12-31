(function () {
    const VOLUME_STORAGE_KEY = "bsod-media-volume";
    const MUTED_STORAGE_KEY = "bsod-media-muted";

    function formatVideoTime(sec) {
        if (!Number.isFinite(sec) || sec < 0) return "--:--";
        const total = Math.floor(sec);
        const mins = Math.floor(total / 60);
        const secs = total % 60;
        return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
    }

    function readSavedVolume() {
        try {
            const v = Number(sessionStorage.getItem(VOLUME_STORAGE_KEY));
            if (Number.isFinite(v) && v >= 0 && v <= 1) return v;
        } catch (_) {}
        return 1;
    }

    function readSavedMuted() {
        try {
            return sessionStorage.getItem(MUTED_STORAGE_KEY) === "1";
        } catch (_) {}
        return false;
    }

    function mountVideoControls(video, hostEl, opts = {}) {
        if (!video || !hostEl || video.dataset.bsodCustomControls === "1") {
            return () => {};
        }

        const { signal, onFullscreen, showFullscreen = true } = opts;
        const localAbort = new AbortController();
        const ctrlSignal = localAbort.signal;
        if (signal) {
            if (signal.aborted) return () => {};
            signal.addEventListener("abort", () => localAbort.abort(), { once: true });
        }

        video.dataset.bsodCustomControls = "1";
        video.controls = false;
        video.removeAttribute("controls");

        if (!video.hasAttribute("muted")) {
            video.volume = readSavedVolume();
            video.muted = readSavedMuted();
        }

        const bar = document.createElement("div");
        bar.className = "vctl-bar";
        bar.setAttribute("role", "group");
        bar.setAttribute("aria-label", "Video player controls");

        const playBtn = document.createElement("button");
        playBtn.type = "button";
        playBtn.className = "vctl-play-btn music-player-btn";
        playBtn.setAttribute("aria-label", "Play video");
        playBtn.setAttribute("aria-pressed", "false");
        const playIcon = document.createElement("span");
        playIcon.className = "music-player-icon";
        playIcon.setAttribute("aria-hidden", "true");
        playBtn.appendChild(playIcon);

        const stopBtn = document.createElement("button");
        stopBtn.type = "button";
        stopBtn.className = "vctl-stop-btn music-player-btn";
        stopBtn.setAttribute("aria-label", "Stop video");
        stopBtn.title = "Stop and rewind";
        const stopIcon = document.createElement("span");
        stopIcon.className = "vctl-stop-icon";
        stopIcon.setAttribute("aria-hidden", "true");
        stopBtn.appendChild(stopIcon);

        const seek = document.createElement("div");
        seek.className = "vctl-seek music-seek";
        seek.setAttribute("role", "slider");
        seek.tabIndex = 0;
        seek.setAttribute("aria-label", "Seek video");
        seek.setAttribute("aria-valuemin", "0");
        seek.setAttribute("aria-valuemax", "100");
        seek.setAttribute("aria-valuenow", "0");
        const bufferedEl = document.createElement("div");
        bufferedEl.className = "vctl-buffered";
        const seekFill = document.createElement("div");
        seekFill.className = "vctl-seek-fill music-seek-fill";
        seek.appendChild(bufferedEl);
        seek.appendChild(seekFill);

        const timeEl = document.createElement("span");
        timeEl.className = "vctl-time music-player-time";
        timeEl.textContent = "0:00 / --:--";

        const volGroup = document.createElement("div");
        volGroup.className = "vctl-vol-group";

        const muteBtn = document.createElement("button");
        muteBtn.type = "button";
        muteBtn.className = "vctl-mute-btn music-ctrl-btn music-vol-mute";
        muteBtn.textContent = "vol";
        muteBtn.title = "Mute / Unmute";
        muteBtn.setAttribute("aria-pressed", "false");

        const volSlider = document.createElement("div");
        volSlider.className = "vctl-vol-slider music-vol-slider";
        volSlider.setAttribute("role", "slider");
        volSlider.tabIndex = 0;
        volSlider.setAttribute("aria-label", "Volume level");
        volSlider.setAttribute("aria-valuemin", "0");
        volSlider.setAttribute("aria-valuemax", "100");
        volSlider.setAttribute("aria-valuenow", "100");
        const volFill = document.createElement("div");
        volFill.className = "vctl-vol-fill music-vol-fill";
        volSlider.appendChild(volFill);

        volGroup.appendChild(muteBtn);
        volGroup.appendChild(volSlider);

        bar.appendChild(playBtn);
        bar.appendChild(stopBtn);
        bar.appendChild(seek);
        bar.appendChild(timeEl);
        bar.appendChild(volGroup);

        if (showFullscreen && typeof onFullscreen === "function") {
            const fsBtn = document.createElement("button");
            fsBtn.type = "button";
            fsBtn.className = "vctl-fs-btn music-ctrl-btn";
            fsBtn.textContent = "⤢";
            fsBtn.setAttribute("aria-label", "Open fullscreen");
            fsBtn.title = "Fullscreen";
            fsBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                onFullscreen();
            }, { signal: ctrlSignal });
            bar.appendChild(fsBtn);
        }

        hostEl.classList.add("has-vctl");
        hostEl.appendChild(bar);

        let idleTimer = null;
        function bumpIdle() {
            hostEl.classList.remove("is-vctl-idle");
            if (idleTimer !== null) {
                clearTimeout(idleTimer);
                idleTimer = null;
            }
            if (!video.paused && !video.ended) {
                idleTimer = setTimeout(() => {
                    idleTimer = null;
                    if (!video.paused && !video.ended && !bar.matches(":hover, :focus-within")) {
                        hostEl.classList.add("is-vctl-idle");
                    }
                }, 2200);
            }
        }

        function syncPlayState() {
            const playing = !video.paused && !video.ended;
            hostEl.classList.toggle("is-playing", playing);
            bar.classList.toggle("is-playing", playing);
            playBtn.setAttribute("aria-pressed", playing ? "true" : "false");
            playBtn.setAttribute("aria-label", playing ? "Pause video" : "Play video");
            bumpIdle();
        }

        function syncProgress() {
            const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
            const cur = Number.isFinite(video.currentTime) ? video.currentTime : 0;
            const pct = dur > 0 ? Math.max(0, Math.min(100, (cur / dur) * 100)) : 0;
            seekFill.style.width = `${pct.toFixed(2)}%`;
            seek.setAttribute("aria-valuenow", String(Math.round(pct)));
            timeEl.textContent = `${formatVideoTime(cur)} / ${dur > 0 ? formatVideoTime(dur) : "--:--"}`;

            if (dur > 0 && video.buffered && video.buffered.length > 0) {
                const bufEnd = video.buffered.end(video.buffered.length - 1);
                const bufPct = Math.max(0, Math.min(100, (bufEnd / dur) * 100));
                bufferedEl.style.width = `${bufPct.toFixed(2)}%`;
            } else {
                bufferedEl.style.width = "0%";
            }
        }

        function syncVolume() {
            const muted = video.muted || video.volume === 0;
            const pct = muted ? 0 : Math.round(video.volume * 100);
            volFill.style.width = `${pct}%`;
            volSlider.setAttribute("aria-valuenow", String(pct));
            muteBtn.classList.toggle("is-muted", muted);
            muteBtn.setAttribute("aria-pressed", muted ? "true" : "false");
            muteBtn.textContent = muted ? "mute" : "vol";
        }

        function togglePlay() {
            if (video.paused || video.ended) {
                video.play().catch(() => {});
            } else {
                video.pause();
            }
        }

        function stopVideo() {
            video.pause();
            try {
                video.currentTime = 0;
            } catch (_) {}
            syncPlayState();
            syncProgress();
        }

        function scrubToClientX(clientX) {
            const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
            if (!dur) return;
            const rect = seek.getBoundingClientRect();
            if (!rect.width) return;
            const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
            video.currentTime = ratio * dur;
            syncProgress();
        }

        function setVolumeToClientX(clientX) {
            const rect = volSlider.getBoundingClientRect();
            if (!rect.width) return;
            const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
            video.muted = ratio === 0;
            video.volume = ratio;
            try {
                sessionStorage.setItem(VOLUME_STORAGE_KEY, String(ratio));
                sessionStorage.setItem(MUTED_STORAGE_KEY, ratio === 0 ? "1" : "0");
            } catch (_) {}
            syncVolume();
        }

        ["mousedown", "touchstart", "pointerdown", "click"].forEach((ev) => {
            bar.addEventListener(ev, (e) => e.stopPropagation(), { signal: ctrlSignal });
        });

        playBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            togglePlay();
        }, { signal: ctrlSignal });

        stopBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            stopVideo();
        }, { signal: ctrlSignal });

        video.addEventListener("click", (e) => {
            e.stopPropagation();
            togglePlay();
        }, { signal: ctrlSignal });

        muteBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            video.muted = !video.muted;
            if (!video.muted && video.volume === 0) video.volume = 0.7;
            try {
                sessionStorage.setItem(MUTED_STORAGE_KEY, video.muted ? "1" : "0");
                sessionStorage.setItem(VOLUME_STORAGE_KEY, String(video.volume));
            } catch (_) {}
            syncVolume();
        }, { signal: ctrlSignal });

        let seeking = false;
        seek.addEventListener("pointerdown", (e) => {
            if (e.button !== 0 && e.pointerType === "mouse") return;
            e.preventDefault();
            e.stopPropagation();
            seeking = true;
            if (seek.setPointerCapture) {
                try { seek.setPointerCapture(e.pointerId); } catch (_) {}
            }
            scrubToClientX(e.clientX);
        }, { signal: ctrlSignal });
        seek.addEventListener("pointermove", (e) => {
            if (seeking) scrubToClientX(e.clientX);
        }, { signal: ctrlSignal });
        const endSeek = () => { seeking = false; };
        seek.addEventListener("pointerup", endSeek, { signal: ctrlSignal });
        seek.addEventListener("pointercancel", endSeek, { signal: ctrlSignal });
        seek.addEventListener("keydown", (e) => {
            const dur = Number.isFinite(video.duration) ? video.duration : 0;
            if (!dur) return;
            if (e.key === "ArrowRight") {
                e.preventDefault();
                video.currentTime = Math.min(dur, video.currentTime + 5);
            } else if (e.key === "ArrowLeft") {
                e.preventDefault();
                video.currentTime = Math.max(0, video.currentTime - 5);
            }
        }, { signal: ctrlSignal });

        let adjustingVol = false;
        volSlider.addEventListener("pointerdown", (e) => {
            if (e.button !== 0 && e.pointerType === "mouse") return;
            e.preventDefault();
            e.stopPropagation();
            adjustingVol = true;
            if (volSlider.setPointerCapture) {
                try { volSlider.setPointerCapture(e.pointerId); } catch (_) {}
            }
            setVolumeToClientX(e.clientX);
        }, { signal: ctrlSignal });
        volSlider.addEventListener("pointermove", (e) => {
            if (adjustingVol) setVolumeToClientX(e.clientX);
        }, { signal: ctrlSignal });
        const endVol = () => { adjustingVol = false; };
        volSlider.addEventListener("pointerup", endVol, { signal: ctrlSignal });
        volSlider.addEventListener("pointercancel", endVol, { signal: ctrlSignal });
        volSlider.addEventListener("keydown", (e) => {
            if (e.key === "ArrowUp" || e.key === "ArrowRight") {
                e.preventDefault();
                video.muted = false;
                video.volume = Math.min(1, video.volume + 0.1);
                syncVolume();
            } else if (e.key === "ArrowDown" || e.key === "ArrowLeft") {
                e.preventDefault();
                video.volume = Math.max(0, video.volume - 0.1);
                if (video.volume === 0) video.muted = true;
                syncVolume();
            }
        }, { signal: ctrlSignal });

        hostEl.addEventListener("pointermove", bumpIdle, { passive: true, signal: ctrlSignal });
        hostEl.addEventListener("pointerleave", bumpIdle, { passive: true, signal: ctrlSignal });

        ["play", "pause", "ended"].forEach((ev) => {
            video.addEventListener(ev, syncPlayState, { signal: ctrlSignal });
        });
        ["timeupdate", "durationchange", "loadedmetadata", "progress"].forEach((ev) => {
            video.addEventListener(ev, syncProgress, { signal: ctrlSignal });
        });
        video.addEventListener("volumechange", syncVolume, { signal: ctrlSignal });

        syncPlayState();
        syncProgress();
        syncVolume();

        const destroyControls = () => {
            if (idleTimer !== null) {
                clearTimeout(idleTimer);
                idleTimer = null;
            }
            localAbort.abort();
            hostEl.classList.remove("has-vctl", "is-playing", "is-vctl-idle");
            delete video.dataset.bsodCustomControls;
            if (bar.parentNode) bar.remove();
        };

        localAbort.signal.addEventListener("abort", () => {
            if (idleTimer !== null) {
                clearTimeout(idleTimer);
                idleTimer = null;
            }
            if (bar.parentNode) bar.remove();
        }, { once: true });

        return destroyControls;
    }

    window.bsodMountVideoControls = mountVideoControls;
})();
