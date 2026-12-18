(function () {
    function initStopcode(signal) {
    const wrap = document.getElementById("sc-wrap");
    if (!wrap) return;

    const globalEl = document.getElementById("sc-global-count");
    const statusEl = document.getElementById("sc-status");
    const localEl = document.getElementById("sc-local-count");
    const video = document.getElementById("sc-video");
    const unmuteBtn = document.getElementById("sc-unmute");
    const soundOverlay = document.getElementById("sc-sound-overlay");

    function unlockFullVolume() {
        if (!video) return;
        video.muted = false;
        video.volume = 1;
        if (video.paused) {
            video.play().catch(() => {});
        }
        if (unmuteBtn) unmuteBtn.hidden = true;
        if (soundOverlay) soundOverlay.hidden = true;
    }

    if (video) {
        video.volume = 1;
        video.muted = false;
        const tryPlay = video.play();
        if (tryPlay && typeof tryPlay.catch === "function") {
            tryPlay.catch(() => {
                video.muted = true;
                video.volume = 1;
                video.play().catch(() => {});
                if (unmuteBtn) unmuteBtn.hidden = false;
                if (soundOverlay) soundOverlay.hidden = false;

                const onFirstGesture = () => {
                    unlockFullVolume();
                    window.removeEventListener("pointerdown", onFirstGesture);
                    window.removeEventListener("keydown", onFirstGesture);
                    window.removeEventListener("touchstart", onFirstGesture);
                };
                window.addEventListener("pointerdown", onFirstGesture, { once: true, signal });
                window.addEventListener("keydown", onFirstGesture, { once: true, signal });
                window.addEventListener("touchstart", onFirstGesture, { once: true, passive: true, signal });
                if (signal) {
                    signal.addEventListener("abort", () => {
                        video.pause();
                    });
                }
            });
        }
        video.addEventListener("volumechange", () => {
            const quiet = video.muted || video.volume === 0;
            if (unmuteBtn) unmuteBtn.hidden = !quiet;
            if (soundOverlay) soundOverlay.hidden = !quiet;
        });
    }

    if (unmuteBtn) {
        unmuteBtn.addEventListener("click", unlockFullVolume);
    }
    if (soundOverlay) {
        soundOverlay.addEventListener("click", unlockFullVolume);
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
    initStopcode();
})();
