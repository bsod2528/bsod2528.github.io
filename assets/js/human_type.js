(function () {
    // Physical QWERTY layout with realistic row stagger so typo weights reflect finger distance
    const KEY_ROWS = [
        { y: 0, offset: 0.0, keys: "1234567890-=" },
        { y: 1, offset: 0.5, keys: "qwertyuiop" },
        { y: 2, offset: 0.75, keys: "asdfghjkl;" },
        { y: 3, offset: 1.25, keys: "zxcvbnm,./" },
    ];

    const KEY_POS = new Map();
    for (const row of KEY_ROWS) {
        for (let i = 0; i < row.keys.length; i++) {
            KEY_POS.set(row.keys[i], { x: row.offset + i, y: row.y });
        }
    }

    const NEIGHBORS_CACHE = new Map();
    function getWeightedNeighbors(ch) {
        const lower = ch.toLowerCase();
        if (NEIGHBORS_CACHE.has(lower)) return NEIGHBORS_CACHE.get(lower);

        const pos = KEY_POS.get(lower);
        if (!pos) {
            NEIGHBORS_CACHE.set(lower, []);
            return [];
        }

        const out = [];
        for (const [other, oPos] of KEY_POS.entries()) {
            if (other === lower) continue;
            const dx = oPos.x - pos.x;
            const dy = oPos.y - pos.y;
            const dist = Math.hypot(dx, dy);
            // Strictly adjacent keys only (same-row neighbors dist=1.0, upper/lower stagger <=1.25)
            if (dist <= 1.26) {
                // Favor same-row horizontal slips (e.g. n -> b/m) over cross-row slips (n -> h/j)
                const weight = (dy === 0 ? 1.8 : 0.75) / Math.pow(dist, 3);
                out.push({ key: other, weight });
            }
        }
        NEIGHBORS_CACHE.set(lower, out);
        return out;
    }

    const BAG_KEY = "bsod-type-bag";
    let memoryBag = [];

    function randBetween(min, max) {
        return min + Math.random() * (max - min);
    }

    function nextMode() {
        let bag = null;
        try {
            const raw = sessionStorage.getItem(BAG_KEY);
            if (raw) bag = JSON.parse(raw);
        } catch {}

        if (!Array.isArray(bag) || bag.length === 0) {
            bag = memoryBag.length ? memoryBag : ["typo", "pace", "clean", "typo"];
            for (let i = bag.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                const tmp = bag[i];
                bag[i] = bag[j];
                bag[j] = tmp;
            }
        }

        const picked = bag.shift();
        memoryBag = bag;
        try {
            sessionStorage.setItem(BAG_KEY, JSON.stringify(bag));
        } catch {}
        return picked;
    }

    function pickWrongChar(expected) {
        const lower = expected.toLowerCase();
        const list = getWeightedNeighbors(lower);
        if (!list.length) return null;

        let total = 0;
        for (const item of list) total += item.weight;
        let r = Math.random() * total;
        let chosen = list[0].key;
        for (const item of list) {
            r -= item.weight;
            if (r <= 0) {
                chosen = item.key;
                break;
            }
        }
        return expected !== lower ? chosen.toUpperCase() : chosen;
    }

    // 128 WPM -> (128 * 5) chars/min = 10.67 chars/sec -> ~93.75 ms/char baseline
    function buildTimeline(text, wpm) {
        const baseMs = 60000 / ((wpm || 128) * 5);
        const mode = nextMode();

        const steps = [];
        let buffer = "";
        const pauseIdx = text.indexOf(" ");

        // Allow 1-2 natural typos inside mapped keys when in typo mode
        const typoSlots = new Set();
        if (mode === "typo" && text.length >= 6) {
            const candidates = [];
            for (let i = 2; i < text.length - 1; i++) {
                if (getWeightedNeighbors(text[i]).length > 0) {
                    candidates.push(i);
                }
            }
            if (candidates.length > 0) {
                const first = candidates[Math.floor(Math.random() * candidates.length)];
                typoSlots.add(first);
                if (Math.random() < 0.35 && candidates.length > 3) {
                    const far = candidates.filter((idx) => Math.abs(idx - first) > 4);
                    if (far.length > 0) {
                        typoSlots.add(far[Math.floor(Math.random() * far.length)]);
                    }
                }
            }
        }

        // In pace mode, start deliberately slower, pause mid-command, then burst fast
        let paceFactor = mode === "pace" ? randBetween(1.38, 1.62) : randBetween(0.9, 1.05);

        for (let i = 0; i < text.length; i++) {
            const ch = text[i];

            if (mode === "pace" && pauseIdx !== -1 && i === pauseIdx + 1) {
                steps.push({ text: buffer, delay: Math.round(randBetween(340, 480)) });
                paceFactor = randBetween(0.62, 0.76);
            }

            let delay = baseMs * paceFactor * randBetween(0.76, 1.22);
            if ("./- ".includes(ch)) {
                delay *= randBetween(1.08, 1.38);
            }

            if (typoSlots.has(i)) {
                const canTranspose =
                    i + 1 < text.length &&
                    text[i] !== text[i + 1] &&
                    /[a-z]/i.test(text[i]) &&
                    /[a-z]/i.test(text[i + 1]) &&
                    Math.random() < 0.28;

                if (canTranspose) {
                    // 128 WPM hand-order slip: e.g. "st" -> "ts", pause, backspace twice, fix
                    buffer += text[i + 1];
                    steps.push({ text: buffer, delay: Math.round(delay) });
                    buffer += ch;
                    steps.push({
                        text: buffer,
                        delay: Math.round(baseMs * randBetween(0.68, 0.92)),
                    });
                    steps.push({
                        text: buffer,
                        delay: Math.round(randBetween(220, 340)),
                    });
                    buffer = buffer.slice(0, -1);
                    steps.push({
                        text: buffer,
                        delay: Math.round(randBetween(78, 110)),
                    });
                    buffer = buffer.slice(0, -1);
                    steps.push({
                        text: buffer,
                        delay: Math.round(randBetween(82, 115)),
                    });
                    delay = baseMs * randBetween(0.95, 1.22);
                } else {
                    const wrong = pickWrongChar(ch);
                    if (wrong) {
                        const overshoot = i + 1 < text.length && Math.random() < 0.45;
                        buffer += wrong;
                        steps.push({ text: buffer, delay: Math.round(delay) });

                        if (overshoot) {
                            buffer += text[i + 1];
                            steps.push({
                                text: buffer,
                                delay: Math.round(baseMs * randBetween(0.78, 1.04)),
                            });
                        }

                        // Human noticing pause before backspacing so the typo reads clearly
                        steps.push({
                            text: buffer,
                            delay: Math.round(randBetween(220, 340)),
                        });

                        if (overshoot) {
                            buffer = buffer.slice(0, -1);
                            steps.push({
                                text: buffer,
                                delay: Math.round(randBetween(78, 112)),
                            });
                        }

                        buffer = buffer.slice(0, -1);
                        steps.push({
                            text: buffer,
                            delay: Math.round(randBetween(82, 118)),
                        });

                        delay = baseMs * randBetween(0.95, 1.25);
                    }
                }
            }

            buffer += ch;
            steps.push({ text: buffer, delay: Math.round(delay) });
        }

        return { mode, steps };
    }

    window.humanType = function humanType(el, text, options) {
        const opts = options || {};

        if (!el) {
            return { cancel: function () {} };
        }

        const timeline = buildTimeline(text, opts.wpm || 128);
        const steps = timeline.steps;
        let timer = null;
        let cancelled = false;
        let stepIdx = 0;

        el.textContent = "";
        if (typeof opts.onStart === "function") opts.onStart(timeline.mode);

        function next() {
            if (cancelled) return;
            if (stepIdx >= steps.length) {
                if (typeof opts.onDone === "function") opts.onDone(timeline.mode);
                return;
            }
            const cur = steps[stepIdx++];
            el.textContent = cur.text;
            const wait = stepIdx < steps.length ? steps[stepIdx].delay : 0;
            if (wait > 0) {
                timer = setTimeout(next, wait);
            } else {
                if (typeof opts.onDone === "function") opts.onDone(timeline.mode);
            }
        }

        const initialPause = typeof opts.initialDelay === "number" ? opts.initialDelay : 190;
        timer = setTimeout(next, initialPause);

        return {
            cancel: function () {
                cancelled = true;
                if (timer !== null) {
                    clearTimeout(timer);
                    timer = null;
                }
            },
        };
    };
})();
