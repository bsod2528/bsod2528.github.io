(function () {
    const API_BASE = "https://api.bsod2528.site";
    const VIEWER_KEY = "bsod-viewer-id";
    const VIEWED_KEY = "bsod-viewed-posts";
    const LIKED_PREFIX = "bsod-post-liked:";
    const HEARTBEAT_MS = 30000;

    function getViewerId() {
        try {
            let id = sessionStorage.getItem(VIEWER_KEY);
            if (!id) {
                if (window.crypto && typeof window.crypto.randomUUID === "function") {
                    id = window.crypto.randomUUID();
                } else {
                    id = "v_" + Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
                }
                sessionStorage.setItem(VIEWER_KEY, id);
            }
            return id;
        } catch (_) {
            return "v_anon_" + Math.random().toString(36).slice(2, 10);
        }
    }

    function hasViewedSlug(slug) {
        try {
            const raw = sessionStorage.getItem(VIEWED_KEY);
            const list = raw ? JSON.parse(raw) : [];
            return Array.isArray(list) && list.includes(slug);
        } catch (_) {
            return false;
        }
    }

    function markViewedSlug(slug) {
        try {
            const raw = sessionStorage.getItem(VIEWED_KEY);
            const list = raw ? JSON.parse(raw) : [];
            const next = Array.isArray(list) ? list : [];
            if (!next.includes(slug)) {
                next.push(slug);
                sessionStorage.setItem(VIEWED_KEY, JSON.stringify(next.slice(-100)));
            }
        } catch (_) {}
    }

    function getLiked(slug) {
        try {
            return localStorage.getItem(LIKED_PREFIX + slug) === "1";
        } catch (_) {
            return false;
        }
    }

    function setLiked(slug, val) {
        try {
            if (val) {
                localStorage.setItem(LIKED_PREFIX + slug, "1");
            } else {
                localStorage.removeItem(LIKED_PREFIX + slug);
            }
        } catch (_) {}
    }

    function applyTornSeam(topEl, bottomEl, flatBottom) {
        if (!topEl) return;
        const xsDesc = [100];
        let x = 100;
        while (x > 2.2) {
            x -= 1.6 + Math.random() * 2.6;
            if (x > 1.2) xsDesc.push(x);
        }
        xsDesc.push(0);

        let high = Math.random() < 0.5;
        const seam = xsDesc.map((px) => {
            const tear = high ? 7 + Math.random() * 6 : 1 + Math.random() * 5;
            high = Math.random() < 0.25 ? high : !high;
            return { x: px, tear };
        });

        const topPts = ["0% 0%", "100% 0%"];
        for (const pt of seam) {
            topPts.push(`${pt.x.toFixed(2)}% calc(100% - ${pt.tear.toFixed(1)}px)`);
        }
        topEl.style.clipPath = `polygon(${topPts.join(", ")})`;

        if (bottomEl) {
            const botPts = [];
            for (let i = seam.length - 1; i >= 0; i--) {
                const pt = seam[i];
                const invY = Math.max(1, 14 - pt.tear);
                botPts.push(`${pt.x.toFixed(2)}% ${invY.toFixed(1)}px`);
            }
            if (flatBottom) {
                botPts.push("100% 100%", "0% 100%");
            } else {
                botPts.push("100% calc(100% - 18px)", "calc(100% - 18px) 100%", "0% 100%");
            }
            bottomEl.style.clipPath = `polygon(${botPts.join(", ")})`;
        }
    }

    function initTornSheets() {
        const nb = document.getElementById("post-notebook");
        const tear = document.getElementById("post-body-tear");
        if (nb) {
            applyTornSeam(nb, tear, true);
        }

        document.querySelectorAll(".b-card-item").forEach((cardEl) => {
            applyTornSeam(
                cardEl.querySelector(".b-sheet-top"),
                cardEl.querySelector(".b-sheet-bottom")
            );
        });
    }

    function formatCount(n) {
        return Number.isFinite(Number(n)) ? Number(n).toLocaleString() : "—";
    }

    function initPostEngagement(signal) {
        const engBar = document.getElementById("post-eng-bar");
        const notebook = document.getElementById("post-notebook");
        const slug = (engBar && engBar.dataset.postSlug) || (notebook && notebook.dataset.postSlug) || "";
        if (!slug) return;

        const headLive = document.getElementById("post-head-live");
        const headReads = document.getElementById("post-head-reads");
        const headLiveCount = document.getElementById("post-live-count");
        const headReadsCount = document.getElementById("post-reads-count");
        const headSeps = document.querySelectorAll(".post-eng-head-sep");

        const engLiveCount = document.getElementById("post-eng-live-count");
        const engReadsCount = document.getElementById("post-eng-reads-count");
        const likeBtn = document.getElementById("post-like-btn");
        const likeText = document.getElementById("post-like-text");
        const likeCount = document.getElementById("post-like-count");

        const viewerId = getViewerId();
        let currentLikes = null;
        let liked = getLiked(slug);
        let likePending = false;
        let closed = false;

        function renderLikeState() {
            if (!likeBtn) return;
            likeBtn.classList.toggle("is-liked", liked);
            likeBtn.setAttribute("aria-pressed", liked ? "true" : "false");
            if (likeText) likeText.textContent = liked ? "liked" : "like";
            if (likeCount && currentLikes !== null) {
                likeCount.textContent = formatCount(currentLikes);
            }
        }

        function renderMetrics(data) {
            if (!data) return;
            const reading = Number(data.reading);
            const reads = Number(data.reads);
            const likes = Number(data.likes);

            if (Number.isFinite(reading)) {
                const text = formatCount(Math.max(1, reading));
                if (headLiveCount) headLiveCount.textContent = text;
                if (engLiveCount) engLiveCount.textContent = text;
                if (headLive) headLive.hidden = false;
            }
            if (Number.isFinite(reads)) {
                const text = formatCount(reads);
                if (headReadsCount) headReadsCount.textContent = text;
                if (engReadsCount) engReadsCount.textContent = text;
                if (headReads) headReads.hidden = false;
            }
            if (Number.isFinite(reading) || Number.isFinite(reads)) {
                headSeps.forEach((sep) => { sep.hidden = false; });
            }
            if (Number.isFinite(likes)) {
                currentLikes = likes;
                renderLikeState();
            }
        }

        renderLikeState();

        const isLocalPreview = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
        if (isLocalPreview) {
            fetch(`${API_BASE}/post?slug=${encodeURIComponent(slug)}`, {
                method: "GET",
                mode: "cors",
                signal
            })
                .then((res) => (res.ok ? res.json() : null))
                .then((data) => {
                    if (data && !closed) renderMetrics(data);
                })
                .catch(() => {});
            return () => { closed = true; };
        }

        const shouldCountView = !hasViewedSlug(slug);
        fetch(`${API_BASE}/post/view`, {
            method: "POST",
            mode: "cors",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ slug, viewerId, countView: shouldCountView }),
            signal
        })
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
                if (!data || closed) return;
                if (shouldCountView) markViewedSlug(slug);
                renderMetrics(data);
            })
            .catch(() => {});

        function sendHeartbeat(active, keepalive) {
            if (closed && active) return;
            fetch(`${API_BASE}/post/heartbeat`, {
                method: "POST",
                mode: "cors",
                keepalive: Boolean(keepalive),
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ slug, viewerId, active }),
                signal: keepalive ? undefined : signal
            })
                .then((res) => (res.ok ? res.json() : null))
                .then((data) => {
                    if (data && active && !closed) renderMetrics(data);
                })
                .catch(() => {});
        }

        const hbTimer = setInterval(() => {
            if (!document.hidden && !closed) {
                sendHeartbeat(true, false);
            }
        }, HEARTBEAT_MS);

        const evtOpt = signal ? { signal } : undefined;
        function onVisibilityChange() {
            if (!document.hidden && !closed) {
                sendHeartbeat(true, false);
            }
        }
        document.addEventListener("visibilitychange", onVisibilityChange, evtOpt);
        window.addEventListener("pagehide", leavePost, evtOpt);

        function leavePost() {
            if (closed) return;
            closed = true;
            clearInterval(hbTimer);
            document.removeEventListener("visibilitychange", onVisibilityChange);
            window.removeEventListener("pagehide", leavePost);
            sendHeartbeat(false, true);
        }

        if (signal) {
            signal.addEventListener("abort", leavePost, { once: true });
        }

        if (likeBtn) {
            likeBtn.addEventListener("click", () => {
                if (likePending) return;
                const nextLiked = !liked;
                const prevLikes = currentLikes;
                liked = nextLiked;
                setLiked(slug, nextLiked);
                if (currentLikes !== null) {
                    currentLikes = Math.max(0, currentLikes + (nextLiked ? 1 : -1));
                }
                renderLikeState();

                likePending = true;
                fetch(`${API_BASE}/post/like`, {
                    method: "POST",
                    mode: "cors",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ slug, viewerId, action: nextLiked ? "like" : "unlike" }),
                    signal
                })
                    .then((res) => {
                        if (!res.ok) throw new Error(`HTTP ${res.status}`);
                        return res.json();
                    })
                    .then((data) => {
                        if (data && !closed) renderMetrics(data);
                    })
                    .catch(() => {
                        liked = !nextLiked;
                        setLiked(slug, liked);
                        currentLikes = prevLikes;
                        renderLikeState();
                    })
                    .finally(() => {
                        likePending = false;
                    });
            }, evtOpt);
        }

        return leavePost;
    }

    let activePostCleanup = null;

    function initPostRead(signal) {
        if (typeof activePostCleanup === "function") {
            activePostCleanup();
            activePostCleanup = null;
        }
        const activeSignal = signal || window.bsodCurrentSignal;
        const localAbort = new AbortController();
        const postSignal = localAbort.signal;
        if (activeSignal) {
            if (activeSignal.aborted) return;
            activeSignal.addEventListener("abort", () => localAbort.abort(), { once: true });
        }
        const progressEl = document.getElementById("post-progress");
        const copyBtn = document.getElementById("post-copy-link");
        let resetTimer = null;
        let scrollRaf = null;

        if (document.readyState === "loading") {
            document.addEventListener("DOMContentLoaded", initTornSheets, { once: true, signal: postSignal });
        } else {
            initTornSheets();
        }

        if (typeof window.bsodAutoFocusCovers === "function") {
            window.bsodAutoFocusCovers(document, ".b-media", postSignal);
        } else {
            document.addEventListener("DOMContentLoaded", () => {
                if (typeof window.bsodAutoFocusCovers === "function") {
                    window.bsodAutoFocusCovers(document, ".b-media", postSignal);
                }
            }, { once: true, signal: postSignal });
        }

        if (progressEl) {
            function updateProgress() {
                scrollRaf = null;
                const doc = document.documentElement;
                const maxScroll = Math.max(1, doc.scrollHeight - window.innerHeight);
                const ratio = Math.max(0, Math.min(1, window.scrollY / maxScroll));
                progressEl.style.transform = `scaleX(${ratio.toFixed(4)})`;
            }

            window.addEventListener(
                "scroll",
                () => {
                    if (scrollRaf === null) {
                        scrollRaf = requestAnimationFrame(updateProgress);
                    }
                },
                { passive: true, signal: postSignal }
            );
            updateProgress();
        }

        if (copyBtn) {
            copyBtn.addEventListener("click", () => {
                const url = window.location.href;
                const markCopied = () => {
                    copyBtn.textContent = "[copied!]";
                    copyBtn.classList.add("is-copied");
                    if (resetTimer !== null) clearTimeout(resetTimer);
                    resetTimer = setTimeout(() => {
                        copyBtn.textContent = "[copy link]";
                        copyBtn.classList.remove("is-copied");
                        resetTimer = null;
                    }, 1600);
                };

                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(url).then(markCopied).catch(() => {});
                } else {
                    const ta = document.createElement("textarea");
                    ta.value = url;
                    ta.style.position = "fixed";
                    ta.style.opacity = "0";
                    document.body.appendChild(ta);
                    ta.select();
                    try {
                        document.execCommand("copy");
                        markCopied();
                    } catch (_) {}
                    document.body.removeChild(ta);
                }
            }, { signal: postSignal });
        }

        const leaveEng = initPostEngagement(postSignal);

        activePostCleanup = () => {
            if (resetTimer !== null) {
                clearTimeout(resetTimer);
                resetTimer = null;
            }
            if (scrollRaf !== null) {
                cancelAnimationFrame(scrollRaf);
                scrollRaf = null;
            }
            if (typeof leaveEng === "function") {
                leaveEng();
            }
            localAbort.abort();
        };
        if (activeSignal) {
            activeSignal.addEventListener("abort", activePostCleanup, { once: true });
        }
    }

    window.bsodHooks = window.bsodHooks || {};
    window.bsodHooks.postRead = initPostRead;
    window.bsodHooks.postReadCleanup = () => {
        if (typeof activePostCleanup === "function") {
            activePostCleanup();
            activePostCleanup = null;
        }
    };
    initPostRead(window.bsodCurrentSignal);
})();
