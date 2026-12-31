(function () {
    const dock = document.getElementById("dock-player");
    const audio = document.getElementById("dock-audio");
    if (!dock || !audio) return;

    const dragHandle = document.getElementById("dock-player-drag");
    const srcBtn = document.getElementById("dock-src-btn");
    const srcClip = document.getElementById("dock-src-clip");
    const srcList = document.getElementById("dock-src-list");
    const closeBtn = document.getElementById("dock-close-btn");
    const playBtn = document.getElementById("dock-play-btn");
    const titleEl = document.getElementById("dock-title");
    const subEl = document.getElementById("dock-sub");
    const timeEl = document.getElementById("dock-time");
    const seekEl = document.getElementById("dock-seek");
    const seekFill = document.getElementById("dock-seek-fill");
    const muteBtn = document.getElementById("dock-mute-btn");
    const volSteps = Array.from(document.querySelectorAll("[data-dock-vol-step]"));
    const volSlider = document.getElementById("dock-vol-slider");
    const volFill = document.getElementById("dock-vol-fill");
    const volPct = document.getElementById("dock-vol-pct");

    const state = {
        src: "",
        title: "audio snippet",
        subtitle: "",
        pageUrl: "/pages/ventures/you.html",
        links: [],
        lastNonZeroVol: 1,
        blobMap: new Map(),
        blobPending: new Map(),
        errorSrc: "",
        listeners: new Set(),
        manuallyClosed: false,
        hideTimer: null
    };

    function renderSourceLinks() {
        if (!srcList) return;
        srcList.textContent = "";
        const items = state.links.length
            ? state.links
            : [{ label: "page", url: state.pageUrl || "/pages/ventures/you.html", external: false }];

        items.forEach((item, idx) => {
            if (idx > 0) {
                srcList.appendChild(document.createTextNode(" · "));
            }
            const a = document.createElement("a");
            a.href = item.url;
            a.textContent = item.label;
            if (item.external) {
                a.target = "_blank";
                a.rel = "noopener";
            }
            srcList.appendChild(a);
        });
    }

    function formatTime(sec) {
        if (!Number.isFinite(sec) || sec < 0) return "--:--";
        const m = Math.floor(sec / 60);
        const s = Math.floor(sec % 60);
        return `${m}:${String(s).padStart(2, "0")}`;
    }

    function notify() {
        const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
        const cur = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
        const playing = Boolean(state.src) && !audio.paused && !audio.ended;
        const vol = audio.muted ? 0 : Math.max(0, Math.min(1, audio.volume));
        const pct = dur > 0 ? Math.min(100, (cur / dur) * 100) : 0;

        dock.classList.toggle("is-playing", playing);
        if (playBtn) {
            playBtn.setAttribute("aria-pressed", String(playing));
            playBtn.setAttribute("aria-label", `${playing ? "Pause" : "Play"} ${state.title}`);
        }
        if (titleEl) titleEl.textContent = state.title || "audio snippet";
        if (subEl) {
            subEl.textContent = state.subtitle || "";
            subEl.hidden = !state.subtitle;
        }
        if (timeEl) {
            timeEl.textContent = state.errorSrc === state.src && state.src
                ? "unavailable"
                : `${formatTime(cur)} / ${formatTime(dur > 0 ? dur : NaN)}`;
        }
        if (seekFill) seekFill.style.width = `${pct}%`;
        if (seekEl) seekEl.setAttribute("aria-valuenow", String(Math.round(pct)));

        const volInt = Math.round(vol * 100);
        if (volFill) volFill.style.width = `${volInt}%`;
        if (volSlider) volSlider.setAttribute("aria-valuenow", String(volInt));
        if (volPct) volPct.textContent = `${volInt}%`;
        if (muteBtn) {
            muteBtn.textContent = volInt === 0 ? "muted" : "vol";
            muteBtn.classList.toggle("is-muted", volInt === 0);
            muteBtn.setAttribute("aria-pressed", String(volInt === 0));
        }

        const snapshot = {
            src: state.src,
            playing,
            currentTime: cur,
            duration: dur,
            pct,
            volume: vol,
            volInt,
            error: state.errorSrc === state.src && Boolean(state.src)
        };
        state.listeners.forEach((cb) => {
            try {
                cb(snapshot);
            } catch (_) {}
        });
    }

    function loadViaBlob(src) {
        if (state.blobMap.has(src)) {
            return Promise.resolve(state.blobMap.get(src));
        }
        if (!state.blobPending.has(src)) {
            const p = fetch(src, { credentials: "include" })
                .then((res) => {
                    if (!res.ok) throw new Error(`HTTP ${res.status}`);
                    const mime = (res.headers.get("Content-Type") || "").split(";")[0].trim()
                        || (/\.wav(?:$|\?)/i.test(src) ? "audio/wav" : "audio/mpeg");
                    return res.arrayBuffer().then((buf) => ({ buf, mime }));
                })
                .then(({ buf, mime }) => {
                    const objUrl = URL.createObjectURL(new Blob([buf], { type: mime }));
                    state.blobMap.set(src, objUrl);
                    return objUrl;
                })
                .finally(() => {
                    state.blobPending.delete(src);
                });
            state.blobPending.set(src, p);
        }
        return state.blobPending.get(src);
    }

    function playCurrentSrc() {
        const activeSrc = state.src;
        if (!activeSrc) return;
        const attempt = audio.play();
        Promise.resolve(attempt).catch(() => {
            if (state.src !== activeSrc) return;
            loadViaBlob(activeSrc)
                .then((objUrl) => {
                    if (state.src !== activeSrc) return;
                    if (audio.src !== objUrl) {
                        audio.src = objUrl;
                        audio.load();
                    }
                    return audio.play();
                })
                .catch(() => {
                    if (state.src === activeSrc) {
                        state.errorSrc = activeSrc;
                        notify();
                    }
                });
        });
    }

    function loadTrack(meta) {
        if (!meta || !meta.src) return;
        state.src = meta.src;
        state.title = meta.title || "audio snippet";
        state.subtitle = meta.subtitle || "";
        state.pageUrl = meta.pageUrl || window.location.pathname;
        state.links = Array.isArray(meta.links) ? meta.links : [];
        state.errorSrc = "";
        state.manuallyClosed = false;

        renderSourceLinks();
        const mapped = state.blobMap.get(meta.src) || meta.src;
        audio.src = mapped;
        audio.load();
        playCurrentSrc();
        notify();
    }

    function togglePlay(meta) {
        if (meta && meta.src && meta.src !== state.src) {
            loadTrack(meta);
            return;
        }
        if (!state.src) return;
        state.manuallyClosed = false;
        if (audio.paused) {
            playCurrentSrc();
        } else {
            audio.pause();
        }
        notify();
    }

    function seekRatio(ratio) {
        if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
        const r = Math.max(0, Math.min(1, ratio));
        audio.currentTime = r * audio.duration;
        notify();
    }

    function setVolume(next) {
        const clamped = Math.max(0, Math.min(1, Math.round(next * 100) / 100));
        if (clamped > 0) state.lastNonZeroVol = clamped;
        audio.volume = clamped;
        audio.muted = clamped === 0;
        notify();
    }

    function toggleMute() {
        if (audio.muted || audio.volume === 0) {
            setVolume(state.lastNonZeroVol > 0 ? state.lastNonZeroVol : 1);
        } else {
            state.lastNonZeroVol = audio.volume || 1;
            audio.muted = true;
            notify();
        }
    }

    function hasInlinePlayerForCurrentTrack() {
        if (!state.src) return false;
        return Array.from(document.querySelectorAll("[data-music-player]")).some(
            (el) => el.dataset.src === state.src || (el.querySelector("audio") && el.querySelector("audio").getAttribute("src") === state.src)
        );
    }

    function animateShowDock() {
        if (state.hideTimer !== null) {
            clearTimeout(state.hideTimer);
            state.hideTimer = null;
        }
        if (dock.hidden) {
            dock.hidden = false;
            dock.classList.remove("is-visible");
            void dock.offsetWidth;
            requestAnimationFrame(() => {
                if (!dock.hidden) dock.classList.add("is-visible");
            });
        } else {
            dock.classList.add("is-visible");
        }
    }

    function animateHideDock() {
        if (dock.hidden) return;
        dock.classList.remove("is-visible");
        if (state.hideTimer !== null) clearTimeout(state.hideTimer);
        state.hideTimer = setTimeout(() => {
            dock.hidden = true;
            state.hideTimer = null;
        }, 280);
    }

    function syncVisibility() {
        if (!state.src || state.manuallyClosed) {
            animateHideDock();
            return;
        }
        const onSourcePage = hasInlinePlayerForCurrentTrack();
        const shouldShow = !onSourcePage && (!audio.paused || audio.currentTime > 0);
        if (shouldShow) {
            animateShowDock();
        } else {
            animateHideDock();
        }
    }

    audio.addEventListener("error", () => {
        if (!state.src) return;
        const activeSrc = state.src;
        if (!state.blobMap.has(activeSrc)) {
            loadViaBlob(activeSrc)
                .then((objUrl) => {
                    if (state.src !== activeSrc) return;
                    audio.src = objUrl;
                    audio.load();
                })
                .catch(() => {
                    state.errorSrc = activeSrc;
                    notify();
                });
        }
    });

    audio.addEventListener("loadedmetadata", notify);
    audio.addEventListener("durationchange", notify);
    audio.addEventListener("timeupdate", notify);
    audio.addEventListener("play", () => {
        notify();
        syncVisibility();
    });
    audio.addEventListener("pause", notify);
    audio.addEventListener("volumechange", notify);
    audio.addEventListener("ended", () => {
        audio.currentTime = 0;
        notify();
    });

    if (playBtn) {
        playBtn.addEventListener("click", () => togglePlay());
    }

    if (closeBtn) {
        closeBtn.addEventListener("click", () => {
            audio.pause();
            state.manuallyClosed = true;
            animateHideDock();
            notify();
        });
    }

    if (srcBtn) {
        srcBtn.addEventListener("click", () => {
            const isOpen = dock.classList.toggle("is-src-open");
            srcBtn.setAttribute("aria-expanded", String(isOpen));
            if (srcClip) srcClip.setAttribute("aria-hidden", String(!isOpen));
        });
    }

    if (seekEl) {
        let seeking = false;
        const scrub = (clientX) => {
            const rect = seekEl.getBoundingClientRect();
            if (!rect.width) return;
            seekRatio((clientX - rect.left) / rect.width);
        };
        seekEl.addEventListener("pointerdown", (e) => {
            seeking = true;
            scrub(e.clientX);
        });
        window.addEventListener("pointermove", (e) => {
            if (seeking) scrub(e.clientX);
        });
        window.addEventListener("pointerup", () => {
            seeking = false;
        });
        seekEl.addEventListener("keydown", (e) => {
            if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
            if (e.key === "ArrowRight") {
                audio.currentTime = Math.min(audio.duration, audio.currentTime + 2);
                notify();
            } else if (e.key === "ArrowLeft") {
                audio.currentTime = Math.max(0, audio.currentTime - 2);
                notify();
            }
        });
    }

    if (muteBtn) muteBtn.addEventListener("click", toggleMute);
    volSteps.forEach((b) => {
        b.addEventListener("click", () => {
            const cur = audio.muted ? 0 : audio.volume;
            setVolume(cur + (Number(b.dataset.dockVolStep) || 0));
        });
    });
    if (volSlider) {
        let volDragging = false;
        const scrubVol = (clientX) => {
            const rect = volSlider.getBoundingClientRect();
            if (!rect.width) return;
            setVolume((clientX - rect.left) / rect.width);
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
            const cur = audio.muted ? 0 : audio.volume;
            if (e.key === "ArrowRight" || e.key === "ArrowUp") {
                e.preventDefault();
                setVolume(cur + 0.05);
            } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
                e.preventDefault();
                setVolume(cur - 0.05);
            }
        });
    }

    // Allow repositioning the popped-out window cleanly by dragging its title bar
    if (dragHandle) {
        let dragState = null;
        dragHandle.addEventListener("pointerdown", (e) => {
            if (e.target.closest("a, button")) return;
            const rect = dock.getBoundingClientRect();
            dragState = {
                dx: e.clientX - rect.left,
                dy: e.clientY - rect.top
            };
            dock.style.right = "auto";
            dock.style.bottom = "auto";
            dock.style.left = `${rect.left}px`;
            dock.style.top = `${rect.top}px`;
        });
        window.addEventListener("pointermove", (e) => {
            if (!dragState) return;
            const maxX = Math.max(8, window.innerWidth - dock.offsetWidth - 8);
            const maxY = Math.max(8, window.innerHeight - dock.offsetHeight - 8);
            const x = Math.max(8, Math.min(maxX, e.clientX - dragState.dx));
            const y = Math.max(8, Math.min(maxY, e.clientY - dragState.dy));
            dock.style.left = `${x}px`;
            dock.style.top = `${y}px`;
        });
        window.addEventListener("pointerup", () => {
            dragState = null;
        });
    }

    window.bsodDockPlayer = {
        loadTrack,
        togglePlay,
        seekRatio,
        setVolume,
        toggleMute,
        syncVisibility,
        subscribe(cb) {
            state.listeners.add(cb);
            notify();
            return () => state.listeners.delete(cb);
        },
        getSnapshot() {
            const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
            const cur = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
            return {
                src: state.src,
                playing: Boolean(state.src) && !audio.paused && !audio.ended,
                currentTime: cur,
                duration: dur,
                pct: dur > 0 ? Math.min(100, (cur / dur) * 100) : 0,
                volume: audio.muted ? 0 : audio.volume,
                volInt: Math.round((audio.muted ? 0 : audio.volume) * 100),
                error: state.errorSrc === state.src && Boolean(state.src)
            };
        }
    };
})();
