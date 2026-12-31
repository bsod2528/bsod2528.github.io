(function () {
    function hashSeed(str) {
        let h = 2166136261 >>> 0;
        for (let i = 0; i < str.length; i += 1) {
            h ^= str.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return h >>> 0;
    }

    function createRng(seedStr) {
        let a = hashSeed(String(seedStr || "bsod-doodle")) || 1;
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

    function pick(rng, arr) {
        return arr[Math.floor(rng() * arr.length)];
    }

    function shuffle(rng, arr) {
        const copy = arr.slice();
        for (let i = copy.length - 1; i > 0; i -= 1) {
            const j = Math.floor(rng() * (i + 1));
            const tmp = copy[i];
            copy[i] = copy[j];
            copy[j] = tmp;
        }
        return copy;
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

    function makeSketchPolyline(rng, pts, jitter) {
        if (pts.length < 2) return "";
        const j = jitter ?? 1.5;
        const wobbled = [];
        for (let i = 0; i < pts.length - 1; i += 1) {
            const [x1, y1] = pts[i];
            const [x2, y2] = pts[i + 1];
            const dist = Math.hypot(x2 - x1, y2 - y1);
            const steps = Math.max(2, Math.min(9, Math.round(dist / 18)));
            for (let s = 0; s < steps; s += 1) {
                const t = s / steps;
                const scale = s === 0 ? 0.35 : 1;
                const px = x1 + (x2 - x1) * t + (rng() - 0.5) * j * 2 * scale;
                const py = y1 + (y2 - y1) * t + (rng() - 0.5) * j * 2 * scale;
                wobbled.push([px, py]);
            }
        }
        const last = pts[pts.length - 1];
        wobbled.push([last[0] + (rng() - 0.5) * j, last[1] + (rng() - 0.5) * j]);
        return smoothPath(wobbled, false);
    }

    function buildDoubleStroke(pts, rng, cls, width, jitter, closed) {
        const j = jitter ?? 1.6;
        const p1 = pts.map(([x, y]) => [x + (rng() - 0.5) * j, y + (rng() - 0.5) * j]);
        const p2 = pts.map(([x, y]) => [x + (rng() - 0.5) * (j * 1.45), y + (rng() - 0.5) * (j * 1.45)]);
        const d1 = smoothPath(p1, closed);
        const d2 = smoothPath(p2, closed);
        return (
            `<path class="${cls}" d="${d1}" fill="none" stroke="currentColor" stroke-width="${f(width)}" stroke-linecap="round" stroke-linejoin="round"/>` +
            `<path class="mv-doodle-ink--ghost" d="${d2}" fill="none" stroke="currentColor" stroke-width="${f(Math.max(0.95, width * 0.72))}" stroke-linecap="round" stroke-linejoin="round"/>`
        );
    }

    function sketchEllipsePath(rng, cx, cy, rx, ry, segs, wobbleAmt) {
        const count = segs || 13;
        const wob = wobbleAmt ?? 0.16;
        const pts = [];
        const rot = (rng() - 0.5) * 0.5;
        const cosR = Math.cos(rot);
        const sinR = Math.sin(rot);
        for (let i = 0; i <= count + 1; i += 1) {
            const ang = (i / count) * Math.PI * 2;
            const rJ = 1 + (rng() - 0.5) * wob;
            const lx = Math.cos(ang) * rx * rJ;
            const ly = Math.sin(ang) * ry * rJ;
            pts.push([cx + lx * cosR - ly * sinR, cy + lx * sinR + ly * cosR]);
        }
        return smoothPath(pts, false);
    }

    function drawHandStar(rng, cx, cy, r, cls) {
        const arm = r * (0.85 + rng() * 0.3);
        const tilt = (rng() - 0.5) * 0.25;
        const dx1 = Math.cos(tilt) * arm;
        const dy1 = Math.sin(tilt) * arm;
        const dx2 = -Math.sin(tilt) * arm;
        const dy2 = Math.cos(tilt) * arm;
        const d1 = makeSketchPolyline(rng, [[cx - dx1, cy - dy1], [cx + dx1, cy + dy1]], 1.0);
        const d2 = makeSketchPolyline(rng, [[cx - dx2, cy - dy2], [cx + dx2, cy + dy2]], 1.0);
        const diag = arm * (0.44 + rng() * 0.16);
        let extra = "";
        if (r >= 5.2) {
            const d3 = makeSketchPolyline(rng, [[cx - diag, cy - diag], [cx + diag, cy + diag]], 0.8);
            const d4 = makeSketchPolyline(rng, [[cx + diag, cy - diag], [cx - diag, cy + diag]], 0.8);
            extra = `<path class="${cls}" d="${d3} ${d4}" fill="none" stroke="currentColor" stroke-width="1.05" stroke-linecap="round"/>`;
        }
        return `<path class="${cls}" d="${d1} ${d2}" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/>${extra}`;
    }

    function drawHandArrow(rng, x1, y1, x2, y2, cls) {
        const mx = (x1 + x2) / 2 + (rng() - 0.5) * 24;
        const my = (y1 + y2) / 2 + (rng() - 0.5) * 22;
        const body = smoothPath([[x1, y1], [mx, my], [x2, y2]], false);
        const ang = Math.atan2(y2 - my, x2 - mx);
        const headLen = 7 + rng() * 4.5;
        const spread = 0.48 + rng() * 0.2;
        const hx1 = x2 - Math.cos(ang - spread) * headLen;
        const hy1 = y2 - Math.sin(ang - spread) * headLen;
        const hx2 = x2 - Math.cos(ang + spread) * (headLen * (0.85 + rng() * 0.25));
        const hy2 = y2 - Math.sin(ang + spread) * (headLen * (0.85 + rng() * 0.25));
        const head = makeSketchPolyline(rng, [[hx1, hy1], [x2, y2], [hx2, hy2]], 1.0);
        return (
            `<path class="${cls}" d="${body}" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>` +
            `<path class="${cls}" d="${head}" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`
        );
    }

    function motifCursiveLoops(rng, x, y, w, h, accents) {
        const startX = x + 18 + rng() * 14;
        const endX = x + w - 18 - rng() * 12;
        const slope = (rng() - 0.5) * Math.min(18, h * 0.24);
        const cy = y + h * (0.48 + (rng() - 0.5) * 0.12);
        const loopCount = Math.max(3, Math.floor((endX - startX) / 42));
        const pts = [[startX - 8, cy + (rng() - 0.5) * 10]];
        let curX = startX;
        const avgStep = (endX - startX) / loopCount;
        for (let i = 0; i < loopCount; i += 1) {
            const t = i / loopCount;
            const stepW = avgStep * (0.72 + rng() * 0.58);
            const rx = stepW * (0.36 + rng() * 0.22);
            const ry = Math.min(24, Math.max(10, h * (0.2 + rng() * 0.18)));
            const baseY = cy + slope * (t - 0.5);
            const tilt = stepW * (0.14 + rng() * 0.2);
            pts.push([curX + stepW * 0.25, baseY + ry * 0.45]);
            pts.push([curX + stepW * 0.55 + tilt, baseY - ry]);
            pts.push([curX + stepW * 0.55 - rx * 0.55, baseY - ry * 0.35]);
            pts.push([curX + stepW * 0.85, baseY + ry * 0.6]);
            curX += stepW;
        }
        pts.push([Math.min(x + w - 12, curX + 12), cy + slope * 0.5 + (rng() - 0.5) * 12]);
        const cls = pick(rng, accents);
        let out = buildDoubleStroke(pts, rng, cls, 1.5, 1.4, false);
        out += drawHandStar(rng, x + 22 + rng() * Math.max(12, w - 44), y + 12 + rng() * Math.max(8, h - 24), 4.5 + rng() * 2.5, pick(rng, accents));
        return out;
    }

    function motifConstellation(rng, x, y, w, h, accents) {
        const count = h >= 120 ? 5 : 4;
        const nodes = [];
        for (let i = 0; i < count; i += 1) {
            const nx = x + 22 + ((i + 0.2 + rng() * 0.6) / count) * Math.max(30, w - 44);
            const ny = y + 14 + rng() * Math.max(12, h - 28);
            nodes.push([nx, ny]);
        }
        let edges = "";
        for (let i = 0; i < nodes.length - 1; i += 1) {
            edges += `<path class="mv-doodle-ink--base" d="${makeSketchPolyline(rng, [nodes[i], nodes[i + 1]], 1.8)}" fill="none" stroke="currentColor" stroke-width="1.2" stroke-dasharray="3 4" stroke-linecap="round"/>`;
        }
        const anchor = nodes[Math.floor(rng() * nodes.length)];
        const ring = sketchEllipsePath(rng, anchor[0], anchor[1], 10 + rng() * 4.5, 8.5 + rng() * 4.5, 12, 0.22);
        const marks = nodes.map((pt, i) => (
            i % 2 === 0
                ? drawHandStar(rng, pt[0], pt[1], 4.2 + rng() * 3.5, pick(rng, accents))
                : `<path class="${pick(rng, accents)}" d="${sketchEllipsePath(rng, pt[0], pt[1], 3.4, 3.1, 8, 0.2)}" fill="none" stroke="currentColor" stroke-width="1.4"/>`
        )).join("");
        return edges + `<path class="${pick(rng, accents)}" d="${ring}" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/>` + marks;
    }

    function motifSketchWave(rng, x, y, w, h, accents) {
        const startX = x + 16;
        const span = Math.max(44, w - 32);
        const cy = y + h * (0.48 + (rng() - 0.5) * 0.08);
        const maxA = Math.min(28, Math.max(9, h * 0.36));
        const pts = [];
        const steps = 28;
        const pCenter1 = 0.22 + rng() * 0.25;
        const pCenter2 = 0.58 + rng() * 0.25;
        for (let i = 0; i <= steps; i += 1) {
            const t = i / steps;
            const env1 = Math.exp(-Math.pow((t - pCenter1) / 0.17, 2));
            const env2 = Math.exp(-Math.pow((t - pCenter2) / 0.14, 2));
            const amp = (0.16 + 0.84 * (env1 + 0.72 * env2)) * maxA;
            const dir = i % 2 === 0 ? -1 : 1;
            const jitterAmp = 0.35 + rng() * 0.78;
            pts.push([startX + t * span + (rng() - 0.5) * 2.5, cy + dir * amp * jitterAmp]);
        }
        const baseline = makeSketchPolyline(rng, [[startX - 5, cy], [startX + span + 5, cy]], 1.4);
        const cls = pick(rng, accents);
        let ticks = "";
        for (let t = 0; t <= 4; t += 1) {
            const tx = startX + (t / 4) * span + (rng() - 0.5) * 8;
            ticks += `<path class="mv-doodle-ink--ghost" d="${makeSketchPolyline(rng, [[tx, cy - 4 - rng() * 3], [tx, cy + 4 + rng() * 3]], 0.9)}" fill="none" stroke="currentColor" stroke-width="1"/>`;
        }
        return (
            `<path class="mv-doodle-ink--ghost" d="${baseline}" fill="none" stroke="currentColor" stroke-width="1.05" stroke-dasharray="3 5" stroke-linecap="round"/>` +
            ticks +
            buildDoubleStroke(pts, rng, cls, 1.5, 1.3, false)
        );
    }

    function motifSpiralCoils(rng, x, y, w, h, accents) {
        const cx = x + w * (0.4 + rng() * 0.2);
        const cy = y + h * 0.5;
        const turns = 2.5 + rng() * 1.4;
        const maxR = Math.min(w * 0.26, h * 0.38, 44);
        const pts = [];
        const segs = 34;
        for (let i = 0; i <= segs; i += 1) {
            const t = i / segs;
            const ang = t * turns * Math.PI * 2 + rng() * 0.12;
            const rr = (3 + t * maxR) * (0.94 + rng() * 0.12);
            pts.push([cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr * 0.84]);
        }
        const cls = pick(rng, accents);
        let out = buildDoubleStroke(pts, rng, cls, 1.45, 1.25, false);
        const leftX = cx - maxR - 34;
        const rightX = cx + maxR + 34;
        if (leftX > x + 16) {
            out += drawHandStar(rng, leftX + rng() * 12, cy + (rng() - 0.5) * 18, 4.5, pick(rng, accents));
        }
        if (rightX < x + w - 16) {
            out += drawHandArrow(rng, rightX, cy + (rng() - 0.5) * 18, cx + maxR * 0.85, cy + (rng() - 0.5) * 8, "mv-doodle-ink--base");
        }
        return out;
    }

    function motifCircuitHatch(rng, x, y, w, h, accents) {
        const bw = Math.min(82, Math.max(44, w * 0.34));
        const bh = Math.min(50, Math.max(26, h * 0.48));
        const bx = x + (w - bw) * (0.42 + rng() * 0.16);
        const by = y + (h - bh) * 0.5;
        const cls = pick(rng, accents);
        const corners = [
            [[bx - 5, by], [bx + bw + 5, by + (rng() - 0.5) * 3]],
            [[bx + bw, by - 4], [bx + bw + (rng() - 0.5) * 3, by + bh + 4]],
            [[bx + bw + 5, by + bh], [bx - 4, by + bh + (rng() - 0.5) * 3]],
            [[bx, by + bh + 4], [bx + (rng() - 0.5) * 3, by - 5]]
        ];
        const box = corners.map((line) => (
            buildDoubleStroke(line, rng, cls, 1.35, 1.8, false)
        )).join("");
        let hatch = "";
        const stripeStep = 10;
        for (let d = stripeStep; d < bw + bh; d += stripeStep) {
            const xA = Math.min(bx + bw - 3, bx + d);
            const yA = d > bw ? by + (d - bw) + 3 : by + 3;
            const xB = d > bh ? bx + (d - bh) + 3 : bx + 3;
            const yB = Math.min(by + bh - 3, by + d);
            if (xA > xB && yB > yA && rng() > 0.25) {
                hatch += `<path class="mv-doodle-ink--ghost" d="${makeSketchPolyline(rng, [[xA, yA], [xB, yB]], 1.4)}" fill="none" stroke="currentColor" stroke-width="1.05" stroke-linecap="round"/>`;
            }
        }
        const pinMidY = by + bh * 0.5;
        const resPts = [[x + 16, pinMidY]];
        const rStart = x + 22;
        const rEnd = bx - 6;
        if (rEnd - rStart > 28) {
            for (let i = 0; i <= 4; i += 1) {
                const rx = rStart + (i / 4) * (rEnd - rStart);
                const ry = pinMidY + (i === 0 || i === 4 ? 0 : (i % 2 === 0 ? -5 : 5));
                resPts.push([rx, ry]);
            }
        }
        resPts.push([bx, pinMidY]);
        const rightPin = makeSketchPolyline(rng, [[bx + bw, pinMidY], [x + w - 16, pinMidY]], 1.7);
        return (
            hatch +
            box +
            `<path class="mv-doodle-ink--base" d="${makeSketchPolyline(rng, resPts, 1.4)} ${rightPin}" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/>`
        );
    }

    function motifCloudCrescent(rng, x, y, w, h, accents) {
        const cx = x + w * (0.44 + rng() * 0.14);
        const cy = y + h * 0.5;
        const r = Math.min(24, Math.max(13, h * 0.26));
        const moonPts = [];
        for (let i = 0; i <= 10; i += 1) {
            const ang = -Math.PI * 0.72 + (i / 10) * Math.PI * 1.44;
            moonPts.push([cx + Math.cos(ang) * r + (rng() - 0.5) * 1.4, cy + Math.sin(ang) * r + (rng() - 0.5) * 1.4]);
        }
        for (let i = 10; i >= 0; i -= 1) {
            const ang = -Math.PI * 0.72 + (i / 10) * Math.PI * 1.44;
            moonPts.push([cx + r * 0.44 + Math.cos(ang) * r * 0.74, cy + Math.sin(ang) * r * 0.9]);
        }
        const cls = pick(rng, accents);
        const orbit = sketchEllipsePath(rng, cx, cy, Math.min(w * 0.36, r * 3.1), Math.min(h * 0.34, r * 1.55), 16, 0.16);
        let out = `<path class="mv-doodle-ink--ghost" d="${orbit}" fill="none" stroke="currentColor" stroke-width="1.15" stroke-dasharray="3 5" stroke-linecap="round"/>`;
        out += `<path class="${cls}" d="${smoothPath(moonPts, true)}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>`;
        out += drawHandStar(rng, cx + r + Math.min(36, w * 0.16), cy - r * 0.55, 5.5, pick(rng, accents));
        out += drawHandStar(rng, cx - r - Math.min(36, w * 0.16), cy + r * 0.42, 4.5, pick(rng, accents));
        return out;
    }

    function motifDoodleLasso(rng, x, y, w, h, accents) {
        const cx = x + w * 0.5;
        const cy = y + h * 0.5;
        const rx = Math.min(w * 0.32, 74);
        const ry = Math.min(h * 0.32, 30);
        const cls = pick(rng, accents);
        const ring1 = sketchEllipsePath(rng, cx - 8, cy + 2, rx, ry, 14, 0.24);
        const ring2 = sketchEllipsePath(rng, cx + 6, cy - 3, rx * 0.84, ry * 0.88, 14, 0.28);
        let out = `<path class="${cls}" d="${ring1}" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round"/>`;
        out += `<path class="mv-doodle-ink--ghost" d="${ring2}" fill="none" stroke="currentColor" stroke-width="1.15" stroke-linecap="round"/>`;
        out += drawHandStar(rng, cx + rx * 0.55, cy - ry * 0.75, 4.5, pick(rng, accents));
        out += drawHandArrow(rng, x + 22, cy + ry * 0.75, cx - rx * 0.72, cy + 4, "mv-doodle-ink--base");
        return out;
    }

    function motifZigzagSketch(rng, x, y, w, h, accents) {
        const teeth = Math.max(5, Math.floor(w / 28));
        const startX = x + 18;
        const span = Math.max(40, w - 36);
        const cy = y + h * 0.5;
        const maxAmp = Math.min(18, Math.max(7, h * 0.26));
        const pts = [];
        for (let i = 0; i <= teeth; i += 1) {
            const px = startX + (i / teeth) * span + (rng() - 0.5) * 7;
            const py = cy + (i % 2 === 0 ? -1 : 1) * maxAmp * (0.55 + rng() * 0.75);
            pts.push([px, py]);
        }
        const cls = pick(rng, accents);
        return buildDoubleStroke(pts, rng, cls, 1.45, 1.4, false);
    }

    function drawCornerTicks(rng, w, h) {
        const pad = 7;
        const arm = Math.min(14, Math.max(7, Math.min(w, h) * 0.14));
        const ticks = [
            [[pad, pad + arm], [pad, pad], [pad + arm, pad]],
            [[w - pad - arm, pad], [w - pad, pad], [w - pad, pad + arm]],
            [[pad, h - pad - arm], [pad, h - pad], [pad + arm, h - pad]],
            [[w - pad - arm, h - pad], [w - pad, h - pad], [w - pad, h - pad - arm]]
        ];
        return ticks.map((pts) => (
            `<path class="mv-doodle-ink--ghost" d="${makeSketchPolyline(rng, pts, 1.0)}" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>`
        )).join("");
    }

    function drawScatterSpecks(rng, w, h, accents) {
        const area = w * h;
        const count = Math.min(12, Math.max(3, Math.round(area / 6800)));
        let out = "";
        for (let i = 0; i < count; i += 1) {
            const sx = 14 + rng() * Math.max(8, w - 28);
            const sy = 12 + rng() * Math.max(8, h - 24);
            const roll = rng();
            if (roll < 0.42) {
                out += `<circle class="mv-doodle-ink--ghost" cx="${f(sx)}" cy="${f(sy)}" r="${f(1.1 + rng() * 1.4)}" fill="currentColor"/>`;
            } else if (roll < 0.76) {
                out += `<path class="mv-doodle-ink--base" d="${sketchEllipsePath(rng, sx, sy, 2.8 + rng() * 1.8, 2.5 + rng() * 1.8, 7, 0.22)}" fill="none" stroke="currentColor" stroke-width="1.05"/>`;
            } else {
                out += drawHandStar(rng, sx, sy, 3 + rng() * 1.8, pick(rng, accents));
            }
        }
        return out;
    }

    const ALL_MOTIFS = [
        motifSketchWave,
        motifConstellation,
        motifCursiveLoops,
        motifSpiralCoils,
        motifCircuitHatch,
        motifCloudCrescent,
        motifDoodleLasso,
        motifZigzagSketch
    ];

    function renderVaultDoodleSvg(slot) {
        const w = Math.max(64, Math.round(slot.w || 220));
        const h = Math.max(36, Math.round(slot.h || 100));
        const sig = String(slot.signature || "");
        const masterRng = createRng(`deck|${sig}`);
        const masterDeck = shuffle(masterRng, ALL_MOTIFS);
        const slotIndex = Number(slot.slotIndex) || 0;
        const rng = createRng(`${sig}|${slot.col}|${slotIndex}|${Math.round(w / 10)}|${Math.round(h / 10)}`);
        const accents = ["mv-doodle-ink--cyan", "mv-doodle-ink--pink", "mv-doodle-ink--violet", "mv-doodle-ink--base"];

        let layers = drawCornerTicks(rng, w, h) + drawScatterSpecks(rng, w, h, accents);

        const padY = h < 70 ? 4 : 10;
        const usableH = Math.max(28, h - padY * 2);
        const bands = h < 92 ? 1 : Math.min(3, Math.max(1, Math.round(usableH / 106)));
        const bandH = usableH / bands;
        const motifStart = slotIndex * 3;

        for (let b = 0; b < bands; b += 1) {
            const by = padY + b * bandH;
            const fn = masterDeck[(motifStart + b) % masterDeck.length];
            layers += fn(rng, 0, by, w, bandH, accents);
        }

        if (h >= 170 && w >= 150) {
            const x1 = w * (0.22 + rng() * 0.16);
            const x2 = w * (0.62 + rng() * 0.16);
            const yMid = padY + bandH * 0.94;
            layers += drawHandArrow(rng, x1, yMid - 8, x2, yMid + 14, "mv-doodle-ink--ghost");
        }

        return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" preserveAspectRatio="none" aria-hidden="true">${layers}</svg>`;
    }

    window.bsodRenderVaultDoodleSvg = renderVaultDoodleSvg;
})();
