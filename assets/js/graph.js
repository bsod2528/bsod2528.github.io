(function () {
    let activeGraphCleanup = null;

    function initGraph(signal) {
    if (typeof activeGraphCleanup === "function") {
        activeGraphCleanup();
        activeGraphCleanup = null;
    }
    const activeSignal = signal || window.bsodCurrentSignal;
    const canvas = document.getElementById("obsidian-graph-canvas");
    if (!canvas) return;
    let disposed = false;
    let rafId = null;

    const ctx = canvas.getContext("2d");
    const container = document.getElementById("graph-container");
    const searchInput = document.getElementById("graph-search");
    const showTagsCb = document.getElementById("graph-show-tags");
    const showAttachmentsCb = document.getElementById("graph-show-attachments");
    const showLabelsCb = document.getElementById("graph-show-labels");
    const resetViewBtn = document.getElementById("graph-reset-view");
    const reheatBtn = document.getElementById("graph-reheat");
    const expandBtn = document.getElementById("graph-expand");
    const zoomInBtn = document.getElementById("graph-zoom-in");
    const zoomOutBtn = document.getElementById("graph-zoom-out");
    const legendEl = document.getElementById("graph-legend");
    const statsEl = document.getElementById("graph-stats");
    const inspectorEl = document.getElementById("graph-inspector");
    const inspTitle = document.getElementById("graph-insp-title");
    const inspMeta = document.getElementById("graph-insp-meta");
    const inspNeighbors = document.getElementById("graph-insp-neighbors");
    const inspOpen = document.getElementById("graph-insp-open");
    const inspClose = document.getElementById("graph-insp-close");

    const engine = window.bsodGraphEngine;
    const GROUP_META = engine.GROUP_META;

    let nodes = [];
    let links = [];
    let nodeMap = new Map();
    let neighborsMap = new Map();
    const hiddenGroups = new Set();

    let width = 600;
    let height = 520;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let panX = 0;
    let panY = 0;
    let zoom = 1;
    let alpha = 1;

    let hoveredNode = null;
    let selectedNode = null;
    let draggedNode = null;
    let isPanning = false;
    let pointerDownPos = null;
    let didDrag = false;
    let lastPan = null;
    let searchQuery = "";
    let themeColors = {};
    let lastFrameTime = performance.now();
    let inspCloseTimer = null;

    function readThemeColors() {
        themeColors = engine.readThemeColors();
    }

    function resizeCanvas() {
        const rect = canvas.parentElement.getBoundingClientRect();
        width = Math.max(240, rect.width);
        height = Math.max(240, rect.height);
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function screenToWorld(sx, sy) {
        return engine.screenToWorld(sx, sy, { width, height, zoom, panX, panY });
    }

    function isNodeVisible(n) {
        if (!showTagsCb.checked && n.group === "tag") return false;
        if (showAttachmentsCb && !showAttachmentsCb.checked && n.group === "attachment") return false;
        if (hiddenGroups.has(n.group)) return false;
        return true;
    }

    function matchesSearch(n) {
        if (!searchQuery) return true;
        return (
            n.label.toLowerCase().includes(searchQuery) ||
            n.group.toLowerCase().includes(searchQuery) ||
            (n.kind && n.kind.toLowerCase().includes(searchQuery)) ||
            (n.desc && n.desc.toLowerCase().includes(searchQuery))
        );
    }

    function updateNodeRadii() {
        const visible = nodes.filter(isNodeVisible);
        const visSet = new Set(visible.map((n) => n.id));
        const visDeg = new Map();
        visible.forEach((n) => visDeg.set(n.id, 0));

        for (let i = 0; i < links.length; i++) {
            const l = links[i];
            if (!visSet.has(l.source.id) || !visSet.has(l.target.id)) continue;
            visDeg.set(l.source.id, (visDeg.get(l.source.id) || 0) + 1);
            visDeg.set(l.target.id, (visDeg.get(l.target.id) || 0) + 1);
        }

        let maxDegree = 1;
        visDeg.forEach((d) => {
            if (d > maxDegree) maxDegree = d;
        });

        const minR = 3.6;
        const maxR = Math.min(34, 18 + Math.sqrt(maxDegree) * 1.8);
        const span = maxR - minR;

        nodes.forEach((n) => {
            const deg = visSet.has(n.id) ? (visDeg.get(n.id) || 0) : n.baseDegree;
            n.degree = deg;
            const ratio = Math.min(1, deg / maxDegree);
            n.radius = minR + Math.pow(ratio, 0.72) * span;
        });
    }

    function scatterNodes() {
        nodes.forEach((n, i) => {
            const angle = i * 2.3999632;
            const radius = 22 + 22 * Math.sqrt(i);
            n.x = Math.cos(angle) * radius;
            n.y = Math.sin(angle) * radius;
            n.vx = 0;
            n.vy = 0;
        });
        alpha = 1;
    }

    function fitView() {
        const next = engine.fitView(nodes, {
            width,
            height,
            isNodeVisible,
            padX: 70,
            padY: 70,
            minSpan: 80,
            minZoom: 0.28,
            maxZoom: 1.6,
            fillRatio: 0.92,
        });
        if (!next) return;
        zoom = next.zoom;
        panX = next.panX;
        panY = next.panY;
    }

    function buildLegend() {
        legendEl.innerHTML = Object.entries(GROUP_META)
            .map(([key, info]) => {
                const count = nodes.filter((n) => n.group === key).length;
                const color = themeColors.groups[key];
                const muted =
                    hiddenGroups.has(key) ||
                    (key === "tag" && !showTagsCb.checked) ||
                    (key === "attachment" && showAttachmentsCb && !showAttachmentsCb.checked)
                        ? " is-muted"
                        : "";
                return `<button type="button" class="graph-legend-item${muted}" data-group="${key}">
                    <span class="graph-dot" style="background-color: ${color};"></span>
                    <span>${info.label} (${count})</span>
                </button>`;
            })
            .join("");

        legendEl.querySelectorAll(".graph-legend-item").forEach((btn) => {
            btn.addEventListener("click", () => {
                const g = btn.dataset.group;
                if (g === "tag" && !showTagsCb.checked) {
                    showTagsCb.checked = true;
                    hiddenGroups.delete("tag");
                } else if (g === "attachment" && showAttachmentsCb && !showAttachmentsCb.checked) {
                    showAttachmentsCb.checked = true;
                    hiddenGroups.delete("attachment");
                } else if (hiddenGroups.has(g)) {
                    hiddenGroups.delete(g);
                } else {
                    hiddenGroups.add(g);
                    if (g === "tag") showTagsCb.checked = false;
                    if (g === "attachment" && showAttachmentsCb) showAttachmentsCb.checked = false;
                }
                if (selectedNode && !isNodeVisible(selectedNode)) {
                    closeInspector();
                }
                updateNodeRadii();
                alpha = Math.max(alpha, 0.25);
                updateLegendStates();
                updateStats();
            });
        });
    }

    function updateLegendStates() {
        legendEl.querySelectorAll(".graph-legend-item").forEach((btn) => {
            const g = btn.dataset.group;
            const muted =
                hiddenGroups.has(g) ||
                (g === "tag" && !showTagsCb.checked) ||
                (g === "attachment" && showAttachmentsCb && !showAttachmentsCb.checked);
            btn.classList.toggle("is-muted", muted);
        });
    }

    function updateStats() {
        const visNodes = nodes.filter(isNodeVisible);
        const visSet = new Set(visNodes.map((n) => n.id));
        const visLinks = links.filter(
            (l) => visSet.has(l.source.id) && visSet.has(l.target.id),
        );
        statsEl.textContent = `${visNodes.length} nodes · ${visLinks.length} links`;
    }

    function openInspector(node) {
        if (inspCloseTimer) {
            clearTimeout(inspCloseTimer);
            inspCloseTimer = null;
        }
        const wasHidden = inspectorEl.hidden;
        selectedNode = node;
        inspTitle.textContent = node.label;
        const nIds = Array.from(neighborsMap.get(node.id) || []);
        const neighborNodes = nIds
            .map((id) => nodeMap.get(id))
            .filter((n) => n && isNodeVisible(n));

        const parts = [GROUP_META[node.group]?.label || node.group];
        if (node.kind) parts.push(node.kind);
        if (node.protected) parts.push("R2");
        if (node.date) parts.push(node.date);
        parts.push(`${neighborNodes.length} connections`);
        inspMeta.textContent = parts.join(" · ");

        inspNeighbors.textContent = "";
        neighborNodes.slice(0, 18).forEach((n) => {
            const chip = document.createElement("button");
            chip.type = "button";
            chip.className = "graph-insp-chip";
            chip.dataset.id = encodeURIComponent(n.id);
            chip.textContent = n.label;
            inspNeighbors.appendChild(chip);
        });

        inspNeighbors.querySelectorAll(".graph-insp-chip").forEach((chip) => {
            chip.addEventListener("click", () => {
                const target = nodeMap.get(decodeURIComponent(chip.dataset.id));
                if (!target) return;
                panX = -target.x;
                panY = -target.y;
                openInspector(target);
            });
        });

        inspOpen.href = node.url;
        inspOpen.textContent = node.group === "attachment" ? "Open Source →" : "Open Page →";
        inspectorEl.classList.remove("is-closing");
        inspectorEl.hidden = false;
        if (wasHidden) {
            inspectorEl.classList.remove("is-open");
            void inspectorEl.offsetWidth;
            requestAnimationFrame(() => {
                inspectorEl.classList.add("is-open");
            });
        } else {
            inspectorEl.classList.add("is-open");
        }
    }

    function closeInspector() {
        selectedNode = null;
        if (inspectorEl.hidden || inspectorEl.classList.contains("is-closing")) return;
        if (inspCloseTimer) {
            clearTimeout(inspCloseTimer);
            inspCloseTimer = null;
        }
        inspectorEl.classList.remove("is-open");
        inspectorEl.classList.add("is-closing");
        inspCloseTimer = setTimeout(() => {
            inspCloseTimer = null;
            if (inspectorEl.classList.contains("is-closing")) {
                inspectorEl.classList.remove("is-closing");
                inspectorEl.hidden = true;
            }
        }, 240);
    }

    function stepPhysics() {
        alpha = engine.stepPhysics({
            nodes,
            links,
            alpha,
            draggedNode,
            isNodeVisible,
            repulsion: 2400,
            distSqPad: 36,
            minSepPad: 12,
            overlapK: 0.12,
            springLen: 58,
            springK: 0.024,
            damping: 0.82,
            alphaDecay: 0.985,
            minAlpha: 0.002,
        });
    }

    function draw(dt) {
        const activeNode = hoveredNode || selectedNode;
        const activeNeighbors = activeNode
            ? neighborsMap.get(activeNode.id) || new Set()
            : null;
        engine.drawGraph({
            ctx,
            dt,
            width,
            height,
            zoom,
            panX,
            panY,
            nodes,
            links,
            activeNode,
            activeNeighbors,
            themeColors,
            isNodeVisible,
            hasSearch: searchQuery.length > 0,
            matchesSearch,
            showLabels: showLabelsCb.checked,
            baseEdgeAlpha: 0.45,
            activeEdgeAlpha: 0.88,
            activeEdgeWidth: 1.75,
            dimEdgeAlpha: 0.1,
            dimNodeAlpha: 0.16,
            neighborScale: 1.1,
            centerHighlight: false,
            fontBase: 11,
            fontMaxZoom: 1.2,
            labelOffset: 4,
            maxLabelLen: 0,
        });
    }

    function loop(now) {
        if (disposed) return;
        const ts = typeof now === "number" ? now : performance.now();
        const dt = Math.min(0.05, Math.max(0.001, (ts - lastFrameTime) / 1000));
        lastFrameTime = ts;
        stepPhysics();
        draw(dt);
        rafId = requestAnimationFrame(loop);
    }

    function findNodeAt(sx, sy) {
        return engine.findNodeAt(sx, sy, {
            nodes,
            width,
            height,
            zoom,
            panX,
            panY,
            isNodeVisible,
            hitPadMin: 6,
            hitPadScale: 10,
        });
    }

    function getCanvasPos(e) {
        return engine.getCanvasPos(e, canvas);
    }

    function onPointerDown(e) {
        const pos = getCanvasPos(e);
        pointerDownPos = pos;
        didDrag = false;
        const hit = findNodeAt(pos.x, pos.y);
        if (hit) {
            draggedNode = hit;
            alpha = Math.max(alpha, 0.35);
            canvas.classList.add("is-dragging");
        } else {
            isPanning = true;
            lastPan = pos;
            canvas.classList.add("is-dragging");
        }
    }

    function onPointerMove(e) {
        const pos = getCanvasPos(e);
        if (pointerDownPos) {
            const dist = Math.hypot(pos.x - pointerDownPos.x, pos.y - pointerDownPos.y);
            if (dist > 4) didDrag = true;
        }

        if (draggedNode) {
            const w = screenToWorld(pos.x, pos.y);
            draggedNode.x = w.x;
            draggedNode.y = w.y;
            alpha = Math.max(alpha, 0.35);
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
        }
    }

    function onPointerUp() {
        if (!didDrag && pointerDownPos) {
            const hit = findNodeAt(pointerDownPos.x, pointerDownPos.y);
            if (hit) {
                openInspector(hit);
            } else if (!isPanning || !didDrag) {
                closeInspector();
            }
        }
        draggedNode = null;
        isPanning = false;
        lastPan = null;
        pointerDownPos = null;
        canvas.classList.remove("is-dragging");
    }

    canvas.addEventListener("mousedown", onPointerDown);
    canvas.addEventListener("mouseleave", () => {
        if (hoveredNode) {
            hoveredNode = null;
            canvas.classList.remove("is-hovering");
        }
    });
    window.addEventListener("mousemove", onPointerMove, activeSignal ? { signal: activeSignal } : undefined);
    window.addEventListener("mouseup", onPointerUp, activeSignal ? { signal: activeSignal } : undefined);

    canvas.addEventListener(
        "touchstart",
        (e) => {
            if (e.touches.length === 1) {
                onPointerDown(e);
            }
        },
        { passive: true },
    );
    canvas.addEventListener(
        "touchmove",
        (e) => {
            if (e.touches.length === 1 && (draggedNode || isPanning)) {
                e.preventDefault();
                onPointerMove(e);
            }
        },
        { passive: false },
    );
    canvas.addEventListener("touchend", onPointerUp);

    canvas.addEventListener("dblclick", (e) => {
        const pos = getCanvasPos(e);
        const hit = findNodeAt(pos.x, pos.y);
        if (hit && hit.url) {
            if (typeof window.bsodNavigate === "function") {
                window.bsodNavigate(hit.url, { push: true });
            } else {
                window.location.href = hit.url;
            }
        }
    });

    canvas.addEventListener(
        "wheel",
        (e) => {
            e.preventDefault();
            const pos = getCanvasPos(e);
            const before = screenToWorld(pos.x, pos.y);
            const factor = e.deltaY < 0 ? 1.12 : 0.89;
            zoom = Math.max(0.22, Math.min(3.2, zoom * factor));
            const after = screenToWorld(pos.x, pos.y);
            panX += after.x - before.x;
            panY += after.y - before.y;
        },
        { passive: false },
    );

    searchInput.addEventListener("input", () => {
        searchQuery = searchInput.value.trim().toLowerCase();
    });

    showTagsCb.addEventListener("change", () => {
        if (showTagsCb.checked) hiddenGroups.delete("tag");
        else hiddenGroups.add("tag");
        if (selectedNode && !isNodeVisible(selectedNode)) closeInspector();
        updateNodeRadii();
        alpha = Math.max(alpha, 0.25);
        updateLegendStates();
        updateStats();
    });

    if (showAttachmentsCb) {
        showAttachmentsCb.addEventListener("change", () => {
            if (showAttachmentsCb.checked) hiddenGroups.delete("attachment");
            else hiddenGroups.add("attachment");
            if (selectedNode && !isNodeVisible(selectedNode)) closeInspector();
            updateNodeRadii();
            alpha = Math.max(alpha, 0.25);
            updateLegendStates();
            updateStats();
        });
    }

    resetViewBtn.addEventListener("click", fitView);
    reheatBtn.addEventListener("click", () => {
        scatterNodes();
        fitView();
    });

    zoomInBtn.addEventListener("click", () => {
        zoom = Math.min(3.2, zoom * 1.25);
    });
    zoomOutBtn.addEventListener("click", () => {
        zoom = Math.max(0.22, zoom * 0.8);
    });

    expandBtn.addEventListener("click", () => {
        const expanded = container.classList.toggle("is-expanded");
        expandBtn.classList.toggle("active", expanded);
        expandBtn.textContent = expanded ? "Collapse" : "Expand";
        resizeCanvas();
        fitView();
    });

    inspClose.addEventListener("click", closeInspector);

    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
            if (container.classList.contains("is-expanded")) {
                container.classList.remove("is-expanded");
                expandBtn.classList.remove("active");
                expandBtn.textContent = "Expand";
                resizeCanvas();
                fitView();
            } else {
                closeInspector();
            }
        }
    }, activeSignal ? { signal: activeSignal } : undefined);

    const themeObs = new MutationObserver(readThemeColors);
    themeObs.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme"],
    });

    const resizeObs = new ResizeObserver(() => resizeCanvas());
    resizeObs.observe(canvas.parentElement);

    function cleanupGraph() {
        if (disposed) return;
        disposed = true;
        if (inspCloseTimer) {
            clearTimeout(inspCloseTimer);
            inspCloseTimer = null;
        }
        if (rafId !== null) {
            cancelAnimationFrame(rafId);
            rafId = null;
        }
        themeObs.disconnect();
        resizeObs.disconnect();
    }
    activeGraphCleanup = cleanupGraph;

    if (activeSignal) {
        activeSignal.addEventListener("abort", cleanupGraph, { once: true });
    }

    async function init() {
        readThemeColors();
        resizeCanvas();

        try {
            const data = typeof window.bsodGetGraphData === "function"
                ? await window.bsodGetGraphData()
                : await fetch("/assets/data/graph.json", activeSignal ? { signal: activeSignal } : undefined).then((res) => (res.ok ? res.json() : null));
            if (disposed || (activeSignal && activeSignal.aborted)) return;
            if (!data) throw new Error("Empty graph data");

            const seenNodes = new Set();
            nodes = (data.nodes || [])
                .filter((n) => {
                    if (!n.id || seenNodes.has(n.id)) return false;
                    seenNodes.add(n.id);
                    return true;
                })
                .map((n) => ({
                    ...n,
                    x: 0,
                    y: 0,
                    vx: 0,
                    vy: 0,
                    degree: 0,
                    baseDegree: 0,
                    radius: 4.5,
                    animAlpha: 0.95,
                    animScale: 1,
                    animStroke: 0,
                    animLabel: 0,
                }));

            nodeMap = new Map(nodes.map((n) => [n.id, n]));
            neighborsMap = new Map(nodes.map((n) => [n.id, new Set()]));

            const seenLinks = new Set();
            links = [];
            (data.links || []).forEach((l) => {
                const s = nodeMap.get(l.source);
                const t = nodeMap.get(l.target);
                if (!s || !t || s === t) return;
                const key = s.id < t.id ? `${s.id}|${t.id}` : `${t.id}|${s.id}`;
                if (seenLinks.has(key)) return;
                seenLinks.add(key);
                links.push({
                    source: s,
                    target: t,
                    animAlpha: 0.45,
                    animWidth: 1,
                    animAccent: 0,
                });
                s.baseDegree += 1;
                t.baseDegree += 1;
                neighborsMap.get(s.id).add(t.id);
                neighborsMap.get(t.id).add(s.id);
            });

            updateNodeRadii();

            scatterNodes();
            for (let s = 0; s < 35; s++) stepPhysics();
            fitView();
            buildLegend();
            updateStats();
            loop();
        } catch (err) {
            statsEl.textContent = "Failed to load graph data";
        }
    }

    init();
    }

    window.bsodHooks = window.bsodHooks || {};
    window.bsodHooks.graph = initGraph;
    window.bsodHooks.graphCleanup = () => {
        if (typeof activeGraphCleanup === "function") {
            activeGraphCleanup();
            activeGraphCleanup = null;
        }
    };
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => {
            initGraph(window.bsodCurrentSignal);
        }, { once: true });
    } else {
        initGraph(window.bsodCurrentSignal);
    }
})();
