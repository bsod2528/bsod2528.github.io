(function () {
    const overlay = document.getElementById("spotlight-overlay");
    const backdrop = document.getElementById("spotlight-backdrop");
    const input = document.getElementById("spotlight-input");
    const resultsEl = document.getElementById("spotlight-results");
    const cursorEl = document.getElementById("spotlight-cursor");
    const statusEl = document.getElementById("spotlight-status");
    const closeBtn = document.getElementById("spotlight-close");
    if (!overlay || !input || !resultsEl) return;

    const SUGGESTED_URLS = [
        "/",
        "/pages/blog.html",
        "/pages/ventures.html",
        "/pages/ventures/vr16.html",
        "/pages/ventures/unrequited-love.html",
        "/pages/sitemap.html",
        "/pages/stats.html",
        "/pages/graph.html",
    ];

    let items = [];
    let indexPromise = null;
    let renderedItems = [];
    let activeIdx = 0;
    let closeTimer = null;
    let lastFocus = null;

    function syncTriggerAttrs(expanded) {
        const btn = document.getElementById("term-search-btn");
        if (!btn) return;
        btn.setAttribute("aria-expanded", String(Boolean(expanded)));
    }

    function stripCmdPrefix(raw) {
        return raw.replace(/^\s*(?:cd|open|goto|visit|ls)\s+/i, "").trim();
    }

    function sanitizeRoute(raw) {
        let s = stripCmdPrefix(raw);
        s = s.replace(/^https?:\/\/[^/]+/i, "");
        s = s.replace(/[<>"'`\\#?]/g, "").trim();
        s = s.replace(/\s+/g, "-").replace(/^\/+/, "");
        if (!s) return "/";
        return "/" + s.replace(/\/{2,}/g, "/");
    }

    async function ensureIndex() {
        if (items.length > 0) return items;
        if (!indexPromise) {
            indexPromise = fetch("/assets/data/graph.json")
                .then((res) => (res.ok ? res.json() : null))
                .then((data) => {
                    const seen = new Set();
                    const nodes = Array.isArray(data && data.nodes) ? data.nodes : [];
                    items = nodes
                        .filter((n) => n && typeof n.url === "string" && n.url.startsWith("/") && !seen.has(n.url) && seen.add(n.url))
                        .map((n) => ({
                            label: String(n.label || n.url),
                            url: String(n.url),
                            group: String(n.group || "page"),
                            date: n.date ? String(n.date) : "",
                            searchText: `${n.label || ""} ${n.url || ""} ${n.group || ""} ${n.date || ""}`.toLowerCase(),
                        }));
                    return items;
                })
                .catch(() => {
                    indexPromise = null;
                    return [];
                });
        }
        return indexPromise;
    }

    function scoreItem(item, qLower, tokens) {
        const labelL = item.label.toLowerCase();
        const urlL = item.url.toLowerCase();
        if (labelL === qLower || urlL === qLower || urlL === `/${qLower}`) return 120;
        if (labelL.startsWith(qLower)) return 95;
        if (urlL.includes(`/${qLower}`)) return 80;
        if (labelL.includes(qLower)) return 68;
        if (tokens.length > 0 && tokens.every((t) => item.searchText.includes(t))) {
            let hits = 0;
            tokens.forEach((t) => {
                if (labelL.includes(t)) hits += 12;
                else hits += 5;
            });
            return 35 + hits;
        }
        return 0;
    }

    function buildResults(rawQuery) {
        const trimmed = rawQuery.trim();
        const stripped = stripCmdPrefix(trimmed);
        const explicitPath = /^\s*(\/|cd\s+|open\s+|goto\s+)/i.test(trimmed);
        const qLower = stripped.replace(/^\/+/, "").toLowerCase();

        if (!stripped && !explicitPath) {
            const byUrl = new Map(items.map((it) => [it.url, it]));
            const curated = SUGGESTED_URLS.map((u) => byUrl.get(u)).filter(Boolean);
            const fallback = curated.length > 0 ? curated : items.slice(0, 8);
            const list = fallback.map((it) => ({
                title: it.label,
                sub: it.date ? `${it.url} · ${it.date}` : it.url,
                url: it.url,
                badge: it.group,
                isRoute: false,
            }));
            list.push({
                title: "cd /nowhere",
                sub: "dare to wander off-map? (404?)",
                url: "/nowhere",
                badge: "try route",
                isRoute: true,
            });
            return {
                status: `suggested pages · ${items.length} routes indexed · type /anything to explore`,
                list,
            };
        }

        const tokens = qLower.split(/[\s/._-]+/).filter(Boolean);
        const matches = items
            .map((it) => ({ it, score: scoreItem(it, qLower, tokens) }))
            .filter((entry) => entry.score > 0)
            .sort((a, b) => b.score - a.score || a.it.label.length - b.it.label.length)
            .slice(0, 10)
            .map(({ it }) => ({
                title: it.label,
                sub: it.date ? `${it.url} · ${it.date}` : it.url,
                url: it.url,
                badge: it.group,
                isRoute: false,
            }));

        const routeCandidate = sanitizeRoute(trimmed);
        const exactRouteMatch = matches.some((m) => m.url.toLowerCase() === routeCandidate.toLowerCase());
        const list = [...matches];

        if (!exactRouteMatch && routeCandidate !== "/") {
            const routeEntry = {
                title: `cd ${routeCandidate}`,
                sub: matches.length === 0
                    ? "no matches — press Enter to visit route (might 404)"
                    : `jump directly to ${routeCandidate} (might 404)`,
                url: routeCandidate,
                badge: "try route",
                isRoute: true,
            };
            if (explicitPath || matches.length === 0) {
                list.unshift(routeEntry);
            } else {
                list.push(routeEntry);
            }
        }

        const status = matches.length > 0
            ? `${matches.length} ${matches.length === 1 ? "match" : "matches"} found`
            : `0 indexed matches for "${stripped}" — Enter jumps to ${routeCandidate}`;

        return { status, list };
    }

    function syncCursorToRow(row, instant) {
        if (!cursorEl) return;
        if (!row) {
            cursorEl.classList.remove("is-visible", "is-route");
            return;
        }
        const isRoute = row.classList.contains("spotlight-item--route");
        const top = row.offsetTop;
        const height = row.offsetHeight;
        if (instant) {
            cursorEl.style.transition = "none";
        }
        cursorEl.style.height = `${height}px`;
        cursorEl.style.transform = `translate3d(0, ${top}px, 0)`;
        cursorEl.classList.toggle("is-route", isRoute);
        cursorEl.classList.add("is-visible");
        if (instant) {
            void cursorEl.offsetHeight;
            cursorEl.style.transition = "";
        }
    }

    function updateActiveRow(opts) {
        const instant = Boolean(opts && opts.instant);
        const scrollIntoView = !opts || opts.scroll !== false;
        const rows = resultsEl.querySelectorAll(".spotlight-item");
        let activeRow = null;
        rows.forEach((row, idx) => {
            const active = idx === activeIdx;
            row.classList.toggle("is-active", active);
            row.setAttribute("aria-selected", String(active));
            if (active) {
                activeRow = row;
                input.setAttribute("aria-activedescendant", row.id);
                if (scrollIntoView) {
                    row.scrollIntoView({ block: "nearest", behavior: instant ? "auto" : "smooth" });
                }
            }
        });
        syncCursorToRow(activeRow, instant);
        if (rows.length === 0) {
            input.removeAttribute("aria-activedescendant");
        }
    }

    function renderResults(rawQuery) {
        const { status, list } = buildResults(rawQuery);
        renderedItems = list;
        activeIdx = 0;
        statusEl.textContent = status;
        resultsEl.querySelectorAll(".spotlight-item").forEach((el) => el.remove());

        const frag = document.createDocumentFragment();
        list.forEach((entry, idx) => {
            const row = document.createElement("a");
            row.id = `spotlight-opt-${idx}`;
            row.className = "spotlight-item" + (entry.isRoute ? " spotlight-item--route" : "");
            row.href = entry.url;
            row.setAttribute("role", "option");
            row.setAttribute("aria-selected", String(idx === 0));
            row.style.animationDelay = `${Math.min(idx, 7) * 18}ms`;

            const main = document.createElement("span");
            main.className = "spotlight-item-main";

            const title = document.createElement("span");
            title.className = "spotlight-item-title";
            title.textContent = entry.title;

            const sub = document.createElement("span");
            sub.className = "spotlight-item-sub";
            sub.textContent = entry.sub;

            main.appendChild(title);
            main.appendChild(sub);

            const badge = document.createElement("span");
            badge.className = `spotlight-badge spotlight-badge--${entry.isRoute ? "route" : entry.badge}`;
            badge.textContent = entry.badge;

            row.appendChild(main);
            row.appendChild(badge);
            row.addEventListener("mouseenter", () => {
                if (activeIdx !== idx) {
                    activeIdx = idx;
                    updateActiveRow({ scroll: false });
                }
            });
            row.addEventListener("click", () => {
                closeSpotlight({ restoreFocus: false });
            });
            frag.appendChild(row);
        });

        resultsEl.appendChild(frag);
        resultsEl.scrollTop = 0;
        updateActiveRow({ instant: true, scroll: false });
    }

    function navigateToEntry(entry) {
        if (!entry || !entry.url || !entry.url.startsWith("/") || entry.url.startsWith("//")) return;
        closeSpotlight({ restoreFocus: false });
        if (typeof window.bsodNavigate === "function") {
            window.bsodNavigate(entry.url, { push: true });
        } else {
            window.location.assign(entry.url);
        }
    }

    function openSpotlight() {
        if (closeTimer) {
            clearTimeout(closeTimer);
            closeTimer = null;
        }
        lastFocus = document.activeElement;
        overlay.classList.remove("is-closing", "is-open");
        overlay.hidden = false;
        void overlay.offsetWidth;
        syncTriggerAttrs(true);
        requestAnimationFrame(() => {
            overlay.classList.add("is-open");
        });
        input.value = "";
        statusEl.textContent = items.length > 0 ? "" : "indexing routes...";
        ensureIndex().then(() => {
            if (!overlay.hidden) {
                renderResults(input.value);
            }
        });
        if (items.length > 0) {
            renderResults("");
        }
        input.focus();
    }

    function closeSpotlight(opts) {
        const restoreFocus = !opts || opts.restoreFocus !== false;
        if (overlay.hidden || overlay.classList.contains("is-closing")) return;
        if (closeTimer) {
            clearTimeout(closeTimer);
            closeTimer = null;
        }
        overlay.classList.remove("is-open");
        overlay.classList.add("is-closing");
        syncTriggerAttrs(false);
        const finishHide = () => {
            closeTimer = null;
            if (overlay.classList.contains("is-closing") && !overlay.classList.contains("is-open")) {
                overlay.classList.remove("is-closing");
                overlay.hidden = true;
            }
        };
        closeTimer = setTimeout(finishHide, 280);
        if (restoreFocus) {
            const target = document.getElementById("term-search-btn") || lastFocus;
            if (target && typeof target.focus === "function") {
                target.focus();
            }
        }
    }

    document.addEventListener("click", (e) => {
        const trigger = e.target.closest("#term-search-btn");
        if (trigger) {
            e.preventDefault();
            if (overlay.hidden || !overlay.classList.contains("is-open")) {
                openSpotlight();
            } else {
                closeSpotlight();
            }
        }
    });

    document.addEventListener("pointerenter", (e) => {
        if (e.target && e.target.closest && e.target.closest("#term-search-btn")) {
            ensureIndex();
        }
    }, true);

    if (backdrop) {
        backdrop.addEventListener("click", () => closeSpotlight({ restoreFocus: false }));
    }
    if (closeBtn) {
        closeBtn.addEventListener("click", () => closeSpotlight());
    }

    input.addEventListener("input", () => {
        renderResults(input.value);
    });

    input.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown") {
            e.preventDefault();
            if (renderedItems.length > 0) {
                activeIdx = (activeIdx + 1) % renderedItems.length;
                updateActiveRow();
            }
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            if (renderedItems.length > 0) {
                activeIdx = (activeIdx - 1 + renderedItems.length) % renderedItems.length;
                updateActiveRow();
            }
        } else if (e.key === "Enter") {
            e.preventDefault();
            const chosen = renderedItems[activeIdx];
            if (chosen) {
                navigateToEntry(chosen);
            } else if (input.value.trim()) {
                navigateToEntry({ url: sanitizeRoute(input.value) });
            }
        } else if (e.key === "Escape") {
            e.preventDefault();
            closeSpotlight();
        }
    });

    document.addEventListener("keydown", (e) => {
        const keyLower = (e.key || "").toLowerCase();
        if ((e.ctrlKey || e.metaKey) && keyLower === "k") {
            e.preventDefault();
            if (overlay.hidden || !overlay.classList.contains("is-open")) {
                openSpotlight();
            } else {
                closeSpotlight();
            }
            return;
        }
        if (e.key === "Escape" && !overlay.hidden && overlay.classList.contains("is-open")) {
            e.preventDefault();
            closeSpotlight();
            return;
        }
        if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && (overlay.hidden || !overlay.classList.contains("is-open"))) {
            const t = e.target;
            const inEditable = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
            if (!inEditable) {
                e.preventDefault();
                openSpotlight();
            }
        }
    });

    window.bsodHooks = window.bsodHooks || {};
    window.bsodHooks.spotlightSync = () => syncTriggerAttrs(!overlay.hidden && overlay.classList.contains("is-open"));
    syncTriggerAttrs(false);
})();
