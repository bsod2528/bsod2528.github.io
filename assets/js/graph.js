(function () {
    function initGraph(signal) {
    const canvas = document.getElementById("obsidian-graph-canvas");
    if (!canvas) return;
    let disposed = false;
    let rafId = null;

    const ctx = canvas.getContext("2d");
    const container = document.getElementById("graph-container");
    const searchInput = document.getElementById("graph-search");
    const showTagsCb = document.getElementById("graph-show-tags");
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

    const GROUP_META = {
        page: { label: "Pages", colorVar: "--toc-link", fallback: "#afffeb" },
        post: { label: "Posts", colorVar: "--link", fallback: "#9a63ff" },
        project: { label: "Ventures", colorVar: "--nav-link", fallback: "#ff869a" },
        doc: { label: "Docs", colorVar: "--hr", fallback: "#b69bff" },
        tag: { label: "Tags", colorVar: "--tag-bg", fallback: "#b9f5a7" },
    };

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

    function readThemeColors() {
        const styles = getComputedStyle(document.documentElement);
        const get = (name, fb) => styles.getPropertyValue(name).trim() || fb;
        themeColors = {
            bg: get("--bg", "#201530"),
            fg: get("--fg", "#d8e1ff"),
            heading: get("--heading", "#ffffff"),
            link: get("--link", "#9a63ff"),
            navLink: get("--nav-link", "#ff869a"),
            border: get("--card-border", "#505050"),
            groups: {
                page: get("--toc-link", GROUP_META.page.fallback),
                post: get("--link", GROUP_META.post.fallback),
                project: get("--nav-link", GROUP_META.project.fallback),
                doc: get("--hr", GROUP_META.doc.fallback),
                tag: get("--tag-bg", GROUP_META.tag.fallback),
            },
        };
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
        return {
            x: (sx - width / 2) / zoom - panX,
            y: (sy - height / 2) / zoom - panY,
        };
    }

    function isNodeVisible(n) {
        if (!showTagsCb.checked && n.group === "tag") return false;
        if (hiddenGroups.has(n.group)) return false;
        return true;
    }

    function matchesSearch(n) {
        if (!searchQuery) return true;
        return (
            n.label.toLowerCase().includes(searchQuery) ||
            n.group.toLowerCase().includes(searchQuery)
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
        const visible = nodes.filter(isNodeVisible);
        if (!visible.length) return;
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        visible.forEach((n) => {
            minX = Math.min(minX, n.x - n.radius);
            maxX = Math.max(maxX, n.x + n.radius);
            minY = Math.min(minY, n.y - n.radius);
            maxY = Math.max(maxY, n.y + n.radius);
        });
        const spanX = Math.max(80, maxX - minX + 70);
        const spanY = Math.max(80, maxY - minY + 70);
        zoom = Math.max(0.28, Math.min(1.6, Math.min(width / spanX, height / spanY) * 0.92));
        panX = -(minX + maxX) / 2;
        panY = -(minY + maxY) / 2;
    }

    function buildLegend() {
        legendEl.innerHTML = Object.entries(GROUP_META)
            .map(([key, info]) => {
                const count = nodes.filter((n) => n.group === key).length;
                const color = themeColors.groups[key];
                const muted =
                    hiddenGroups.has(key) || (key === "tag" && !showTagsCb.checked)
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
                } else if (hiddenGroups.has(g)) {
                    hiddenGroups.delete(g);
                } else {
                    hiddenGroups.add(g);
                    if (g === "tag") showTagsCb.checked = false;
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
                hiddenGroups.has(g) || (g === "tag" && !showTagsCb.checked);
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
        selectedNode = node;
        inspTitle.textContent = node.label;
        const nIds = Array.from(neighborsMap.get(node.id) || []);
        const neighborNodes = nIds
            .map((id) => nodeMap.get(id))
            .filter((n) => n && isNodeVisible(n));

        const parts = [GROUP_META[node.group]?.label || node.group];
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
        inspectorEl.hidden = false;
    }

    function closeInspector() {
        selectedNode = null;
        inspectorEl.hidden = true;
    }

    function stepPhysics() {
        if (alpha <= 0) return;

        const visible = nodes.filter(isNodeVisible);
        const nLen = visible.length;
        const repulsion = 2400;
        const springLen = 58;
        const springK = 0.024;

        for (let i = 0; i < nLen; i++) {
            const a = visible[i];
            for (let j = i + 1; j < nLen; j++) {
                const b = visible[j];
                let dx = b.x - a.x;
                let dy = b.y - a.y;
                if (dx === 0 && dy === 0) {
                    dx = 0.5;
                    dy = 0.5;
                }
                const distSq = dx * dx + dy * dy + 36;
                const dist = Math.sqrt(distSq);
                const minSep = a.radius + b.radius + 12;
                let f = (repulsion / distSq) * alpha;
                if (dist < minSep) {
                    f += (minSep - dist) * 0.12;
                }
                const fx = (dx / dist) * f;
                const fy = (dy / dist) * f;
                a.vx -= fx;
                a.vy -= fy;
                b.vx += fx;
                b.vy += fy;
            }
        }

        for (let i = 0; i < links.length; i++) {
            const l = links[i];
            const s = l.source;
            const t = l.target;
            if (!isNodeVisible(s) || !isNodeVisible(t)) continue;
            const dx = t.x - s.x;
            const dy = t.y - s.y;
            const dist = Math.sqrt(dx * dx + dy * dy) || 1;
            const f = (dist - springLen) * springK * alpha;
            const fx = (dx / dist) * f;
            const fy = (dy / dist) * f;
            s.vx += fx;
            s.vy += fy;
            t.vx -= fx;
            t.vy -= fy;
        }

        for (let i = 0; i < nLen; i++) {
            const n = visible[i];
            if (n === draggedNode) {
                n.vx = 0;
                n.vy = 0;
                continue;
            }
            n.vx *= 0.82;
            n.vy *= 0.82;
            n.x += n.vx;
            n.y += n.vy;
        }

        if (!draggedNode) {
            alpha *= 0.985;
            if (alpha < 0.002) alpha = 0;
        }
    }

    function draw() {
        ctx.clearRect(0, 0, width, height);
        ctx.save();
        ctx.translate(width / 2, height / 2);
        ctx.scale(zoom, zoom);
        ctx.translate(panX, panY);

        const activeNode = hoveredNode || selectedNode;
        const activeNeighbors = activeNode
            ? neighborsMap.get(activeNode.id) || new Set()
            : null;
        const hasSearch = searchQuery.length > 0;

        // Edges
        for (let i = 0; i < links.length; i++) {
            const l = links[i];
            const s = l.source;
            const t = l.target;
            if (!isNodeVisible(s) || !isNodeVisible(t)) continue;

            const connectedToActive =
                activeNode && (s === activeNode || t === activeNode);
            const matchesAny =
                !hasSearch || matchesSearch(s) || matchesSearch(t);

            ctx.beginPath();
            ctx.moveTo(s.x, s.y);
            ctx.lineTo(t.x, t.y);

            if (connectedToActive) {
                ctx.strokeStyle = themeColors.link;
                ctx.globalAlpha = 0.85;
                ctx.lineWidth = 1.6 / zoom;
            } else if (activeNode || (hasSearch && !matchesAny)) {
                ctx.strokeStyle = themeColors.border;
                ctx.globalAlpha = 0.1;
                ctx.lineWidth = 0.8 / zoom;
            } else {
                ctx.strokeStyle = themeColors.border;
                ctx.globalAlpha = 0.45;
                ctx.lineWidth = 1 / zoom;
            }
            ctx.stroke();
        }

        // Nodes
        const visible = nodes.filter(isNodeVisible);
        for (let i = 0; i < visible.length; i++) {
            const n = visible[i];
            const isActive = n === activeNode;
            const isNeighbor = activeNeighbors && activeNeighbors.has(n.id);
            const isMatch = matchesSearch(n);
            const dimmed =
                (activeNode && !isActive && !isNeighbor) ||
                (hasSearch && !isMatch);

            const color = themeColors.groups[n.group] || themeColors.link;
            const r = n.radius;

            ctx.beginPath();
            ctx.arc(n.x, n.y, isActive ? r * 1.3 : r, 0, Math.PI * 2);
            ctx.fillStyle = color;
            ctx.globalAlpha = dimmed ? 0.16 : 0.95;
            ctx.fill();

            if (isActive || (hasSearch && isMatch)) {
                ctx.strokeStyle = themeColors.heading;
                ctx.lineWidth = 2 / zoom;
                ctx.globalAlpha = 0.95;
                ctx.stroke();
            }
        }

        // Labels
        if (showLabelsCb.checked || activeNode || hasSearch) {
            ctx.font = `${11 / Math.max(0.75, Math.min(1.2, zoom))}px "Noto Sans Mono", monospace`;
            ctx.textAlign = "center";
            ctx.textBaseline = "top";

            for (let i = 0; i < visible.length; i++) {
                const n = visible[i];
                const isActive = n === activeNode;
                const isNeighbor = activeNeighbors && activeNeighbors.has(n.id);
                const isMatch = matchesSearch(n);

                let labelAlpha = 0;
                if (isActive || (hasSearch && isMatch)) {
                    labelAlpha = 1;
                } else if (isNeighbor) {
                    labelAlpha = 0.9;
                } else if (
                    showLabelsCb.checked &&
                    !activeNode &&
                    !hasSearch &&
                    (zoom >= 0.9 || n.degree >= 4)
                ) {
                    labelAlpha = Math.min(0.82, Math.max(0.25, (zoom - 0.45) * 1.1));
                }

                if (labelAlpha <= 0.02) continue;
                ctx.globalAlpha = labelAlpha;
                ctx.fillStyle = isActive ? themeColors.heading : themeColors.fg;
                ctx.fillText(n.label, n.x, n.y + n.radius + 4 / zoom);
            }
        }

        ctx.restore();
    }

    function loop() {
        if (disposed) return;
        stepPhysics();
        draw();
        rafId = requestAnimationFrame(loop);
    }

    function findNodeAt(sx, sy) {
        const { x, y } = screenToWorld(sx, sy);
        const visible = nodes.filter(isNodeVisible);
        const hitPad = Math.max(6, 10 / zoom);
        for (let i = visible.length - 1; i >= 0; i--) {
            const n = visible[i];
            const dx = n.x - x;
            const dy = n.y - y;
            const r = n.radius + hitPad;
            if (dx * dx + dy * dy <= r * r) return n;
        }
        return null;
    }

    function getCanvasPos(e) {
        const rect = canvas.getBoundingClientRect();
        const pt = e.touches ? e.touches[0] : e;
        return { x: pt.clientX - rect.left, y: pt.clientY - rect.top };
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
    window.addEventListener("mousemove", onPointerMove, signal ? { signal } : undefined);
    window.addEventListener("mouseup", onPointerUp, signal ? { signal } : undefined);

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
        if (hit && hit.url) window.location.href = hit.url;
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
    }, signal ? { signal } : undefined);

    const themeObs = new MutationObserver(readThemeColors);
    themeObs.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme"],
    });

    const resizeObs = new ResizeObserver(() => resizeCanvas());
    resizeObs.observe(canvas.parentElement);

    if (signal) {
        signal.addEventListener("abort", () => {
            disposed = true;
            if (rafId !== null) cancelAnimationFrame(rafId);
            themeObs.disconnect();
            resizeObs.disconnect();
        });
    }

    async function init() {
        readThemeColors();
        resizeCanvas();

        try {
            const res = await fetch("/assets/data/graph.json");
            const data = await res.json();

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
                links.push({ source: s, target: t });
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
    initGraph();
})();
