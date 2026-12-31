(function () {
    let activeCleanup = null;

    function initNotFound(signal) {
    if (typeof activeCleanup === "function") {
        activeCleanup();
        activeCleanup = null;
    }
    const activeSignal = signal || window.bsodCurrentSignal;
    const wrap = document.getElementById("nf-wrap");
    if (!wrap) return;

    const cardEl = wrap.querySelector(".nf-card");
    const pathEl = document.getElementById("nf-path");
    const pctEl = document.getElementById("nf-pct");
    const countdownEl = document.getElementById("nf-countdown");
    const sugBox = document.getElementById("nf-suggestions");
    const sugList = document.getElementById("nf-sug-list");
    const routesScript = document.getElementById("nf-routes");
    const REDIRECT_URL = "/stopcode/";
    const REDIRECT_MS = 3000;
    let disposed = false;

    let routes = [];
    try {
        const raw = routesScript ? JSON.parse(routesScript.textContent || "[]") : [];
        const seen = new Set();
        routes = raw.filter((item) => {
            if (!item || !item.url || seen.has(item.url)) return false;
            seen.add(item.url);
            return true;
        });
    } catch (_e) {
        routes = [];
    }

    const rawPath = window.location.pathname || "/404.html";
    const displayPath = rawPath === "/404.html" ? "/missing/route" : rawPath;

    const pctSteps = [18, 37, 56, 76, 91, 100];
    let pctIdx = 0;
    let pctTimer = null;

    function startPctTimer() {
        if (!pctEl || pctTimer || pctIdx >= pctSteps.length) return;
        pctTimer = setInterval(() => {
            if (disposed || isPaused) return;
            pctEl.textContent = String(pctSteps[pctIdx] ?? 100);
            pctIdx += 1;
            if (pctIdx >= pctSteps.length) {
                clearInterval(pctTimer);
                pctTimer = null;
            }
        }, 460);
    }

    let remainingMs = REDIRECT_MS;
    let cycleStartedAt = 0;
    let redirectTimeout = null;
    let countdownTimer = null;
    let isHovered = false;
    let isFocused = false;
    let isPaused = false;

    function syncCountdownUI() {
        if (countdownEl) {
            countdownEl.textContent = String(Math.max(0, Math.ceil(remainingMs / 1000)));
        }
    }

    function triggerRedirect() {
        if (disposed || (activeSignal && activeSignal.aborted) || !document.contains(wrap)) return;
        disposed = true;
        clearInterval(countdownTimer);
        if (pctTimer) clearInterval(pctTimer);
        if (typeof window.bsodNavigate === "function") {
            window.bsodNavigate(REDIRECT_URL, { replace: true });
        } else {
            window.location.replace(REDIRECT_URL);
        }
    }

    function pauseRedirect() {
        if (disposed || isPaused) return;
        isPaused = true;
        if (cardEl) cardEl.classList.add("is-paused");
        if (redirectTimeout) {
            clearTimeout(redirectTimeout);
            redirectTimeout = null;
            remainingMs = Math.max(0, remainingMs - (Date.now() - cycleStartedAt));
        }
        if (countdownTimer) {
            clearInterval(countdownTimer);
            countdownTimer = null;
        }
        if (pctTimer) {
            clearInterval(pctTimer);
            pctTimer = null;
        }
        syncCountdownUI();
    }

    function resumeRedirect() {
        if (disposed || isHovered || isFocused || document.hidden) return;
        isPaused = false;
        if (cardEl) cardEl.classList.remove("is-paused");
        syncCountdownUI();
        if (remainingMs <= 0) {
            triggerRedirect();
            return;
        }
        startPctTimer();
        cycleStartedAt = Date.now();
        if (!countdownTimer) {
            countdownTimer = setInterval(() => {
                if (disposed || isPaused) return;
                const left = Math.max(0, remainingMs - (Date.now() - cycleStartedAt));
                if (countdownEl) {
                    countdownEl.textContent = String(Math.max(0, Math.ceil(left / 1000)));
                }
                if (left <= 0) {
                    clearInterval(countdownTimer);
                    countdownTimer = null;
                }
            }, 250);
        }
        redirectTimeout = setTimeout(triggerRedirect, remainingMs);
    }

    syncCountdownUI();
    resumeRedirect();

    const cleanup = () => {
        disposed = true;
        if (pctTimer) {
            clearInterval(pctTimer);
            pctTimer = null;
        }
        if (countdownTimer) {
            clearInterval(countdownTimer);
            countdownTimer = null;
        }
        if (redirectTimeout) {
            clearTimeout(redirectTimeout);
            redirectTimeout = null;
        }
    };
    activeCleanup = cleanup;

    const listenerOpts = activeSignal ? { signal: activeSignal } : undefined;

    if (cardEl) {
        cardEl.addEventListener("mouseenter", () => {
            isHovered = true;
            pauseRedirect();
        }, listenerOpts);

        cardEl.addEventListener("mouseleave", () => {
            isHovered = false;
            resumeRedirect();
        }, listenerOpts);

        cardEl.addEventListener("focusin", () => {
            isFocused = true;
            pauseRedirect();
        }, listenerOpts);

        cardEl.addEventListener("focusout", (e) => {
            if (!cardEl.contains(e.relatedTarget)) {
                isFocused = false;
                resumeRedirect();
            }
        }, listenerOpts);
    }

    document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
            pauseRedirect();
        } else {
            resumeRedirect();
        }
    }, listenerOpts);

    if (activeSignal) {
        activeSignal.addEventListener("abort", cleanup, { once: true });
    }
    window.addEventListener("pagehide", cleanup, activeSignal ? { once: true, signal: activeSignal } : { once: true });

    if (pathEl) {
        if (typeof window.humanType === "function") {
            pathEl.textContent = "";
            window.humanType(pathEl, displayPath, {
                baseDelay: 22,
                jitter: 14
            });
        } else {
            pathEl.textContent = displayPath;
        }
    }

    function tokenize(text) {
        return String(text || "")
            .toLowerCase()
            .replace(/\.html$/i, "")
            .split(/[^a-z0-9]+/)
            .filter((t) => t.length >= 2 && t !== "pages");
    }

    function levenshtein(a, b) {
        if (a === b) return 0;
        if (!a.length) return b.length;
        if (!b.length) return a.length;
        const row = Array.from({ length: b.length + 1 }, (_, i) => i);
        for (let i = 1; i <= a.length; i += 1) {
            let prev = i - 1;
            row[0] = i;
            for (let j = 1; j <= b.length; j += 1) {
                const cur = row[j];
                if (a[i - 1] === b[j - 1]) {
                    row[j] = prev;
                } else {
                    row[j] = 1 + Math.min(prev, row[j], row[j - 1]);
                }
                prev = cur;
            }
        }
        return row[b.length];
    }

    function scoreRoute(query, route) {
        const cleanQuery = query.toLowerCase().replace(/^\/+|\.html$/g, "").trim();
        if (!cleanQuery) return 0;

        const cleanUrl = route.url.toLowerCase().replace(/^\/+|\.html$/g, "");
        const titleLower = String(route.title || "").toLowerCase();
        const hay = `${cleanUrl} ${titleLower}`;

        let score = 0;
        if (cleanUrl === cleanQuery || titleLower === cleanQuery) score += 100;
        if (cleanUrl.includes(cleanQuery)) score += 45;
        if (titleLower.includes(cleanQuery)) score += 35;

        const qTokens = tokenize(query);
        const hTokens = tokenize(hay);
        const lastQ = qTokens[qTokens.length - 1] || cleanQuery;
        const lastU = hTokens[hTokens.length - 1] || cleanUrl;

        qTokens.forEach((qt) => {
            hTokens.forEach((ht) => {
                if (ht === qt) {
                    score += 24;
                } else if (ht.includes(qt) || qt.includes(ht)) {
                    score += 12;
                } else if (qt.length >= 3 && ht.length >= 3) {
                    const dist = levenshtein(qt, ht);
                    if (dist <= 2) score += 14 - dist * 4;
                }
            });
        });

        if (lastQ.length >= 3 && lastU.length >= 3) {
            const tailDist = levenshtein(lastQ, lastU);
            if (tailDist <= 3) score += (4 - tailDist) * 6;
        }

        return score;
    }

    function renderSuggestions(query) {
        if (!sugBox || !sugList) return;
        const clean = String(query || "").trim();
        if (!clean || clean === "/missing/route") {
            sugBox.hidden = true;
            sugList.textContent = "";
            return;
        }

        const ranked = routes
            .map((route) => ({ route, score: scoreRoute(clean, route) }))
            .filter((entry) => entry.score >= 12)
            .sort((a, b) => b.score - a.score)
            .slice(0, 3);

        sugList.textContent = "";
        if (!ranked.length) {
            sugBox.hidden = true;
            return;
        }

        ranked.forEach(({ route }, idx) => {
            if (idx > 0) {
                sugList.appendChild(document.createTextNode(" · "));
            }
            const link = document.createElement("a");
            link.className = "nf-bsod-route-link";
            link.href = route.url;
            link.textContent = route.url || route.title;
            link.addEventListener("click", cleanup);
            sugList.appendChild(link);
        });
        sugBox.hidden = false;
    }

    renderSuggestions(displayPath);
    }

    window.bsodHooks = window.bsodHooks || {};
    window.bsodHooks.notFound = initNotFound;
    window.bsodHooks.notFoundCleanup = () => {
        if (typeof activeCleanup === "function") {
            activeCleanup();
            activeCleanup = null;
        }
    };
    initNotFound(window.bsodCurrentSignal);
})();
