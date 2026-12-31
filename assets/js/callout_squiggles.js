(function () {
    const TARGET_SELECTOR = ".info, .caption, .warning, .date-added, .deprecated";
    const TILE_W = 260;
    const TILE_H = 132;

    const sessionSalt = Math.random().toString(36).slice(2, 10);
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
        let a = hashSeed(String(seedStr || "sq")) || 1;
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

    function seamlessWavePath(rng, baseY, amp, segs) {
        const edgeY = baseY + (rng() - 0.5) * 4;
        const pts = [[0, edgeY]];
        for (let i = 1; i < segs; i += 1) {
            const x = (i / segs) * TILE_W + (rng() - 0.5) * 8;
            const y = baseY + (rng() - 0.5) * amp * 2;
            pts.push([x, y]);
        }
        pts.push([TILE_W, edgeY]);

        let d = `M ${f(pts[0][0])} ${f(pts[0][1])}`;
        for (let i = 1; i < pts.length - 1; i += 1) {
            const mx = (pts[i][0] + pts[i + 1][0]) / 2;
            const my = (pts[i][1] + pts[i + 1][1]) / 2;
            d += ` Q ${f(pts[i][0])} ${f(pts[i][1])} ${f(mx)} ${f(my)}`;
        }
        d += ` L ${f(pts[pts.length - 1][0])} ${f(pts[pts.length - 1][1])}`;
        return d;
    }

    function miniSketchMark(rng, cx, cy, color, alpha) {
        if (rng() < 0.55) {
            const arm = 2.6 + rng() * 1.8;
            return (
                `<path d="M ${f(cx - arm)} ${f(cy + (rng() - 0.5) * 1.2)} L ${f(cx + arm)} ${f(cy + (rng() - 0.5) * 1.2)} ` +
                `M ${f(cx + (rng() - 0.5) * 1.2)} ${f(cy - arm)} L ${f(cx + (rng() - 0.5) * 1.2)} ${f(cy + arm)}" ` +
                `fill="none" stroke="${color}" stroke-opacity="${f(alpha * 0.9)}" stroke-width="1" stroke-linecap="round"/>`
            );
        }
        return `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(1 + rng() * 1)}" fill="${color}" fill-opacity="${f(alpha * 0.75)}"/>`;
    }

    function buildSquiggleDataUri(seedStr, color, alpha) {
        const rng = createRng(seedStr);
        const tracks = [22, 66, 108];
        let body = "";

        tracks.forEach((baseY) => {
            const yShift = baseY + (rng() - 0.5) * 8;
            const amp = 5 + rng() * 5.5;
            const segs = 4 + Math.floor(rng() * 3);
            const sw = 1.0 + rng() * 0.35;
            const d1 = seamlessWavePath(rng, yShift, amp, segs);
            body += `<path d="${d1}" fill="none" stroke="${color}" stroke-opacity="${alpha.toFixed(3)}" stroke-width="${f(sw)}" stroke-linecap="round"/>`;
            if (rng() > 0.35) {
                const d2 = seamlessWavePath(rng, yShift + (rng() - 0.5) * 4, amp * 0.75, segs);
                body += `<path d="${d2}" fill="none" stroke="${color}" stroke-opacity="${(alpha * 0.45).toFixed(3)}" stroke-width="${f(sw * 0.75)}" stroke-dasharray="6 9" stroke-linecap="round"/>`;
            }
        });

        const markCount = 3 + Math.floor(rng() * 3);
        for (let m = 0; m < markCount; m += 1) {
            const mx = 18 + rng() * (TILE_W - 36);
            const my = 12 + rng() * (TILE_H - 24);
            body += miniSketchMark(rng, mx, my, color, alpha);
        }

        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${TILE_W}" height="${TILE_H}" viewBox="0 0 ${TILE_W} ${TILE_H}">${body}</svg>`;
        return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
    }

    function applyToElement(el, idx, themeKey) {
        if (!el) return;
        const styles = window.getComputedStyle(el);
        const color = styles.getPropertyValue("--sq-color").trim();
        const alphaRaw = parseFloat(styles.getPropertyValue("--sq-opacity").trim());
        const alpha = Number.isFinite(alphaRaw) && alphaRaw > 0 ? alphaRaw : 0.09;
        if (!color) return;

        if (!el.dataset.bsodSqId) {
            el.dataset.bsodSqId = `${idx}-${Math.random().toString(36).slice(2, 6)}`;
        }
        const cacheKey = `${themeKey}|${color}|${alpha}|${el.dataset.bsodSqId}`;
        if (el.dataset.bsodSqRendered === cacheKey) return;
        el.dataset.bsodSqRendered = cacheKey;
        el.style.setProperty(
            "--squiggle-bg",
            buildSquiggleDataUri(`${sessionSalt}|${el.dataset.bsodSqId}`, color, alpha)
        );
    }

    function renderAllSquiggles() {
        const themeKey = document.documentElement.getAttribute("data-theme") || "dark";
        const boxes = document.querySelectorAll(TARGET_SELECTOR);
        boxes.forEach((el, idx) => applyToElement(el, idx, themeKey));
    }

    function initCalloutSquiggles(signal) {
        renderAllSquiggles();

        if (!themeObserver && typeof MutationObserver === "function") {
            themeObserver = new MutationObserver((mutations) => {
                for (const mut of mutations) {
                    if (mut.type === "attributes" && mut.attributeName === "data-theme") {
                        renderAllSquiggles();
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

    window.bsodHooks = window.bsodHooks || {};
    window.bsodHooks.calloutSquiggles = initCalloutSquiggles;

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => {
            initCalloutSquiggles(window.bsodCurrentSignal);
        });
    } else {
        initCalloutSquiggles(window.bsodCurrentSignal);
    }
})();
