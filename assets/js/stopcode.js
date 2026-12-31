(function () {
    let activeCleanup = null;

    function initStopcode(signal) {
    if (typeof activeCleanup === "function") {
        activeCleanup();
        activeCleanup = null;
    }
    const activeSignal = signal || window.bsodCurrentSignal;
    const wrap = document.getElementById("sc-wrap");
    if (!wrap) return;

    const globalEl = document.getElementById("sc-global-count");
    const statusEl = document.getElementById("sc-status");
    const localEl = document.getElementById("sc-local-count");
    const video = document.getElementById("sc-video");
    const unmuteBtn = document.getElementById("sc-unmute");
    const soundOverlay = document.getElementById("sc-sound-overlay");
    let disposed = false;
    let pausedByVisibility = false;

    const listenerOpts = activeSignal ? { signal: activeSignal } : undefined;
    const gestureOpts = activeSignal ? { once: true, signal: activeSignal } : { once: true };
    const touchGestureOpts = activeSignal ? { once: true, passive: true, signal: activeSignal } : { once: true, passive: true };

    function stopMedia() {
        disposed = true;
        pausedByVisibility = false;
        if (!video) return;
        try {
            if (!video.paused) video.pause();
            video.muted = true;
            video.removeAttribute("src");
            video.load();
        } catch (_) {}
    }

    activeCleanup = stopMedia;
    if (activeSignal) {
        activeSignal.addEventListener("abort", stopMedia, { once: true });
    }
    window.addEventListener("pagehide", stopMedia, activeSignal ? { once: true, signal: activeSignal } : { once: true });

    function unlockFullVolume() {
        if (disposed || !video || !document.contains(wrap)) return;
        video.muted = false;
        video.volume = 1;
        if (video.paused && !document.hidden) {
            video.play().catch(() => {});
        }
        if (unmuteBtn) unmuteBtn.hidden = true;
        if (soundOverlay) soundOverlay.hidden = true;
    }

    if (video) {
        video.volume = 1;
        video.muted = false;
        if (!document.hidden) {
            const tryPlay = video.play();
            if (tryPlay && typeof tryPlay.catch === "function") {
                tryPlay.catch(() => {
                    if (disposed || !document.contains(wrap)) return;
                    video.muted = true;
                    video.volume = 1;
                    if (!document.hidden) {
                        video.play().catch(() => {});
                    }
                    if (unmuteBtn) unmuteBtn.hidden = false;
                    if (soundOverlay) soundOverlay.hidden = false;

                    const onFirstGesture = () => {
                        unlockFullVolume();
                    };
                    window.addEventListener("pointerdown", onFirstGesture, gestureOpts);
                    window.addEventListener("keydown", onFirstGesture, gestureOpts);
                    window.addEventListener("touchstart", onFirstGesture, touchGestureOpts);
                });
            }
        } else {
            pausedByVisibility = true;
            if (!video.paused) video.pause();
        }
        video.addEventListener("volumechange", () => {
            if (disposed) return;
            const quiet = video.muted || video.volume === 0;
            if (unmuteBtn) unmuteBtn.hidden = !quiet;
            if (soundOverlay) soundOverlay.hidden = !quiet;
        }, listenerOpts);
    }

    document.addEventListener("visibilitychange", () => {
        if (disposed || !video || !document.contains(wrap)) return;
        if (document.hidden) {
            if (!video.paused) {
                pausedByVisibility = true;
                video.pause();
            }
        } else if (pausedByVisibility) {
            pausedByVisibility = false;
            video.play().catch(() => {});
        }
    }, listenerOpts);

    if (unmuteBtn) {
        unmuteBtn.addEventListener("click", unlockFullVolume, listenerOpts);
    }
    if (soundOverlay) {
        soundOverlay.addEventListener("click", unlockFullVolume, listenerOpts);
    }

    const LOCAL_KEY = "bsod-stopcode-hits";
    let localHits = 1;
    try {
        localHits = (parseInt(localStorage.getItem(LOCAL_KEY) || "0", 10) || 0) + 1;
        localStorage.setItem(LOCAL_KEY, String(localHits));
    } catch (_e) {
        localHits = 1;
    }
    if (localEl) localEl.textContent = String(localHits);

    const ENDPOINT = "https://api.bsod2528.site/hit";
    fetch(ENDPOINT, {
        method: "POST",
        mode: "cors",
        signal: AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined
    })
        .then((res) => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.json();
        })
        .then((data) => {
            const val = data && data.value !== undefined ? Number(data.value) : NaN;
            if (!Number.isFinite(val)) throw new Error("Invalid payload");
            if (globalEl) globalEl.textContent = val.toLocaleString();
            if (statusEl) statusEl.textContent = "shared global hit counter";
        })
        .catch(() => {
            if (globalEl) globalEl.textContent = "—";
            if (statusEl) statusEl.textContent = "counter offline";
        });
    }

    window.bsodHooks = window.bsodHooks || {};
    window.bsodHooks.stopcode = initStopcode;
    window.bsodHooks.stopcodeCleanup = () => {
        if (typeof activeCleanup === "function") {
            activeCleanup();
            activeCleanup = null;
        }
    };
    initStopcode(window.bsodCurrentSignal);
})();
