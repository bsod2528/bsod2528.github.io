(function () {
    function initNotFound(signal) {
    const wrap = document.getElementById("nf-wrap");
    if (!wrap) return;

    const pathEl = document.getElementById("nf-path");
    const pctEl = document.getElementById("nf-pct");
    const sugBox = document.getElementById("nf-suggestions");
    const sugList = document.getElementById("nf-sug-list");
    const routesScript = document.getElementById("nf-routes");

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
    const reduceMotion =
        window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (pctEl) {
        if (reduceMotion) {
            pctEl.textContent = "100";
        } else {
            const steps = [14, 31, 52, 74, 89, 100];
            let idx = 0;
            const timer = setInterval(() => {
                pctEl.textContent = String(steps[idx] ?? 100);
                idx += 1;
                if (idx >= steps.length) clearInterval(timer);
            }, 240);
            if (signal) signal.addEventListener("abort", () => clearInterval(timer));
        }
    }

    if (pathEl) {
        if (!reduceMotion && typeof window.humanType === "function") {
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
            const a = document.createElement("a");
            a.className = "nf-bsod-route-link";
            a.href = route.url;
            a.textContent = route.title || route.url;
            a.title = route.url;
            sugList.appendChild(a);
        });
        sugBox.hidden = false;
    }

    renderSuggestions(displayPath);
    }

    window.bsodHooks = window.bsodHooks || {};
    window.bsodHooks.notFound = initNotFound;
    initNotFound();
})();
