(function () {
    if (window.matchMedia && window.matchMedia("(hover: none), (pointer: coarse)").matches) {
        return;
    }

    const engine = window.bsodGraphEngine;

    const IGNORE_SELECTOR = [
        ".nav-link",
        ".navbar-brand",
        ".toc",
        ".anchor",
        ".lg-slide",
        ".mv-media-box",
        ".mv-stage",
        ".b-media-wrapper",
        ".asc-card",
        ".timeline-entry-link",
        ".venture-container",
        ".spotlight-item",
        ".lp-card",
        ".nf-qr-box",
        "[download]",
        "[data-no-preview]"
    ].join(", ");

    let graphPromise = null;
    let indexCache = null;

    function normalizePath(rawUrl) {
        try {
            const u = new URL(rawUrl, window.location.href);
            if (u.origin !== window.location.origin) return null;
            if (u.pathname === "/pages/tags.html" && u.hash) {
                return `/pages/tags.html${u.hash}`;
            }
            if (!u.pathname || u.pathname === "/graph.html") return u.pathname;
            return u.pathname;
        } catch (_) {
            return null;
        }
    }

    function loadGraphIndex() {
        if (indexCache) return Promise.resolve(indexCache);
        if (!graphPromise) {
            const loadGraph = typeof window.bsodGetGraphData === "function"
                ? window.bsodGetGraphData
                : () => fetch("/assets/data/graph.json").then((res) => (res.ok ? res.json() : null));
            graphPromise = loadGraph()
                .then((data) => {
                    if (!data || !Array.isArray(data.nodes)) return null;
                    const byId = new Map();
                    const byUrl = new Map();
                    const rawDegrees = new Map();
                    data.nodes.forEach((n) => {
                        if (!n || !n.id) return;
                        byId.set(n.id, n);
                        rawDegrees.set(n.id, 0);
                        if (n.url && n.group !== "attachment" && !byUrl.has(n.url)) {
                            byUrl.set(n.url, n);
                        }
                    });

                    const neighbors = new Map();
                    data.nodes.forEach((n) => {
                        if (n && n.id) neighbors.set(n.id, new Set());
                    });

                    const allLinks = [];
                    const seenLinks = new Set();
                    (data.links || []).forEach((l) => {
                        if (!l || !l.source || !l.target || l.source === l.target) return;
                        if (!byId.has(l.source) || !byId.has(l.target)) return;
                        const key = l.source < l.target ? `${l.source}|${l.target}` : `${l.target}|${l.source}`;
                        if (seenLinks.has(key)) return;
                        seenLinks.add(key);
                        allLinks.push({ source: l.source, target: l.target });
                        neighbors.get(l.source).add(l.target);
                        neighbors.get(l.target).add(l.source);
                        rawDegrees.set(l.source, (rawDegrees.get(l.source) || 0) + 1);
                        rawDegrees.set(l.target, (rawDegrees.get(l.target) || 0) + 1);
                    });

                    indexCache = { byId, byUrl, neighbors, allLinks, rawDegrees };
                    return indexCache;
                })
                .catch(() => {
                    graphPromise = null;
                    return null;
                });
        }
        return graphPromise;
    }

    function navigateToNode(url) {
        if (typeof url !== "string" || !url.startsWith("/")) return;
        hideCardImmediate();
        if (typeof window.bsodNavigate === "function") {
            window.bsodNavigate(url, { push: true });
        } else {
            window.location.href = url;
        }
    }

    // Build singleton popover card: original interactive force-directed canvas graph + cover image only
    const card = document.createElement("aside");
    card.id = "lp-card";
    card.className = "lp-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "Interactive graph preview");
    card.hidden = true;

    const graphWrap = document.createElement("div");
    graphWrap.className = "lp-graph-wrap";

    const canvas = document.createElement("canvas");
    canvas.className = "lp-canvas";
    canvas.setAttribute("aria-label", "Local graph canvas");
    graphWrap.appendChild(canvas);

    const coverLink = document.createElement("a");
    coverLink.className = "lp-cover-link";
    coverLink.hidden = true;
    const coverLayers = [0, 1].map(() => {
        const img = document.createElement("img");
        img.className = "lp-cover";
        img.alt = "";
        img.decoding = "async";
        coverLink.appendChild(img);
        return img;
    });
    let activeLayerIdx = 0;
    let coverLoadSeq = 0;
    let coverDisplayedSrc = "";
    let coverCleanTimer = null;
    coverLink.addEventListener("click", (e) => {
        const href = coverLink.getAttribute("href");
        if (href) {
            e.preventDefault();
            navigateToNode(href);
        }
    });

    card.appendChild(graphWrap);
    card.appendChild(coverLink);
    document.body.appendChild(card);

    const ctx = canvas.getContext("2d");
    const WIDTH = 304;
    const HEIGHT = 186;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    let nodes = [];
    let links = [];
    let neighborsMap = new Map();
    let rootNodeData = null;
    let currentCoverNode = null;
    let currentFallbackNode = null;

    let panX = 0;
    let panY = 0;
    let zoom = 1;
    let alpha = 0;

    let hoveredNode = null;
    let draggedNode = null;
    let isPanning = false;
    let pointerDownPos = null;
    let didDrag = false;
    let lastPan = null;
    let lastFrameTime = performance.now();
    let rafId = null;

    let themeColors = {};
    function readThemeColors() {
        themeColors = engine.readThemeColors();
    }

    const themeObs = new MutationObserver(() => {
        readThemeColors();
        if (rootNodeData && themeColors.groups) {
            const accent = themeColors.groups[rootNodeData.group] || themeColors.link;
            card.style.setProperty("--lp-accent", accent);
        }
        if (!card.hidden && currentCoverNode && typeof currentCoverNode.img === "string" && currentCoverNode.img.startsWith("procedural:")) {
            updateCover(currentCoverNode, currentFallbackNode, true);
        }
    });
    themeObs.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme"]
    });

    function setupCanvas() {
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(WIDTH * dpr);
        canvas.height = Math.round(HEIGHT * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function screenToWorld(sx, sy) {
        return engine.screenToWorld(sx, sy, { width: WIDTH, height: HEIGHT, zoom, panX, panY });
    }

    function getCanvasPos(e) {
        return engine.getCanvasPos(e, canvas, WIDTH, HEIGHT);
    }

    function findNodeAt(sx, sy) {
        return engine.findNodeAt(sx, sy, {
            nodes,
            width: WIDTH,
            height: HEIGHT,
            zoom,
            panX,
            panY,
            hitPadMin: 5,
            hitPadScale: 8
        });
    }

    function stepPhysics() {
        alpha = engine.stepPhysics({
            nodes,
            links,
            alpha,
            draggedNode,
            repulsion: 1450,
            distSqPad: 28,
            minSepPad: 10,
            overlapK: 0.14,
            springLen: nodes.length > 12 ? 52 : 44,
            springK: 0.028,
            damping: 0.8,
            alphaDecay: 0.978,
            minAlpha: 0.002
        });
    }

    function fitView() {
        const next = engine.fitView(nodes, {
            width: WIDTH,
            height: HEIGHT,
            padX: 68,
            padY: 46,
            minSpan: 64,
            minZoom: 0.35,
            maxZoom: 1.5,
            fillRatio: 0.9
        });
        if (!next) return;
        zoom = next.zoom;
        panX = next.panX;
        panY = next.panY;
    }

    function draw(dt) {
        const activeNode = hoveredNode || draggedNode;
        const activeNeighbors = activeNode ? (neighborsMap.get(activeNode.id) || new Set()) : null;
        engine.drawGraph({
            ctx,
            dt,
            width: WIDTH,
            height: HEIGHT,
            zoom,
            panX,
            panY,
            nodes,
            links,
            activeNode,
            activeNeighbors,
            themeColors,
            baseEdgeAlpha: 0.52,
            activeEdgeAlpha: 0.92,
            activeEdgeWidth: 1.7,
            dimEdgeAlpha: 0.14,
            dimNodeAlpha: 0.2,
            neighborScale: 1.12,
            centerHighlight: true,
            fontBase: 10.5,
            fontMaxZoom: 1.25,
            idleLabelTarget: () => (!activeNode && (nodes.length <= 9 || zoom >= 0.95)
                ? Math.min(0.78, Math.max(0.32, (zoom - 0.35) * 0.9))
                : 0),
            labelOffset: 3.5,
            maxLabelLen: 20
        });
    }

    function loop(now) {
        if (card.hidden) {
            rafId = null;
            return;
        }
        const ts = typeof now === "number" ? now : performance.now();
        const dt = Math.min(0.05, Math.max(0.001, (ts - lastFrameTime) / 1000));
        lastFrameTime = ts;
        stepPhysics();
        draw(dt);
        rafId = requestAnimationFrame(loop);
    }

    function startLoop() {
        if (rafId !== null) return;
        lastFrameTime = performance.now();
        rafId = requestAnimationFrame(loop);
    }

    function stopLoop() {
        if (rafId !== null) {
            cancelAnimationFrame(rafId);
            rafId = null;
        }
    }

    function applyFocusHint(img, chosen) {
        if (chosen && typeof chosen.img === "string" && chosen.img.startsWith("procedural:")) {
            img.dataset.focus = "50% 50%";
            img.dataset.focusLock = "1";
            delete img.dataset.focusAr;
            delete img.dataset.focusSrc;
            img.style.objectPosition = "50% 50%";
            return;
        }
        delete img.dataset.focusLock;
        const explicitFocus = chosen.coverPosition || chosen.focus || "";
        if (explicitFocus) {
            img.dataset.focus = explicitFocus;
        } else {
            delete img.dataset.focus;
        }
        delete img.dataset.focusAr;
        delete img.dataset.focusSrc;
        img.style.objectPosition = explicitFocus || "50% 25%";
    }

    function resolveNodeCoverSrc(chosen) {
        if (!chosen || typeof chosen.img !== "string" || !chosen.img) return "";
        if (chosen.img.startsWith("procedural:")) {
            if (window.bsodPageBanners && typeof window.bsodPageBanners.toDataUri === "function") {
                return window.bsodPageBanners.toDataUri(chosen);
            }
            if (window.bsodArchiveBanner && typeof window.bsodArchiveBanner.toDataUri === "function") {
                return window.bsodArchiveBanner.toDataUri(chosen);
            }
            return "";
        }
        return chosen.img;
    }

    function syncCoverFocus() {
        if (typeof window.bsodAutoFocusCovers === "function") {
            window.bsodAutoFocusCovers(card, ".lp-cover:not([data-focus-lock])");
        }
    }

    function resetCoverState() {
        coverLoadSeq += 1;
        if (coverCleanTimer !== null) {
            clearTimeout(coverCleanTimer);
            coverCleanTimer = null;
        }
        coverDisplayedSrc = "";
        currentCoverNode = null;
        currentFallbackNode = null;
        coverLink.hidden = true;
        coverLink.removeAttribute("href");
        coverLayers.forEach((img) => {
            img.classList.remove("is-active", "is-prev");
            delete img.dataset.focus;
            delete img.dataset.focusLock;
            delete img.dataset.focusAr;
            delete img.dataset.focusSrc;
            img.style.objectPosition = "";
            img.alt = "";
            img.removeAttribute("src");
        });
    }

    function updateCover(targetNode, fallbackNode, instant) {
        const chosen = (targetNode && targetNode.img) ? targetNode : fallbackNode;
        const nextSrc = resolveNodeCoverSrc(chosen);
        if (!chosen || !nextSrc) {
            resetCoverState();
            return;
        }
        currentCoverNode = chosen;
        currentFallbackNode = fallbackNode;

        if (typeof chosen.url === "string" && chosen.url.startsWith("/")) {
            coverLink.href = chosen.url;
        } else {
            coverLink.removeAttribute("href");
        }

        const curImg = coverLayers[activeLayerIdx];
        const nextIdx = activeLayerIdx === 0 ? 1 : 0;
        const nextImg = coverLayers[nextIdx];

        if (coverDisplayedSrc === nextSrc && !coverLink.hidden && curImg.classList.contains("is-active")) {
            syncCoverFocus();
            return;
        }

        const seq = ++coverLoadSeq;
        if (instant || !coverDisplayedSrc || coverLink.hidden) {
            if (coverCleanTimer !== null) {
                clearTimeout(coverCleanTimer);
                coverCleanTimer = null;
            }
            nextImg.classList.remove("is-active", "is-prev");
            nextImg.removeAttribute("src");
            applyFocusHint(curImg, chosen);
            curImg.alt = chosen.label || "";
            if (curImg.getAttribute("src") !== nextSrc) {
                curImg.src = nextSrc;
            }
            curImg.classList.remove("is-prev");
            curImg.classList.add("is-active");
            coverDisplayedSrc = nextSrc;
            coverLink.hidden = false;
            syncCoverFocus();
            return;
        }

        coverLink.hidden = false;
        nextImg.classList.remove("is-active", "is-prev");
        applyFocusHint(nextImg, chosen);
        nextImg.alt = chosen.label || "";

        const commitCrossfade = () => {
            if (seq !== coverLoadSeq || card.hidden) return;
            syncCoverFocus();
            curImg.classList.remove("is-active");
            curImg.classList.add("is-prev");
            void nextImg.offsetWidth;
            requestAnimationFrame(() => {
                if (seq !== coverLoadSeq || card.hidden) return;
                syncCoverFocus();
                nextImg.classList.add("is-active");
                activeLayerIdx = nextIdx;
                coverDisplayedSrc = nextSrc;
                if (coverCleanTimer !== null) clearTimeout(coverCleanTimer);
                coverCleanTimer = setTimeout(() => {
                    coverCleanTimer = null;
                    if (activeLayerIdx === nextIdx) {
                        curImg.classList.remove("is-prev", "is-active");
                    }
                }, 300);
            });
        };

        nextImg.src = nextSrc;
        if (nextImg.complete && nextImg.naturalWidth > 0) {
            commitCrossfade();
        } else {
            nextImg.addEventListener("load", () => {
                if (typeof nextImg.decode === "function") {
                    nextImg.decode().catch(() => {}).finally(commitCrossfade);
                } else {
                    commitCrossfade();
                }
            }, { once: true });
        }
    }

    function buildSubgraph(rootNode, index) {
        const neighborIds = Array.from(index.neighbors.get(rootNode.id) || []);
        const subIds = new Set([rootNode.id, ...neighborIds]);

        const subNodes = [];
        let maxDeg = 1;
        subIds.forEach((id) => {
            const d = index.rawDegrees.get(id) || 1;
            if (d > maxDeg) maxDeg = d;
        });

        Array.from(subIds).forEach((id, i) => {
            const raw = index.byId.get(id);
            if (!raw) return;
            const isCenter = id === rootNode.id;
            const deg = index.rawDegrees.get(id) || 0;
            const ratio = Math.min(1, deg / maxDeg);
            const radius = isCenter ? 8.2 : (3.8 + Math.pow(ratio, 0.72) * 5.2);
            const angle = i * 2.3999632;
            const dist = isCenter ? 0 : 18 + 18 * Math.sqrt(i);

            subNodes.push({
                ...raw,
                isCenter,
                degree: deg,
                radius,
                x: Math.cos(angle) * dist,
                y: Math.sin(angle) * dist,
                vx: 0,
                vy: 0,
                animAlpha: 0.95,
                animScale: 1,
                animStroke: isCenter ? 0.95 : 0,
                animLabel: isCenter ? 1 : 0
            });
        });

        const subMap = new Map(subNodes.map((n) => [n.id, n]));
        const subNeighbors = new Map(subNodes.map((n) => [n.id, new Set()]));
        const subLinks = [];

        index.allLinks.forEach((l) => {
            const s = subMap.get(l.source);
            const t = subMap.get(l.target);
            if (!s || !t) return;
            subLinks.push({
                source: s,
                target: t,
                animAlpha: 0.52,
                animWidth: 1,
                animAccent: 0
            });
            subNeighbors.get(s.id).add(t.id);
            subNeighbors.get(t.id).add(s.id);
        });

        nodes = subNodes;
        links = subLinks;
        neighborsMap = subNeighbors;
        hoveredNode = null;
        draggedNode = null;
        isPanning = false;
        alpha = 1;

        for (let s = 0; s < 55; s++) stepPhysics();
        alpha = 0.12;
        fitView();
    }

    canvas.addEventListener("mousedown", (e) => {
        if (e.button !== 0) return;
        const pos = getCanvasPos(e);
        pointerDownPos = pos;
        didDrag = false;
        const hit = findNodeAt(pos.x, pos.y);
        if (hit) {
            draggedNode = hit;
            alpha = Math.max(alpha, 0.45);
            canvas.classList.add("is-dragging");
        } else {
            isPanning = true;
            lastPan = pos;
            canvas.classList.add("is-dragging");
        }
    });

    canvas.addEventListener("mouseleave", () => {
        if (hoveredNode) {
            hoveredNode = null;
            canvas.classList.remove("is-hovering");
            updateCover(rootNodeData, rootNodeData);
        }
    });

    window.addEventListener("mousemove", (e) => {
        if (card.hidden) return;
        if (!draggedNode && !isPanning && e.target !== canvas) return;
        const pos = getCanvasPos(e);
        if (pointerDownPos) {
            const dist = Math.hypot(pos.x - pointerDownPos.x, pos.y - pointerDownPos.y);
            if (dist > 4) didDrag = true;
        }

        if (draggedNode) {
            const w = screenToWorld(pos.x, pos.y);
            draggedNode.x = w.x;
            draggedNode.y = w.y;
            alpha = Math.max(alpha, 0.4);
            return;
        }

        if (isPanning && lastPan) {
            panX += (pos.x - lastPan.x) / zoom;
            panY += (pos.y - lastPan.y) / zoom;
            lastPan = pos;
            return;
        }

        const hit = findNodeAt(pos.x, pos.y);
        if (hit !== hoveredNode) {
            hoveredNode = hit;
            canvas.classList.toggle("is-hovering", Boolean(hit));
            updateCover(hit || rootNodeData, rootNodeData);
        }
    });

    window.addEventListener("mouseup", () => {
        if (pointerDownPos && !didDrag) {
            const hit = findNodeAt(pointerDownPos.x, pointerDownPos.y);
            if (hit && hit.url) {
                navigateToNode(hit.url);
            }
        }
        draggedNode = null;
        isPanning = false;
        lastPan = null;
        pointerDownPos = null;
        canvas.classList.remove("is-dragging");
    });

    canvas.addEventListener("wheel", (e) => {
        e.preventDefault();
        const pos = getCanvasPos(e);
        const before = screenToWorld(pos.x, pos.y);
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        zoom = Math.max(0.28, Math.min(3.0, zoom * factor));
        const after = screenToWorld(pos.x, pos.y);
        panX += after.x - before.x;
        panY += after.y - before.y;
    }, { passive: false });

    let activeLink = null;
    let openTimer = null;
    let closeTimer = null;
    let hideTransTimer = null;
    let renderToken = 0;

    function clearTimers() {
        if (openTimer !== null) {
            clearTimeout(openTimer);
            openTimer = null;
        }
        if (closeTimer !== null) {
            clearTimeout(closeTimer);
            closeTimer = null;
        }
        if (hideTransTimer !== null) {
            clearTimeout(hideTransTimer);
            hideTransTimer = null;
        }
    }

    function hideCardImmediate() {
        clearTimers();
        activeLink = null;
        draggedNode = null;
        isPanning = false;
        pointerDownPos = null;
        hoveredNode = null;
        renderToken += 1;
        card.classList.remove("is-open");
        if (!card.hidden) {
            hideTransTimer = setTimeout(() => {
                hideTransTimer = null;
                if (!card.classList.contains("is-open")) {
                    card.hidden = true;
                    stopLoop();
                }
            }, 180);
        } else {
            stopLoop();
        }
    }

    function scheduleClose() {
        if (openTimer !== null) {
            clearTimeout(openTimer);
            openTimer = null;
        }
        if (closeTimer !== null) clearTimeout(closeTimer);
        closeTimer = setTimeout(() => {
            closeTimer = null;
            hideCardImmediate();
        }, 180);
    }

    function positionCard(anchorRect) {
        const vw = document.documentElement.clientWidth || window.innerWidth;
        const vh = document.documentElement.clientHeight || window.innerHeight;
        const cardW = card.offsetWidth || WIDTH;
        const cardH = card.offsetHeight || HEIGHT;
        const gap = 8;
        const margin = 12;

        let left = anchorRect.left + anchorRect.width / 2 - cardW / 2;
        left = Math.max(margin, Math.min(vw - cardW - margin, left));

        const spaceBelow = vh - anchorRect.bottom;
        const spaceAbove = anchorRect.top;
        let top;
        if (spaceBelow >= cardH + gap + margin || spaceBelow >= spaceAbove) {
            top = Math.min(vh - cardH - margin, anchorRect.bottom + gap);
            card.style.setProperty("--lp-origin", "top center");
        } else {
            top = Math.max(margin, anchorRect.top - cardH - gap);
            card.style.setProperty("--lp-origin", "bottom center");
        }

        card.style.left = `${Math.round(left)}px`;
        card.style.top = `${Math.round(top)}px`;
    }

    function showForLink(linkEl, index) {
        if (!linkEl || !document.contains(linkEl)) return;
        const norm = normalizePath(linkEl.href);
        if (!norm) return;
        const node = index.byUrl.get(norm);
        if (!node) return;

        readThemeColors();
        setupCanvas();
        rootNodeData = node;

        const accent = (themeColors.groups && themeColors.groups[node.group]) || themeColors.link || "#9a63ff";
        card.style.setProperty("--lp-accent", accent);

        buildSubgraph(node, index);
        updateCover(node, node, true);

        if (hideTransTimer !== null) {
            clearTimeout(hideTransTimer);
            hideTransTimer = null;
        }
        card.hidden = false;
        syncCoverFocus();
        draw(0.016);
        startLoop();
        positionCard(linkEl.getBoundingClientRect());
        requestAnimationFrame(() => {
            if (!card.hidden) {
                card.classList.add("is-open");
            }
        });
    }

    function isPageEnabled() {
        return document.documentElement.getAttribute("data-link-preview") !== "false";
    }

    function getEligibleLink(target) {
        if (!isPageEnabled()) return null;
        if (!(target instanceof Element)) return null;
        const link = target.closest("a[href]");
        if (!link) return null;
        if (link.closest(IGNORE_SELECTOR)) return null;
        if (!link.closest(".page-body, .post-body, .post-tags-bar, .post-backlinks, .post-nav-wrap, .sn-child, .nf-bsod-routes, .nf-bsod-meta")) {
            return null;
        }
        const rawHref = link.getAttribute("href") || "";
        if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("mailto:") || rawHref.startsWith("tel:") || rawHref.startsWith("javascript:")) {
            return null;
        }
        const norm = normalizePath(link.href);
        if (!norm) return null;
        const curNorm = normalizePath(window.location.href);
        if (norm === curNorm) return null;
        return link;
    }

    function handleActivate(link) {
        if (!isPageEnabled()) {
            hideCardImmediate();
            return;
        }
        if (!link) return;
        if (closeTimer !== null) {
            clearTimeout(closeTimer);
            closeTimer = null;
        }
        if (activeLink === link && card.classList.contains("is-open")) return;
        activeLink = link;
        if (openTimer !== null) clearTimeout(openTimer);
        const token = ++renderToken;
        openTimer = setTimeout(() => {
            openTimer = null;
            loadGraphIndex().then((index) => {
                if (!index || token !== renderToken || activeLink !== link) return;
                showForLink(link, index);
            });
        }, 150);
    }

    document.addEventListener("pointerover", (e) => {
        if (card.contains(e.target)) {
            if (closeTimer !== null) {
                clearTimeout(closeTimer);
                closeTimer = null;
            }
            return;
        }
        const link = getEligibleLink(e.target);
        if (link) {
            handleActivate(link);
        }
    });

    document.addEventListener("pointerout", (e) => {
        if (draggedNode || isPanning) return;
        const related = e.relatedTarget;
        if (related instanceof Element && (card.contains(related) || (activeLink && activeLink.contains(related)))) {
            return;
        }
        if (e.target instanceof Element && (card.contains(e.target) || (activeLink && activeLink.contains(e.target)))) {
            scheduleClose();
        }
    });

    document.addEventListener("focusin", (e) => {
        if (e.target instanceof Element && e.target.matches(":focus-visible")) {
            const link = getEligibleLink(e.target);
            if (link) handleActivate(link);
        }
    });

    document.addEventListener("focusout", (e) => {
        const next = e.relatedTarget;
        if (next instanceof Element && card.contains(next)) return;
        if (activeLink) scheduleClose();
    });

    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !card.hidden) {
            hideCardImmediate();
        }
    });

    document.addEventListener("click", (e) => {
        if (e.target instanceof Element && !card.contains(e.target) && !card.hidden) {
            hideCardImmediate();
        }
    });

    window.addEventListener("scroll", () => {
        if (!card.hidden && !draggedNode && !isPanning) hideCardImmediate();
    }, { passive: true });

    window.bsodHooks = window.bsodHooks || {};
    window.bsodHooks.linkPreviewHide = hideCardImmediate;
})();
