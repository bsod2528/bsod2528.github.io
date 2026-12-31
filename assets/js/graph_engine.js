(function () {
    const GROUP_META = {
        page: { label: "Pages", colorVar: "--toc-link", fallback: "#afffeb" },
        post: { label: "Posts", colorVar: "--link", fallback: "#9a63ff" },
        project: { label: "Ventures", colorVar: "--nav-link", fallback: "#ff869a" },
        doc: { label: "Docs", colorVar: "--hr", fallback: "#b69bff" },
        tag: { label: "Tags", colorVar: "--tag-bg", fallback: "#b9f5a7" },
        attachment: { label: "Attachments", colorVar: "--graph-attach", fallback: "#f5b963" }
    };

    function readThemeColors() {
        const styles = getComputedStyle(document.documentElement);
        const get = (name, fb) => styles.getPropertyValue(name).trim() || fb;
        const groups = {};
        Object.entries(GROUP_META).forEach(([key, meta]) => {
            groups[key] = get(meta.colorVar, meta.fallback);
        });
        return {
            isLight: document.documentElement.getAttribute("data-theme") === "light",
            bg: get("--bg", "#201530"),
            cardBg: get("--card-bg", "#313131"),
            fg: get("--fg", "#d8e1ff"),
            heading: get("--heading", "#ffffff"),
            link: get("--link", "#9a63ff"),
            navLink: get("--nav-link", "#ff869a"),
            border: get("--card-border", "#505050"),
            groups
        };
    }

    function screenToWorld(sx, sy, { width, height, zoom, panX, panY }) {
        return {
            x: (sx - width / 2) / zoom - panX,
            y: (sy - height / 2) / zoom - panY
        };
    }

    function getCanvasPos(e, canvas, targetWidth, targetHeight) {
        const rect = canvas.getBoundingClientRect();
        const pt = e.touches ? e.touches[0] : e;
        if (targetWidth && targetHeight) {
            return {
                x: ((pt.clientX - rect.left) / Math.max(1, rect.width)) * targetWidth,
                y: ((pt.clientY - rect.top) / Math.max(1, rect.height)) * targetHeight
            };
        }
        return {
            x: pt.clientX - rect.left,
            y: pt.clientY - rect.top
        };
    }

    function findNodeAt(sx, sy, {
        nodes,
        width,
        height,
        zoom,
        panX,
        panY,
        isNodeVisible,
        hitPadMin = 5,
        hitPadScale = 8
    }) {
        const { x, y } = screenToWorld(sx, sy, { width, height, zoom, panX, panY });
        const visible = isNodeVisible ? nodes.filter(isNodeVisible) : nodes;
        const hitPad = Math.max(hitPadMin, hitPadScale / zoom);
        for (let i = visible.length - 1; i >= 0; i--) {
            const n = visible[i];
            const dx = n.x - x;
            const dy = n.y - y;
            const r = n.radius + hitPad;
            if (dx * dx + dy * dy <= r * r) return n;
        }
        return null;
    }

    function fitView(nodes, {
        width,
        height,
        isNodeVisible,
        padX = 70,
        padY = 70,
        minSpan = 80,
        minZoom = 0.28,
        maxZoom = 1.6,
        fillRatio = 0.92
    }) {
        const visible = isNodeVisible ? nodes.filter(isNodeVisible) : nodes;
        if (!visible.length) return null;
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        visible.forEach((n) => {
            minX = Math.min(minX, n.x - n.radius);
            maxX = Math.max(maxX, n.x + n.radius);
            minY = Math.min(minY, n.y - n.radius);
            maxY = Math.max(maxY, n.y + n.radius);
        });
        const spanX = Math.max(minSpan, maxX - minX + padX);
        const spanY = Math.max(minSpan, maxY - minY + padY);
        const zoom = Math.max(minZoom, Math.min(maxZoom, Math.min(width / spanX, height / spanY) * fillRatio));
        return {
            zoom,
            panX: -(minX + maxX) / 2,
            panY: -(minY + maxY) / 2
        };
    }

    function stepPhysics({
        nodes,
        links,
        alpha,
        draggedNode = null,
        isNodeVisible = null,
        repulsion = 2400,
        distSqPad = 36,
        minSepPad = 12,
        overlapK = 0.12,
        springLen = 58,
        springK = 0.024,
        damping = 0.82,
        alphaDecay = 0.985,
        minAlpha = 0.002
    }) {
        if (alpha <= 0) return alpha;

        const visible = isNodeVisible ? nodes.filter(isNodeVisible) : nodes;
        const nLen = visible.length;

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
                const distSq = dx * dx + dy * dy + distSqPad;
                const dist = Math.sqrt(distSq);
                const minSep = a.radius + b.radius + minSepPad;
                let f = (repulsion / distSq) * alpha;
                if (dist < minSep) {
                    f += (minSep - dist) * overlapK;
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
            if (isNodeVisible && (!isNodeVisible(s) || !isNodeVisible(t))) continue;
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
            n.vx *= damping;
            n.vy *= damping;
            n.x += n.vx;
            n.y += n.vy;
        }

        if (!draggedNode) {
            const nextAlpha = alpha * alphaDecay;
            return nextAlpha < minAlpha ? 0 : nextAlpha;
        }
        return alpha;
    }

    function drawGraph({
        ctx,
        dt,
        width,
        height,
        zoom,
        panX,
        panY,
        nodes,
        links,
        activeNode = null,
        activeNeighbors = null,
        themeColors,
        isNodeVisible = null,
        hasSearch = false,
        matchesSearch = null,
        showLabels = false,
        baseEdgeAlpha = 0.45,
        activeEdgeAlpha = 0.88,
        activeEdgeWidth = 1.75,
        dimEdgeAlpha = 0.1,
        dimNodeAlpha = 0.16,
        neighborScale = 1.1,
        centerHighlight = false,
        fontBase = 11,
        fontMaxZoom = 1.2,
        idleLabelTarget = null,
        labelOffset = 4,
        maxLabelLen = 0
    }) {
        ctx.clearRect(0, 0, width, height);
        const visible = isNodeVisible ? nodes.filter(isNodeVisible) : nodes;
        if (centerHighlight && !visible.length) return;

        ctx.save();
        ctx.translate(width / 2, height / 2);
        ctx.scale(zoom, zoom);
        ctx.translate(panX, panY);

        const ease = 1 - Math.exp(-13 * dt);

        // Edges
        for (let i = 0; i < links.length; i++) {
            const l = links[i];
            const s = l.source;
            const t = l.target;
            if (isNodeVisible && (!isNodeVisible(s) || !isNodeVisible(t))) continue;

            const connectedToActive = activeNode && (s === activeNode || t === activeNode);
            const matchesAny = !hasSearch || !matchesSearch || matchesSearch(s) || matchesSearch(t);

            let targetAlpha = baseEdgeAlpha;
            let targetWidth = 1;
            let targetAccent = 0;

            if (connectedToActive) {
                targetAlpha = activeEdgeAlpha;
                targetWidth = activeEdgeWidth;
                targetAccent = 1;
            } else if (activeNode || (hasSearch && !matchesAny)) {
                targetAlpha = dimEdgeAlpha;
                targetWidth = 0.8;
                targetAccent = 0;
            }

            l.animAlpha += (targetAlpha - l.animAlpha) * ease;
            l.animWidth += (targetWidth - l.animWidth) * ease;
            l.animAccent += (targetAccent - l.animAccent) * ease;

            ctx.beginPath();
            ctx.moveTo(s.x, s.y);
            ctx.lineTo(t.x, t.y);
            ctx.lineWidth = l.animWidth / zoom;

            if (l.animAccent < 0.99) {
                ctx.strokeStyle = themeColors.border;
                ctx.globalAlpha = l.animAlpha * (1 - l.animAccent);
                ctx.stroke();
            }
            if (l.animAccent > 0.01) {
                ctx.strokeStyle = themeColors.link;
                ctx.globalAlpha = l.animAlpha * l.animAccent;
                ctx.stroke();
            }
        }

        // Nodes
        for (let i = 0; i < visible.length; i++) {
            const n = visible[i];
            const isActive = n === activeNode;
            const isNeighbor = activeNeighbors && activeNeighbors.has(n.id);
            const isMatch = hasSearch && matchesSearch ? matchesSearch(n) : false;
            const dimmed =
                (activeNode && !isActive && !isNeighbor) ||
                (hasSearch && !isMatch);

            const targetAlpha = dimmed ? dimNodeAlpha : 0.95;
            const targetScale = isActive ? 1.32 : isNeighbor ? neighborScale : 1;
            const targetStroke = isActive || (hasSearch && isMatch) || (centerHighlight && n.isCenter) ? 0.95 : 0;

            n.animAlpha += (targetAlpha - n.animAlpha) * ease;
            n.animScale += (targetScale - n.animScale) * ease;
            n.animStroke += (targetStroke - n.animStroke) * ease;

            const color = (themeColors.groups && themeColors.groups[n.group]) || themeColors.link;
            const r = n.radius * n.animScale;

            ctx.beginPath();
            ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
            ctx.fillStyle = color;
            ctx.globalAlpha = n.animAlpha;
            ctx.fill();

            if (n.animStroke > 0.02) {
                const strokePx = (centerHighlight && n.isCenter && !isActive) ? 1.4 : 2;
                if (themeColors.isLight) {
                    const ringOffset = 2.2 / zoom;
                    ctx.beginPath();
                    ctx.arc(n.x, n.y, r + ringOffset, 0, Math.PI * 2);
                    ctx.strokeStyle = color;
                    ctx.lineWidth = (strokePx + 1.4) / zoom;
                    ctx.globalAlpha = n.animStroke * 0.34;
                    ctx.stroke();

                    ctx.beginPath();
                    ctx.arc(n.x, n.y, r + 0.6 / zoom, 0, Math.PI * 2);
                    ctx.strokeStyle = themeColors.cardBg || "#fcfaff";
                    ctx.lineWidth = 1.2 / zoom;
                    ctx.globalAlpha = n.animStroke * 0.92;
                    ctx.stroke();
                } else {
                    ctx.strokeStyle = themeColors.heading;
                    ctx.lineWidth = strokePx / zoom;
                    ctx.globalAlpha = n.animStroke;
                    ctx.stroke();
                }
            }
        }

        // Labels
        ctx.font = `${fontBase / Math.max(0.75, Math.min(fontMaxZoom, zoom))}px "Noto Sans Mono", monospace`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";

        for (let i = 0; i < visible.length; i++) {
            const n = visible[i];
            const isActive = n === activeNode;
            const isNeighbor = activeNeighbors && activeNeighbors.has(n.id);
            const isMatch = hasSearch && matchesSearch ? matchesSearch(n) : false;

            let targetLabel = 0;
            if (isActive || (hasSearch && isMatch) || (centerHighlight && n.isCenter)) {
                targetLabel = 1;
            } else if (isNeighbor) {
                targetLabel = 0.9;
            } else if (typeof idleLabelTarget === "function") {
                targetLabel = idleLabelTarget(n);
            } else if (showLabels && !activeNode && !hasSearch && (zoom >= 0.9 || n.degree >= 4)) {
                targetLabel = Math.min(0.82, Math.max(0.25, (zoom - 0.45) * 1.1));
            }

            n.animLabel += (targetLabel - n.animLabel) * ease;
            if (n.animLabel <= 0.02) continue;
            ctx.globalAlpha = n.animLabel;
            ctx.fillStyle = n.animStroke > 0.4 ? themeColors.heading : themeColors.fg;
            const rawLabel = String(n.label || "");
            const txt = maxLabelLen > 0 && rawLabel.length > maxLabelLen
                ? `${rawLabel.slice(0, maxLabelLen - 1)}…`
                : rawLabel;
            ctx.fillText(txt, n.x, n.y + n.radius * n.animScale + labelOffset / zoom);
        }

        ctx.restore();
    }

    window.bsodGraphEngine = {
        GROUP_META,
        readThemeColors,
        screenToWorld,
        getCanvasPos,
        findNodeAt,
        fitView,
        stepPhysics,
        drawGraph
    };
})();
