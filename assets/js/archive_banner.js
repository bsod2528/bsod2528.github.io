(function () {
    const PAGE_W = 680;
    const PAGE_H = 176;
    const PREV_W = 500;
    const PREV_H = 200;
    let themeObserver = null;

    function hashSeed(str) {
        let h = 2166136261 >>> 0;
        for (let i = 0; i < str.length; i += 1) {
            h ^= str.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return h >>> 0;
    }

    function createRng(seedStr) {
        let a = hashSeed(String(seedStr || "archive-banner")) || 1;
        return function nextRand() {
            a |= 0;
            a = (a + 0x6d2b79f5) | 0;
            let t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    function f(n) {
        return n.toFixed(1);
    }

    function escapeXml(str) {
        return String(str || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&apos;");
    }

    function truncLabel(str, maxLen) {
        const clean = String(str || "").trim();
        if (clean.length <= maxLen) return clean;
        return `${clean.slice(0, maxLen - 1)}…`;
    }

    function readPalette() {
        const s = getComputedStyle(document.documentElement);
        const get = (name, fb) => s.getPropertyValue(name).trim() || fb;
        const isLight = document.documentElement.getAttribute("data-theme") === "light";
        return {
            isLight,
            bg: get("--bg", isLight ? "#f6f2fc" : "#201530"),
            cardBg: get("--card-bg", isLight ? "#fcfaff" : "#1b1229"),
            boxBg: get("--box-bg", isLight ? "#ede5f9" : "#28292c"),
            fg: get("--fg", isLight ? "#26183b" : "#d8e1ff"),
            sub: get("--heading-sub", isLight ? "rgba(38,24,59,0.72)" : "rgba(216,225,255,0.72)"),
            link: get("--link", isLight ? "#6d28d9" : "#9a63ff"),
            pink: get("--nav-link", isLight ? "#be2558" : "#ff869a"),
            cyan: get("--toc-link", isLight ? "#0f766e" : "#afffeb"),
            amber: get("--graph-attach", isLight ? "#d97706" : "#f5b963")
        };
    }

    function smoothPath(pts, closed) {
        if (pts.length < 2) return "";
        let d = `M ${f(pts[0][0])} ${f(pts[0][1])}`;
        if (pts.length === 2) {
            d += ` L ${f(pts[1][0])} ${f(pts[1][1])}`;
            return closed ? `${d} Z` : d;
        }
        for (let i = 1; i < pts.length - 1; i += 1) {
            const mx = (pts[i][0] + pts[i + 1][0]) / 2;
            const my = (pts[i][1] + pts[i + 1][1]) / 2;
            d += ` Q ${f(pts[i][0])} ${f(pts[i][1])} ${f(mx)} ${f(my)}`;
        }
        const last = pts[pts.length - 1];
        d += ` L ${f(last[0])} ${f(last[1])}`;
        return closed ? `${d} Z` : d;
    }

    function sketchLine(rng, pts, jitter) {
        if (pts.length < 2) return "";
        const j = jitter ?? 1.3;
        const wobbled = [];
        for (let i = 0; i < pts.length - 1; i += 1) {
            const [x1, y1] = pts[i];
            const [x2, y2] = pts[i + 1];
            const dist = Math.hypot(x2 - x1, y2 - y1);
            const steps = Math.max(2, Math.min(10, Math.round(dist / 22)));
            for (let s = 0; s < steps; s += 1) {
                const t = s / steps;
                const scale = s === 0 ? 0.3 : 1;
                wobbled.push([
                    x1 + (x2 - x1) * t + (rng() - 0.5) * j * 2 * scale,
                    y1 + (y2 - y1) * t + (rng() - 0.5) * j * 2 * scale
                ]);
            }
        }
        const last = pts[pts.length - 1];
        wobbled.push([last[0] + (rng() - 0.5) * j, last[1] + (rng() - 0.5) * j]);
        return smoothPath(wobbled, false);
    }

    function doubleInk(rng, pts, color, width, alpha, jitter, closed) {
        const j = jitter ?? 1.2;
        const p1 = pts.map(([x, y]) => [x + (rng() - 0.5) * j, y + (rng() - 0.5) * j]);
        const p2 = pts.map(([x, y]) => [x + (rng() - 0.5) * j * 1.45, y + (rng() - 0.5) * j * 1.45]);
        return (
            `<path d="${smoothPath(p1, closed)}" fill="none" stroke="${color}" stroke-opacity="${alpha.toFixed(2)}" stroke-width="${f(width)}" stroke-linecap="round" stroke-linejoin="round"/>` +
            `<path d="${smoothPath(p2, closed)}" fill="none" stroke="${color}" stroke-opacity="${(alpha * 0.36).toFixed(2)}" stroke-width="${f(Math.max(0.85, width * 0.68))}" stroke-linecap="round" stroke-linejoin="round"/>`
        );
    }

    function sketchEllipse(rng, cx, cy, rx, ry, segs, wob) {
        const count = segs || 12;
        const pts = [];
        for (let i = 0; i <= count + 1; i += 1) {
            const ang = (i / count) * Math.PI * 2;
            const rJ = 1 + (rng() - 0.5) * (wob ?? 0.18);
            pts.push([cx + Math.cos(ang) * rx * rJ, cy + Math.sin(ang) * ry * rJ]);
        }
        return smoothPath(pts, false);
    }

    function handStar(rng, cx, cy, r, color, alpha) {
        const arm = r * (0.85 + rng() * 0.25);
        const tilt = (rng() - 0.5) * 0.24;
        const dx1 = Math.cos(tilt) * arm;
        const dy1 = Math.sin(tilt) * arm;
        const dx2 = -Math.sin(tilt) * arm;
        const dy2 = Math.cos(tilt) * arm;
        const d1 = sketchLine(rng, [[cx - dx1, cy - dy1], [cx + dx1, cy + dy1]], 0.8);
        const d2 = sketchLine(rng, [[cx - dx2, cy - dy2], [cx + dx2, cy + dy2]], 0.8);
        return `<path d="${d1} ${d2}" fill="none" stroke="${color}" stroke-opacity="${alpha.toFixed(2)}" stroke-width="1.25" stroke-linecap="round"/>`;
    }

    function drawSketchFolder(rng, x, y, w, h, tabW, color, ghostColor, alpha) {
        const tabH = 9;
        const topPts = [
            [x, y + tabH], [x + 4, y], [x + tabW - 4, y], [x + tabW + 4, y + tabH],
            [x + w, y + tabH], [x + w, y + h], [x, y + h], [x, y + tabH]
        ];
        let out = doubleInk(rng, topPts, color, 1.35, alpha, 1.1, false);
        for (let i = 0; i < 3; i += 1) {
            const ly = y + tabH + 11 + i * 9;
            if (ly < y + h - 6) {
                const lw = w * (0.46 + rng() * 0.28);
                out += `<path d="${sketchLine(rng, [[x + 10, ly], [x + 10 + lw, ly]], 0.8)}" fill="none" stroke="${ghostColor}" stroke-opacity="${(alpha * 0.42).toFixed(2)}" stroke-width="1.05" stroke-linecap="round"/>`;
            }
        }
        return out;
    }

    function drawSpiralPage(rng, x, y, w, h, color, accent, alpha) {
        const edges = [
            [[x, y], [x + w, y]],
            [[x + w, y], [x + w, y + h]],
            [[x + w, y + h], [x, y + h]],
            [[x, y + h], [x, y]]
        ];
        let out = edges.map((pair) => doubleInk(rng, pair, color, 1.25, alpha, 1.1, false)).join("");
        const rings = 5;
        for (let i = 0; i < rings; i += 1) {
            const rx = x + 12 + i * ((w - 24) / Math.max(1, rings - 1));
            out += `<path d="${sketchEllipse(rng, rx, y + 1, 3.6, 5.2, 9, 0.16)}" fill="none" stroke="${accent}" stroke-opacity="${(alpha * 0.85).toFixed(2)}" stroke-width="1.15"/>`;
        }
        const wavePts = [];
        for (let i = 0; i <= 7; i += 1) {
            const px = x + 11 + (i / 7) * (w - 22);
            const py = y + h * 0.56 + Math.sin(i * 1.4) * 6.5 + (rng() - 0.5) * 3.5;
            wavePts.push([px, py]);
        }
        out += doubleInk(rng, wavePts, accent, 1.2, alpha * 0.72, 0.9, false);
        return out;
    }

    function drawIndexedCards(rng, x, y, w, h, color, ghostColor, accent, alpha) {
        const back = [[x + 7, y - 6], [x + w + 5, y - 5], [x + w + 4, y + h - 7]];
        const frontEdges = [
            [[x, y], [x + w, y]],
            [[x + w, y], [x + w, y + h]],
            [[x + w, y + h], [x, y + h]],
            [[x, y + h], [x, y]]
        ];
        let out = doubleInk(rng, back, accent, 1.05, alpha * 0.52, 1.0, false);
        out += frontEdges.map((pair) => doubleInk(rng, pair, color, 1.25, alpha, 1.1, false)).join("");
        out += `<path d="${sketchLine(rng, [[x + 9, y + 12], [x + w - 10, y + 12]], 0.75)}" fill="none" stroke="${accent}" stroke-opacity="${(alpha * 0.72).toFixed(2)}" stroke-width="1.15" stroke-linecap="round"/>`;
        for (let i = 0; i < 2; i += 1) {
            const ly = y + 23 + i * 9;
            const lw = w * (0.4 + rng() * 0.28);
            out += `<path d="${sketchLine(rng, [[x + 9, ly], [x + 9 + lw, ly]], 0.8)}" fill="none" stroke="${ghostColor}" stroke-opacity="${(alpha * 0.42).toFixed(2)}" stroke-width="1" stroke-linecap="round"/>`;
        }
        return out;
    }

    function drawSkyDriftLayer(rng, width, height, pal, alpha) {
        let out = "";
        for (let wIdx = 0; wIdx < 2; wIdx += 1) {
            const pts = [];
            const baseY = height * (0.28 + wIdx * 0.28);
            const steps = 8;
            for (let i = 0; i <= steps; i += 1) {
                const px = (i / steps) * width;
                const py = baseY + Math.sin(i * 0.85 + wIdx * 1.4) * 14 + (rng() - 0.5) * 6;
                pts.push([px, py]);
            }
            const col = wIdx === 0 ? pal.cyan : pal.link;
            out += doubleInk(rng, pts, col, 1.2, alpha * 0.34, 1.2, false);
        }
        return out;
    }

    function renderTopicIcon(kind, rng, pal) {
        const a = pal.isLight ? 0.92 : 0.95;
        let out = `<path d="${sketchEllipse(rng, 25, 26, 19, 17, 14, 0.14)}" fill="${pal.bg}" fill-opacity="0.72" stroke="${pal.link}" stroke-opacity="0.34" stroke-width="1.2"/>`;

        if (kind === "vr16" || kind === "cordic") {
            const box = [[[14, 16], [36, 16]], [[36, 16], [36, 36]], [[36, 36], [14, 36]], [[14, 36], [14, 16]]];
            out += box.map((p) => doubleInk(rng, p, pal.cyan, 1.65, a, 0.8, false)).join("");
            for (let i = 0; i < 3; i += 1) {
                const py = 20 + i * 6;
                out += `<path d="${sketchLine(rng, [[8, py], [14, py]], 0.5)} ${sketchLine(rng, [[36, py], [42, py]], 0.5)}" fill="none" stroke="${pal.pink}" stroke-opacity="${a.toFixed(2)}" stroke-width="1.35" stroke-linecap="round"/>`;
            }
            out += handStar(rng, 25, 26, 4.2, pal.amber, a);
        } else if (kind === "geralt" || kind === "dump") {
            const prompt = [[13, 18], [21, 25], [13, 32]];
            out += doubleInk(rng, prompt, pal.pink, 1.85, a, 0.7, false);
            out += doubleInk(rng, [[24, 32], [36, 32]], pal.cyan, 1.85, a, 0.7, false);
            out += handStar(rng, 37, 16, 3.8, pal.amber, a);
        } else if (kind === "music") {
            out += `<path d="${sketchEllipse(rng, 18, 32, 4.8, 3.6, 10, 0.14)}" fill="none" stroke="${pal.pink}" stroke-opacity="${a.toFixed(2)}" stroke-width="1.65"/>`;
            out += `<path d="${sketchEllipse(rng, 31, 29, 4.8, 3.6, 10, 0.14)}" fill="none" stroke="${pal.pink}" stroke-opacity="${a.toFixed(2)}" stroke-width="1.65"/>`;
            out += doubleInk(rng, [[22, 31], [22, 16], [35, 13], [35, 28]], pal.cyan, 1.65, a, 0.7, false);
        } else if (kind === "tag" || kind === "tags") {
            out += doubleInk(rng, [[14, 22], [36, 22]], pal.cyan, 1.65, a, 0.7, false);
            out += doubleInk(rng, [[13, 30], [35, 30]], pal.cyan, 1.65, a, 0.7, false);
            out += doubleInk(rng, [[21, 14], [18, 37]], pal.pink, 1.65, a, 0.7, false);
            out += doubleInk(rng, [[30, 14], [27, 37]], pal.pink, 1.65, a, 0.7, false);
        } else if (kind === "stats" || kind === "links") {
            out += doubleInk(rng, [[12, 35], [20, 26], [27, 30], [37, 17]], pal.cyan, 1.75, a, 0.7, false);
            out += handStar(rng, 37, 17, 3.8, pal.pink, a);
        } else if (kind === "about" || kind === "home") {
            out += handStar(rng, 24, 25, 8.2, pal.amber, a);
            out += handStar(rng, 36, 15, 4.2, pal.cyan, a);
            out += `<path d="${sketchEllipse(rng, 25, 26, 13, 10, 12, 0.2)}" fill="none" stroke="${pal.pink}" stroke-opacity="${(a * 0.75).toFixed(2)}" stroke-width="1.2" stroke-dasharray="3 4"/>`;
        } else if (kind === "sitemap" || kind === "graph") {
            const pts = [[15, 22], [25, 16], [35, 24], [26, 35]];
            out += `<path d="${sketchLine(rng, [pts[0], pts[1], pts[2], pts[3], pts[0]], 0.9)}" fill="none" stroke="${pal.fg}" stroke-opacity="${(a * 0.55).toFixed(2)}" stroke-width="1.1"/>`;
            pts.forEach(([px, py], i) => {
                out += `<path d="${sketchEllipse(rng, px, py, 3.2, 3.0, 8, 0.14)}" fill="${pal.bg}" stroke="${i % 2 === 0 ? pal.cyan : pal.pink}" stroke-width="1.6"/>`;
            });
        } else {
            const folderPts = [[8, 22], [11, 15], [22, 15], [26, 20], [42, 20], [42, 39], [8, 39], [8, 22]];
            out += doubleInk(rng, folderPts, pal.amber, 1.85, a, 0.9, false);
            out += `<path d="${sketchLine(rng, [[8, 27], [24, 26], [42, 27]], 0.7)}" fill="none" stroke="${pal.cyan}" stroke-opacity="${(a * 0.9).toFixed(2)}" stroke-width="1.4" stroke-linecap="round"/>`;
            out += doubleInk(rng, [[30, 12], [36, 12], [36, 21], [30, 21], [30, 12]], pal.pink, 1.4, a, 0.7, false);
            out += handStar(rng, 16, 11, 4.2, pal.cyan, a);
        }
        return out;
    }

    function drawArchiveScene(rng, w, h, pal, baseAlpha) {
        let scene = drawSkyDriftLayer(rng, w, h, pal, baseAlpha);
        const yScale = h / 176;
        const spineY = Math.round(74 * yScale);
        const spinePts = [];
        for (let x = 24; x <= w - 24; x += 48) {
            spinePts.push([x, spineY + (rng() - 0.5) * 4]);
        }
        scene += doubleInk(rng, spinePts, pal.cyan, 1.35, baseAlpha * 0.8, 0.9, false);

        const span = w / 680;
        const milestones = [
            { x: 146 * span, label: "2024", accent: pal.cyan },
            { x: 340 * span, label: "2025", accent: pal.link },
            { x: 534 * span, label: "2026", accent: pal.pink }
        ];
        milestones.forEach((m) => {
            scene += `<path d="${sketchLine(rng, [[m.x, spineY - 9], [m.x, spineY + 9]], 0.8)}" fill="none" stroke="${m.accent}" stroke-opacity="0.96" stroke-width="1.4" stroke-linecap="round"/>`;
            scene += `<path d="${sketchEllipse(rng, m.x, spineY, 5.4, 5.0, 10, 0.18)}" fill="${pal.bg}" fill-opacity="0.82" stroke="${m.accent}" stroke-opacity="0.98" stroke-width="1.5"/>`;
            scene += `<text x="${f(m.x)}" y="${f(spineY + 19)}" text-anchor="middle" font-family="'Noto Sans Mono', monospace" font-size="11.5" font-weight="800" fill="${m.accent}" fill-opacity="0.98">${m.label}</text>`;
        });

        for (let tx = 44 * span; tx <= w - 44 * span; tx += 24) {
            if (milestones.some((m) => Math.abs(m.x - tx) < 20)) continue;
            const th = 3.2 + rng() * 3.6;
            scene += `<path d="${sketchLine(rng, [[tx, spineY - th], [tx, spineY + th * 0.6]], 0.6)}" fill="none" stroke="${pal.fg}" stroke-opacity="${(baseAlpha * 0.3).toFixed(2)}" stroke-width="1" stroke-linecap="round"/>`;
        }

        scene += drawSketchFolder(rng, 44 + 40 * (span - 0.7), 10, 76, 38, 26, pal.cyan, pal.fg, baseAlpha * 0.84);
        scene += drawSpiralPage(rng, 162 * span + 32, 6, 84, 44, pal.link, pal.pink, baseAlpha * 0.84);
        scene += drawSketchFolder(rng, 276 * span + 54, 10, 76, 38, 26, pal.pink, pal.fg, baseAlpha * 0.82);
        scene += drawIndexedCards(rng, 378 * span + 72, 11, 74, 36, pal.cyan, pal.fg, pal.link, baseAlpha * 0.82);

        scene += handStar(rng, 28, 30, 4.4, pal.pink, baseAlpha * 0.82);
        scene += handStar(rng, w - 28, 30, 4.4, pal.link, baseAlpha * 0.82);
        return scene;
    }

    function drawTopicScene(kind, rng, w, h, pal, baseAlpha) {
        if (kind === "archive" || kind === "archive-banner") {
            return drawArchiveScene(rng, w, h, pal, baseAlpha);
        }

        let scene = drawSkyDriftLayer(rng, w, h, pal, baseAlpha);

        if (kind === "vr16" || kind === "cordic") {
            // Digital waveform buses + crosshatched ALU/register blocks + phase arc
            for (let row = 0; row < 2; row += 1) {
                const cy = 36 + row * 46;
                const pts = [];
                let x = 28;
                let high = row === 0;
                while (x < w - 28) {
                    const seg = 24 + rng() * 34;
                    const y = cy + (high ? -10 : 10);
                    pts.push([x, y]);
                    pts.push([Math.min(w - 28, x + seg), y]);
                    high = !high;
                    x += seg;
                }
                scene += doubleInk(rng, pts, row === 0 ? pal.cyan : pal.link, 1.3, baseAlpha * 0.78, 0.95, false);
            }
            scene += drawIndexedCards(rng, 198, 28, 102, 54, pal.pink, pal.fg, pal.cyan, baseAlpha * 0.85);
            scene += handStar(rng, 72, 58, 4.5, pal.amber, baseAlpha * 0.8);
            scene += handStar(rng, 428, 56, 4.5, pal.cyan, baseAlpha * 0.8);
            return scene;
        }

        if (kind === "geralt" || kind === "dump") {
            // Terminal command bubbles + shard constellation
            const cards = [
                [46, 28, 118, 46, pal.cyan],
                [196, 18, 128, 50, pal.pink],
                [352, 30, 108, 44, pal.link]
            ];
            cards.forEach(([x, y, bw, bh, col]) => {
                scene += drawSketchFolder(rng, x, y, bw, bh, 34, col, pal.fg, baseAlpha * 0.78);
            });
            scene += `<path d="${sketchLine(rng, [[104, 74], [250, 104], [404, 74]], 1.4)}" fill="none" stroke="${pal.fg}" stroke-opacity="${(baseAlpha * 0.36).toFixed(2)}" stroke-width="1.1" stroke-dasharray="3 4"/>`;
            scene += handStar(rng, 250, 104, 5, pal.amber, baseAlpha * 0.85);
            return scene;
        }

        if (kind === "music") {
            // Flowing 4-line handdrawn music staff + crescent orbit + dynamic harmonic curve
            for (let s = 0; s < 4; s += 1) {
                const sy = 36 + s * 16;
                const pts = [];
                for (let x = 32; x <= w - 32; x += 48) {
                    pts.push([x, sy + Math.sin(x * 0.015 + s) * 6]);
                }
                scene += `<path d="${sketchLine(rng, pts, 0.9)}" fill="none" stroke="${pal.fg}" stroke-opacity="${(baseAlpha * 0.24).toFixed(2)}" stroke-width="1"/>`;
            }
            const melPts = [];
            for (let i = 0; i <= 18; i += 1) {
                const x = 42 + (i / 18) * (w - 84);
                const y = 62 + Math.sin(i * 0.85) * 26 * Math.sin((i / 18) * Math.PI);
                melPts.push([x, y]);
            }
            scene += doubleInk(rng, melPts, pal.pink, 1.55, baseAlpha * 0.88, 1.1, false);
            scene += `<path d="${sketchEllipse(rng, 146, 56, 30, 18, 14, 0.2)}" fill="none" stroke="${pal.cyan}" stroke-opacity="${(baseAlpha * 0.72).toFixed(2)}" stroke-width="1.2" stroke-dasharray="3 4"/>`;
            scene += handStar(rng, 378, 42, 5.2, pal.amber, baseAlpha * 0.88);
            scene += handStar(rng, 82, 84, 4, pal.cyan, baseAlpha * 0.78);
            return scene;
        }

        if (kind === "stats" || kind === "links") {
            // Rising sketch bar chart + trend curve
            const bxStart = 72;
            const barVals = [28, 44, 34, 58, 48, 72, 64, 82];
            const pts = [];
            barVals.forEach((bh, idx) => {
                const bx = bxStart + idx * 46;
                const by = 112 - bh * 0.82;
                pts.push([bx + 12, by - 8]);
                scene += `<path d="${sketchLine(rng, [[bx, 112], [bx, by], [bx + 24, by], [bx + 24, 112]], 1.0)}" fill="none" stroke="${idx % 2 === 0 ? pal.cyan : pal.link}" stroke-opacity="${(baseAlpha * 0.56).toFixed(2)}" stroke-width="1.25"/>`;
            });
            scene += doubleInk(rng, pts, pal.pink, 1.65, baseAlpha * 0.88, 1.0, false);
            scene += handStar(rng, pts[pts.length - 1][0], pts[pts.length - 1][1], 5, pal.amber, baseAlpha * 0.9);
            return scene;
        }

        if (kind === "tag" || kind === "tags") {
            const nodes = [[90, 52], [190, 88], [278, 42], [362, 86], [428, 48]];
            for (let i = 0; i < nodes.length - 1; i += 1) {
                scene += `<path d="${sketchLine(rng, [nodes[i], nodes[i + 1]], 1.5)}" fill="none" stroke="${pal.fg}" stroke-opacity="${(baseAlpha * 0.36).toFixed(2)}" stroke-width="1.15" stroke-dasharray="3 4"/>`;
            }
            nodes.forEach(([nx, ny], i) => {
                const col = i % 3 === 0 ? pal.cyan : i % 3 === 1 ? pal.pink : pal.amber;
                scene += `<path d="${sketchEllipse(rng, nx, ny, 28, 15, 12, 0.18)}" fill="${pal.bg}" fill-opacity="0.78" stroke="${col}" stroke-opacity="${(baseAlpha * 0.85).toFixed(2)}" stroke-width="1.35"/>`;
                scene += handStar(rng, nx, ny, 4.2, col, baseAlpha * 0.85);
            });
            return scene;
        }

        if (kind === "sitemap" || kind === "graph") {
            const pts = [[88, 72], [168, 36], [250, 82], [332, 34], [412, 68], [250, 32]];
            const edges = [[0, 1], [1, 2], [2, 3], [3, 4], [1, 5], [5, 3], [2, 5]];
            edges.forEach(([a, b]) => {
                scene += `<path d="${sketchLine(rng, [pts[a], pts[b]], 1.4)}" fill="none" stroke="${pal.fg}" stroke-opacity="${(baseAlpha * 0.38).toFixed(2)}" stroke-width="1.15"/>`;
            });
            pts.forEach(([px, py], i) => {
                const col = i === 5 ? pal.amber : i % 2 === 0 ? pal.cyan : pal.pink;
                scene += `<path d="${sketchEllipse(rng, px, py, i === 5 ? 9 : 6.5, i === 5 ? 8.5 : 6, 10, 0.16)}" fill="${pal.bg}" fill-opacity="0.88" stroke="${col}" stroke-opacity="${(baseAlpha * 0.92).toFixed(2)}" stroke-width="1.5"/>`;
            });
            return scene;
        }

        if (kind === "beach-bot" || kind === "ventures") {
            // Two orbital gears / wheels + horizon waves
            [[160, 60, 26, pal.cyan], [338, 56, 30, pal.pink]].forEach(([cx, cy, r, col]) => {
                scene += `<path d="${sketchEllipse(rng, cx, cy, r, r * 0.94, 14, 0.16)}" fill="none" stroke="${col}" stroke-opacity="${(baseAlpha * 0.84).toFixed(2)}" stroke-width="1.4"/>`;
                scene += `<path d="${sketchEllipse(rng, cx, cy, r * 0.45, r * 0.42, 10, 0.14)}" fill="none" stroke="${pal.link}" stroke-opacity="${(baseAlpha * 0.72).toFixed(2)}" stroke-width="1.2"/>`;
            });
            scene += `<path d="${sketchLine(rng, [[186, 60], [308, 56]], 1.6)}" fill="none" stroke="${pal.amber}" stroke-opacity="${(baseAlpha * 0.7).toFixed(2)}" stroke-width="1.25" stroke-dasharray="4 4"/>`;
            scene += handStar(rng, 250, 32, 4.8, pal.amber, baseAlpha * 0.85);
            return scene;
        }

        // Default / about / blog / home: open sketchbook notebook + cursive pen ribbon + constellations
        scene += drawSpiralPage(rng, 104, 22, 104, 60, pal.cyan, pal.pink, baseAlpha * 0.85);
        scene += drawIndexedCards(rng, 286, 28, 104, 54, pal.link, pal.fg, pal.amber, baseAlpha * 0.85);
        const ribbon = [];
        for (let i = 0; i <= 10; i += 1) {
            ribbon.push([214 + (i / 10) * 66 + Math.sin(i * 2) * 5, 56 + Math.cos(i * 2) * 14]);
        }
        scene += doubleInk(rng, ribbon, pal.pink, 1.3, baseAlpha * 0.72, 0.9, false);
        scene += handStar(rng, 60, 48, 5.2, pal.amber, baseAlpha * 0.85);
        scene += handStar(rng, 434, 46, 5.2, pal.cyan, baseAlpha * 0.85);
        return scene;
    }

    function resolveBannerKind(nodeOrKey) {
        if (!nodeOrKey) return "page";
        if (typeof nodeOrKey === "string") {
            return nodeOrKey.replace(/^procedural:/, "").split(":")[0] || "page";
        }
        const raw = String(nodeOrKey.img || "");
        if (raw.startsWith("procedural:")) {
            return raw.replace(/^procedural:/, "").split(":")[0] || "page";
        }
        if (nodeOrKey.group === "tag") return "tag";
        return "page";
    }

    function buildPageBannerSvg(seedSuffix) {
        const pal = readPalette();
        const rng = createRng(`bsod-archive-banner|${seedSuffix || "main"}`);
        const baseAlpha = pal.isLight ? 0.68 : 0.72;

        const washGrad = pal.isLight
            ? `<linearGradient id="ab-wash" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${pal.cyan}" stop-opacity="0.16"/><stop offset="45%" stop-color="${pal.link}" stop-opacity="0.15"/><stop offset="100%" stop-color="${pal.pink}" stop-opacity="0.14"/></linearGradient>`
            : `<linearGradient id="ab-wash" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${pal.cyan}" stop-opacity="0.12"/><stop offset="50%" stop-color="${pal.link}" stop-opacity="0.18"/><stop offset="100%" stop-color="${pal.pink}" stop-opacity="0.12"/></linearGradient>`;

        const fadeGrad = `<linearGradient id="ab-fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#000" stop-opacity="0"/><stop offset="56%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="${pal.bg}" stop-opacity="0.96"/></linearGradient>`;

        const scene = drawArchiveScene(rng, PAGE_W, PAGE_H, pal, baseAlpha);

        return (
            `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PAGE_W} ${PAGE_H}" preserveAspectRatio="xMidYMin slice" role="img" aria-label="Handdrawn archive header banner">` +
            `<defs>${washGrad}${fadeGrad}</defs>` +
            `<rect width="${PAGE_W}" height="${PAGE_H}" fill="url(#ab-wash)"/>` +
            scene +
            `<rect width="${PAGE_W}" height="${PAGE_H}" fill="url(#ab-fade)"/>` +
            `</svg>`
        );
    }

    function buildIconSvg(seedSuffix, kind) {
        const pal = readPalette();
        const resolved = kind || "archive";
        const rng = createRng(`bsod-icon|${resolved}|${seedSuffix || "main"}`);
        return (
            `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 50" width="46" height="46" aria-hidden="true">` +
            renderTopicIcon(resolved, rng, pal) +
            `</svg>`
        );
    }

    function buildPreviewSvg(nodeOrKey) {
        const kind = resolveBannerKind(nodeOrKey);
        const pal = readPalette();
        const nodeObj = (typeof nodeOrKey === "object" && nodeOrKey) ? nodeOrKey : {};
        const seedId = nodeObj.id || kind;
        const rng = createRng(`bsod-preview|${kind}|${seedId}`);
        const baseAlpha = pal.isLight ? 0.74 : 0.78;

        const washGrad = pal.isLight
            ? `<linearGradient id="abp-wash" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${pal.cyan}" stop-opacity="0.22"/><stop offset="50%" stop-color="${pal.link}" stop-opacity="0.18"/><stop offset="100%" stop-color="${pal.pink}" stop-opacity="0.16"/></linearGradient>`
            : `<linearGradient id="abp-wash" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${pal.cyan}" stop-opacity="0.16"/><stop offset="50%" stop-color="${pal.link}" stop-opacity="0.24"/><stop offset="100%" stop-color="${pal.pink}" stop-opacity="0.16"/></linearGradient>`;

        const fadeGrad = `<linearGradient id="abp-fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${pal.bg}" stop-opacity="0.72"/><stop offset="14%" stop-color="${pal.bg}" stop-opacity="0"/><stop offset="52%" stop-color="${pal.bg}" stop-opacity="0.18"/><stop offset="86%" stop-color="${pal.bg}" stop-opacity="0.92"/><stop offset="100%" stop-color="${pal.bg}" stop-opacity="1"/></linearGradient>`;

        const scene = drawTopicScene(kind, rng, PREV_W, PREV_H, pal, baseAlpha);

        const rawTitle = nodeObj.label || (kind === "archive" || kind === "archive-banner" ? "Archive" : kind);
        const cleanTitle = rawTitle === "site.archive" ? "Archive" : truncLabel(rawTitle, 28);
        const subMap = {
            archive: "posts · years · gallery && timeline",
            "archive-banner": "posts · years · gallery && timeline",
            vr16: "16-bit cpu · assembler · isa docs",
            geralt: "discord bot · modular commands",
            cordic: "fpga peripheral · fixed-point trig",
            "beach-bot": "autonomous shoreline rover",
            music: "audio · liner notes & tracks",
            tag: "tagged posts & topic threads",
            tags: "all post tags & frequency index",
            stats: "writing metrics · github & audio",
            sitemap: "memory map · site sectors",
            graph: "interactive node constellation",
            dump: "unfiltered scratchpad & links",
            ventures: "projects, music & experiments"
        };
        const rawSub = nodeObj.desc || subMap[kind] || `${nodeObj.group || "page"} · bsod2528.site`;
        const cleanSub = truncLabel(rawSub, 46);

        const crest =
            `<rect width="${PREV_W}" height="${PREV_H}" fill="url(#abp-fade)"/>` +
            `<g transform="translate(20, 134)">${renderTopicIcon(kind, rng, pal)}</g>` +
            `<text x="78" y="164" font-family="'Noto Sans Mono', monospace" font-size="15.5" font-weight="800" fill="${pal.fg}" fill-opacity="0.94">${escapeXml(cleanTitle)}</text>` +
            `<line x1="22" y1="184" x2="${PREV_W - 22}" y2="184" stroke="${pal.fg}" stroke-opacity="0.14" stroke-width="1"/>` +
            `<text x="78" y="179" font-family="'Noto Sans Mono', monospace" font-size="9.5" fill="${pal.sub}" fill-opacity="0.86">${escapeXml(cleanSub)}</text>`;

        return (
            `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PREV_W} ${PREV_H}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${escapeXml(cleanTitle)} handdrawn banner preview">` +
            `<defs>${washGrad}${fadeGrad}</defs>` +
            `<rect width="${PREV_W}" height="${PREV_H}" fill="${pal.bg}"/>` +
            `<rect width="${PREV_W}" height="${PREV_H * 0.76}" fill="url(#abp-wash)"/>` +
            scene +
            crest +
            `</svg>`
        );
    }

    function toDataUri(nodeOrKey) {
        const svg = buildPreviewSvg(nodeOrKey);
        return `data:image/svg+xml,${encodeURIComponent(svg)}`;
    }

    function renderMount(el) {
        if (!el) return;
        const theme = document.documentElement.getAttribute("data-theme") || "dark";
        const kind = el.getAttribute("data-banner-kind") || "archive";
        const seed = el.dataset.bannerSeed || (el.dataset.bannerSeed = "page-" + Math.random().toString(36).slice(2, 7));
        if (el.dataset.renderedTheme === theme && el.dataset.renderedKind === kind) return;
        el.dataset.renderedTheme = theme;
        el.dataset.renderedKind = kind;
        const bgSlot = el.querySelector(".archive-banner-bg");
        const iconSlot = el.querySelector(".archive-banner-icon");
        if (bgSlot) bgSlot.innerHTML = buildPageBannerSvg(seed);
        if (iconSlot) iconSlot.innerHTML = buildIconSvg(seed, kind);
    }

    function renderAllBanners() {
        document.querySelectorAll(".archive-banner[data-archive-banner]").forEach(renderMount);
    }

    function initArchiveBanner(signal) {
        renderAllBanners();

        if (!themeObserver && typeof MutationObserver === "function") {
            themeObserver = new MutationObserver((mutations) => {
                for (const mut of mutations) {
                    if (mut.type === "attributes" && mut.attributeName === "data-theme") {
                        renderAllBanners();
                        break;
                    }
                }
            });
            themeObserver.observe(document.documentElement, {
                attributes: true,
                attributeFilter: ["data-theme"]
            });
        }

        if (signal) {
            signal.addEventListener("abort", () => {
                if (themeObserver) {
                    themeObserver.disconnect();
                    themeObserver = null;
                }
            }, { once: true });
        }
    }

    window.bsodArchiveBanner = {
        buildSvg: buildPageBannerSvg,
        buildIconSvg,
        buildPreviewSvg,
        toDataUri
    };

    window.bsodPageBanners = {
        resolveKind: resolveBannerKind,
        buildPreviewSvg,
        buildIconSvg,
        toDataUri,
        buildPageWashSvg: (kind, seed) => {
            const pal = readPalette();
            const rng = createRng(`bsod-page-wash|${kind}|${seed || "main"}`);
            const baseAlpha = pal.isLight ? 0.68 : 0.72;
            const washGrad = pal.isLight
                ? `<linearGradient id="pw-wash" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${pal.cyan}" stop-opacity="0.16"/><stop offset="45%" stop-color="${pal.link}" stop-opacity="0.15"/><stop offset="100%" stop-color="${pal.pink}" stop-opacity="0.14"/></linearGradient>`
                : `<linearGradient id="pw-wash" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${pal.cyan}" stop-opacity="0.12"/><stop offset="50%" stop-color="${pal.link}" stop-opacity="0.18"/><stop offset="100%" stop-color="${pal.pink}" stop-opacity="0.12"/></linearGradient>`;
            const fadeGrad = `<linearGradient id="pw-fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#000" stop-opacity="0"/><stop offset="42%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="${pal.bg}" stop-opacity="0.96"/></linearGradient>`;
            return (
                `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PAGE_W} ${PAGE_H}" preserveAspectRatio="xMidYMin slice" aria-hidden="true">` +
                `<defs>${washGrad}${fadeGrad}</defs>` +
                `<rect width="${PAGE_W}" height="${PAGE_H}" fill="url(#pw-wash)"/>` +
                drawTopicScene(kind, rng, PAGE_W, PAGE_H, pal, baseAlpha) +
                `<rect width="${PAGE_W}" height="${PAGE_H}" fill="url(#pw-fade)"/>` +
                `</svg>`
            );
        }
    };

    window.bsodHooks = window.bsodHooks || {};
    window.bsodHooks.archiveBanner = initArchiveBanner;

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => {
            initArchiveBanner(window.bsodCurrentSignal);
        });
    } else {
        initArchiveBanner(window.bsodCurrentSignal);
    }
})();
