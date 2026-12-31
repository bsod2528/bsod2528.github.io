(function () {
    let activeStatsCleanup = null;

    function initStats(signal) {
    if (typeof activeStatsCleanup === "function") {
        activeStatsCleanup();
        activeStatsCleanup = null;
    }
    const activeSignal = signal || window.bsodCurrentSignal;
    const page = document.getElementById("stats-page");
    const hasMusicStats = !!document.getElementById("stats-music-bar");
    if (!page && !hasMusicStats) return;

    const visualView = document.getElementById("stats-visual-view");
    const rawView = document.getElementById("stats-raw-view");
    const viewButtons = Array.from(document.querySelectorAll("[data-stats-mode]"));
    const termCmd = document.getElementById("term-cmd");
    const termBar = document.getElementById("term-path-bar");
    const termToggle = document.getElementById("term-path-toggle");
    const neoCard = document.getElementById("stats-neofetch");
    const neoArt = neoCard ? neoCard.querySelector(".stats-neo-art") : null;
    const neoLines = neoCard ? Array.from(neoCard.querySelectorAll(".stats-neo-lines > div")) : [];
    const rootEl = document.documentElement;
    const sysinfoCmd = (page && page.dataset.sysinfoCmd) || "./stats.sh --summary";
    let activeTyping = null;
    let revealTimer = null;
    let neoTimers = [];
    let tempUnfoldedForSysinfo = false;

    function syncTermToggle(isOpen) {
        if (!termToggle) return;
        termToggle.setAttribute("aria-expanded", String(isOpen));
        termToggle.setAttribute("title", isOpen ? "Fold terminal path" : "Unfold terminal path");
    }

    if (termToggle) {
        termToggle.addEventListener("click", () => {
            tempUnfoldedForSysinfo = false;
        }, activeSignal ? { signal: activeSignal } : undefined);
    }

    function resetNeofetch() {
        neoTimers.forEach((id) => clearTimeout(id));
        neoTimers = [];
        if (!neoCard) return;
        neoCard.classList.add("is-pending");
        neoCard.classList.remove("is-streaming");
        if (neoArt) neoArt.classList.remove("is-shown");
        neoLines.forEach((el) => el.classList.remove("is-shown"));
    }

    function populateNeofetch(immediate) {
        if (!neoCard) return;
        neoCard.classList.remove("is-pending");

        const items = [];
        if (neoArt) items.push(neoArt);
        items.push(...neoLines);

        if (immediate) {
            neoCard.classList.remove("is-streaming");
            items.forEach((el) => el.classList.add("is-shown"));
            return;
        }

        neoCard.classList.add("is-streaming");
        items.forEach((el, idx) => {
            const id = setTimeout(() => {
                el.classList.add("is-shown");
            }, idx * 36);
            neoTimers.push(id);
        });
    }

    function stopTyping() {
        if (revealTimer !== null) {
            clearTimeout(revealTimer);
            revealTimer = null;
        }
        if (activeTyping && typeof activeTyping.cancel === "function") {
            activeTyping.cancel();
            activeTyping = null;
        }
        if (termBar) termBar.classList.remove("is-typing");
    }

    function runSysinfoCommand(cmd) {
        stopTyping();
        resetNeofetch();
        if (!termCmd) return;

        // Open terminal drawer if folded so the command & typing remain visible
        const wasFolded = rootEl.getAttribute("data-path-folded") === "true";
        if (wasFolded) {
            tempUnfoldedForSysinfo = true;
            rootEl.removeAttribute("data-path-folded");
            syncTermToggle(true);
        }

        const run = () => {
            revealTimer = null;
            if (typeof window.humanType === "function") {
                activeTyping = window.humanType(termCmd, cmd, {
                    wpm: 128,
                    initialDelay: 180,
                    onStart: () => {
                        if (termBar) termBar.classList.add("is-typing");
                    },
                    onDone: () => {
                        activeTyping = null;
                        if (termBar) termBar.classList.remove("is-typing");
                        const enterId = setTimeout(() => populateNeofetch(false), 90);
                        neoTimers.push(enterId);
                    },
                });
            } else {
                termCmd.textContent = cmd;
                populateNeofetch(false);
            }
        };

        if (wasFolded) {
            revealTimer = setTimeout(run, 220);
        } else {
            run();
        }
    }

    function clearSysinfoCommand() {
        stopTyping();
        resetNeofetch();
        if (termCmd) termCmd.textContent = "";
        if (tempUnfoldedForSysinfo) {
            tempUnfoldedForSysinfo = false;
            if (localStorage.getItem("bsod-path-folded") === "1") {
                rootEl.setAttribute("data-path-folded", "true");
                syncTermToggle(false);
            }
        }
    }

    viewButtons.forEach((btn) => {
        btn.addEventListener("click", () => {
            const mode = btn.dataset.statsMode;
            viewButtons.forEach((b) => b.classList.toggle("active", b === btn));
            const isRaw = mode === "raw";
            if (visualView) visualView.hidden = isRaw;
            if (rawView) rawView.hidden = !isRaw;
            if (isRaw) {
                runSysinfoCommand(sysinfoCmd);
            } else {
                clearSysinfoCommand();
            }
        });
    });

    const codeGrid = document.getElementById("stats-code-grid");
    const sortButtons = Array.from(document.querySelectorAll("[data-code-sort]"));

    sortButtons.forEach((btn) => {
        btn.addEventListener("click", () => {
            if (!codeGrid) return;
            const key = btn.dataset.codeSort;
            sortButtons.forEach((b) => b.classList.toggle("active", b === btn));
            const rows = Array.from(codeGrid.querySelectorAll(".stats-code-row"));
            rows.sort((a, b) => Number(b.dataset[key]) - Number(a.dataset[key]));
            rows.forEach((r) => codeGrid.appendChild(r));
        });
    });

    const tooltip = document.getElementById("stats-tooltip");
    const dnaBar = document.getElementById("stats-dna-bar");
    const dnaSegments = Array.from(document.querySelectorAll(".stats-dna-seg"));
    const codeRows = Array.from(document.querySelectorAll(".stats-code-row"));

    function setActiveExt(ext) {
        if (dnaBar) dnaBar.classList.add("has-active");
        if (codeGrid) codeGrid.classList.add("has-active");
        dnaSegments.forEach((seg) => seg.classList.toggle("is-active", seg.dataset.ext === ext));
        codeRows.forEach((row) => row.classList.toggle("is-active", row.dataset.ext === ext));
    }

    function clearActiveExt() {
        if (dnaBar) dnaBar.classList.remove("has-active");
        if (codeGrid) codeGrid.classList.remove("has-active");
        dnaSegments.forEach((seg) => seg.classList.remove("is-active"));
        codeRows.forEach((row) => row.classList.remove("is-active"));
    }

    let lastTouchTime = 0;
    document.addEventListener("touchstart", () => {
        lastTouchTime = Date.now();
    }, activeSignal ? { passive: true, signal: activeSignal } : { passive: true });

    function hideTooltip() {
        if (!tooltip) return;
        tooltip.classList.remove("is-visible", "is-rich");
        tooltip.setAttribute("aria-hidden", "true");
    }

    function moveTooltip(e) {
        if (!tooltip) return;
        const point = e.touches && e.touches[0] ? e.touches[0] : e;
        if (typeof point.clientX !== "number" || typeof point.clientY !== "number") return;
        const vw = document.documentElement.clientWidth || window.innerWidth;
        const halfW = (tooltip.offsetWidth || 0) / 2;
        const minX = halfW + 8;
        const maxX = Math.max(minX, vw - halfW - 8);
        const x = Math.min(Math.max(point.clientX, minX), maxX);
        const tipH = tooltip.offsetHeight || 0;
        const y = Math.max(tipH + 8, point.clientY - 12);
        tooltip.style.left = `${x}px`;
        tooltip.style.top = `${y}px`;
    }

    function setRichTooltip(e, accentColor, headerText, rows) {
        if (!tooltip) return;
        const c = accentColor || "#9a63ff";
        tooltip.style.setProperty("--tip-color", c);
        tooltip.textContent = "";

        const head = document.createElement("div");
        head.className = "stats-tooltip-row";
        const headDot = document.createElement("span");
        headDot.className = "stats-tooltip-dot";
        headDot.style.backgroundColor = c;
        const headLabel = document.createElement("span");
        headLabel.textContent = headerText;
        head.appendChild(headDot);
        head.appendChild(headLabel);
        tooltip.appendChild(head);

        if (rows && rows.length > 0) {
            const list = document.createElement("div");
            list.className = "stats-tooltip-list";
            rows.forEach((r) => {
                const line = document.createElement("div");
                line.className = "stats-tooltip-row";
                const dot = document.createElement("span");
                dot.className = "stats-tooltip-dot";
                dot.style.backgroundColor = r.color || c;
                const txt = document.createElement("span");
                txt.textContent = r.text;
                line.appendChild(dot);
                line.appendChild(txt);
                list.appendChild(line);
            });
            tooltip.appendChild(list);
        }

        tooltip.classList.add("is-visible", "is-rich");
        tooltip.setAttribute("aria-hidden", "false");
        moveTooltip(e);
    }

    const SVG_NS = "http://www.w3.org/2000/svg";
    const DARK_CONTRIB_PALETTE = ["#9a63ff", "#ff869a", "#56d4dd", "#3fb950", "#f1e05a", "#e38c00"];
    const LIGHT_CONTRIB_PALETTE = ["#6428c8", "#c0004a", "#0b7a85", "#1a7f37", "#9a6700", "#bc4c00"];

    function getThemeColors() {
        const isLight = document.documentElement.getAttribute("data-theme") === "light";
        return {
            primary: isLight ? "#6428c8" : "#9a63ff",
            accent: isLight ? "#c0004a" : "#ff869a",
            muted: isLight ? "#7b6e91" : "#6b6578",
            palette: isLight ? LIGHT_CONTRIB_PALETTE : DARK_CONTRIB_PALETTE,
        };
    }

    function svgEl(tag, attrs, parent) {
        const el = document.createElementNS(SVG_NS, tag);
        if (attrs) {
            Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, String(v)));
        }
        if (parent) parent.appendChild(el);
        return el;
    }

    function niceAxisMax(val) {
        const n = Math.max(1, Math.ceil(Number(val) || 1));
        if (n <= 4) return 4;
        if (n <= 8) return 8;
        if (n <= 10) return 10;
        const pow = Math.pow(10, Math.floor(Math.log10(n)));
        const frac = n / pow;
        const step = frac <= 1.2 ? 1.2 : frac <= 1.5 ? 1.5 : frac <= 2 ? 2 : frac <= 2.5 ? 2.5 : frac <= 5 ? 5 : 10;
        return Math.ceil(step * pow);
    }

    function showTooltip(e, color, label, detail) {
        if (!tooltip) return;
        const c = color || "#9a63ff";
        tooltip.style.setProperty("--tip-color", c);
        tooltip.classList.remove("is-rich");
        tooltip.textContent = "";
        const dot = document.createElement("span");
        dot.className = "stats-tooltip-dot";
        dot.style.backgroundColor = c;
        const lbl = document.createElement("span");
        lbl.textContent = label;
        const det = document.createElement("span");
        det.textContent = detail;
        tooltip.appendChild(dot);
        tooltip.appendChild(lbl);
        tooltip.appendChild(det);
        tooltip.classList.add("is-visible");
        tooltip.setAttribute("aria-hidden", "false");
        moveTooltip(e);
    }

    dnaSegments.forEach((seg) => {
        seg.addEventListener("mouseenter", (e) => {
            setActiveExt(seg.dataset.ext);
            showTooltip(
                e,
                seg.dataset.color,
                seg.dataset.label,
                `· ${seg.dataset.lines} loc (${seg.dataset.pct}%)`
            );
        });

        seg.addEventListener("mousemove", moveTooltip);
        seg.addEventListener("mouseleave", () => {
            clearActiveExt();
            hideTooltip();
        });
    });

    codeRows.forEach((row) => {
        row.addEventListener("mouseenter", () => setActiveExt(row.dataset.ext));
        row.addEventListener("mouseleave", clearActiveExt);
    });

    const musicBar = document.getElementById("stats-music-bar");
    const musicList = document.getElementById("stats-music-list");
    const musicSegments = Array.from(document.querySelectorAll(".stats-music-seg"));
    const musicRows = Array.from(document.querySelectorAll(".stats-music-row"));

    function setActiveTrack(trackKey) {
        if (musicBar) musicBar.classList.add("has-active");
        if (musicList) musicList.classList.add("has-active");
        musicSegments.forEach((seg) => seg.classList.toggle("is-active", seg.dataset.track === trackKey));
        musicRows.forEach((row) => row.classList.toggle("is-active", row.dataset.track === trackKey));
    }

    function clearActiveTrack() {
        if (musicBar) musicBar.classList.remove("has-active");
        if (musicList) musicList.classList.remove("has-active");
        musicSegments.forEach((seg) => seg.classList.remove("is-active"));
        musicRows.forEach((row) => row.classList.remove("is-active"));
    }

    musicSegments.forEach((seg) => {
        seg.addEventListener("mouseenter", (e) => {
            setActiveTrack(seg.dataset.track);
            showTooltip(
                e,
                seg.dataset.color,
                seg.dataset.title,
                `· ${seg.dataset.views} plays (${seg.dataset.pct}%) · ${seg.dataset.dur}`
            );
        });
        seg.addEventListener("mousemove", moveTooltip);
        seg.addEventListener("mouseleave", () => {
            clearActiveTrack();
            hideTooltip();
        });
    });

    musicRows.forEach((row) => {
        row.addEventListener("mouseenter", () => setActiveTrack(row.dataset.track));
        row.addEventListener("mouseleave", clearActiveTrack);
    });

    const mediaBar = document.getElementById("stats-media-bar");
    const mediaSegments = Array.from(document.querySelectorAll(".stats-media-seg"));
    const mediaPills = Array.from(document.querySelectorAll(".stats-media-pill"));

    function setActiveMedia(ext) {
        if (mediaBar) mediaBar.classList.add("has-active");
        mediaSegments.forEach((seg) =>
            seg.classList.toggle("is-active", seg.dataset.mediaExt === ext)
        );
        mediaPills.forEach((pill) =>
            pill.classList.toggle("is-active", pill.dataset.mediaExt === ext)
        );
    }

    function clearActiveMedia() {
        if (mediaBar) mediaBar.classList.remove("has-active");
        mediaSegments.forEach((seg) => seg.classList.remove("is-active"));
        mediaPills.forEach((pill) => pill.classList.remove("is-active"));
    }

    [...mediaSegments, ...mediaPills].forEach((el) => {
        el.addEventListener("mouseenter", (e) => {
            setActiveMedia(el.dataset.mediaExt);
            const count = Number(el.dataset.count || 0);
            const noun = count === 1 ? "asset" : "assets";
            showTooltip(
                e,
                el.dataset.color,
                el.dataset.mediaExt,
                `· ${count} ${noun} (${el.dataset.pct}%)`
            );
        });

        el.addEventListener("mousemove", moveTooltip);
        el.addEventListener("mouseleave", () => {
            clearActiveMedia();
            hideTooltip();
        });
    });

    const contribCard = document.querySelector(".stats-contrib-card");
    const activityXyEl = document.getElementById("stats-activity-xy");
    const activityYAxisEl = document.getElementById("stats-activity-yaxis");
    const activityJsonEl = document.getElementById("stats-activity-weeks-json");
    const heatmapGrid = document.getElementById("stats-heatmap-grid");
    const contribBoard = document.querySelector(".stats-contrib-board");
    const contribNoun = (contribBoard && contribBoard.dataset.noun) || "contributions";
    const hmWeekEls = Array.from(document.querySelectorAll(".stats-hm-week"));
    const hmCellEls = Array.from(document.querySelectorAll(".stats-hm-cell:not(.is-pad)"));
    const hmDrawer = document.getElementById("stats-hm-drawer");
    const hmDrawerTitle = document.getElementById("stats-hm-drawer-title");
    const hmDrawerBody = document.getElementById("stats-hm-drawer-body");
    const hmDrawerClose = document.getElementById("stats-hm-drawer-close");
    const commitsJsonEl = document.getElementById("stats-commits-json");
    let commitsByDate = {};
    if (commitsJsonEl) {
        try {
            commitsByDate = JSON.parse(commitsJsonEl.textContent || "{}") || {};
        } catch (_) {}
    }

    let activityDotEls = [];
    let activityGuideEl = null;
    let activityWeekCoords = {};

    function setActiveWeek(weekIdx) {
        if (activityXyEl) activityXyEl.classList.add("has-active");
        if (heatmapGrid) heatmapGrid.classList.add("has-active");
        activityDotEls.forEach((d) => {
            const active = d.dataset.week === weekIdx;
            d.classList.toggle("is-active", active);
            d.setAttribute("r", active ? "4" : d.dataset.baseR || "2");
        });
        if (activityGuideEl && activityWeekCoords[weekIdx] !== undefined) {
            activityGuideEl.setAttribute("x1", String(activityWeekCoords[weekIdx]));
            activityGuideEl.setAttribute("x2", String(activityWeekCoords[weekIdx]));
            activityGuideEl.classList.add("is-visible");
        }
        hmWeekEls.forEach((w) => w.classList.toggle("is-active", w.dataset.week === weekIdx));
    }

    function clearActiveWeek() {
        if (activityXyEl) activityXyEl.classList.remove("has-active");
        if (heatmapGrid) heatmapGrid.classList.remove("has-active");
        activityDotEls.forEach((d) => {
            d.classList.remove("is-active");
            d.setAttribute("r", d.dataset.baseR || "2");
        });
        if (activityGuideEl) activityGuideEl.classList.remove("is-visible");
        hmWeekEls.forEach((w) => w.classList.remove("is-active"));
    }

    function renderActivityXY() {
        if (!activityXyEl || !activityJsonEl) return;
        let payload = null;
        try {
            payload = JSON.parse(activityJsonEl.textContent || "null");
        } catch (_) {
            return;
        }
        const weeks = payload && Array.isArray(payload.weeks) ? payload.weeks : [];
        if (weeks.length === 0) return;

        const yMax = niceAxisMax(payload.max || 1);
        const yMid = Math.round(yMax / 2);
        if (activityYAxisEl) {
            activityYAxisEl.textContent = "";
            [yMax, yMid, 0].forEach((val) => {
                const span = document.createElement("span");
                span.textContent = String(val);
                activityYAxisEl.appendChild(span);
            });
        }

        const colW = 12;
        const vbW = weeks.length * colW;
        const vbH = 76;
        const padT = 8;
        const padB = 4;
        const plotH = vbH - padT - padB;
        const xAt = (idx) => ((idx + 0.5) / weeks.length) * vbW;
        const yAt = (val) => padT + plotH - (Math.min(val, yMax) / yMax) * plotH;

        const svg = svgEl("svg", {
            class: "stats-xy-svg",
            viewBox: `0 0 ${vbW} ${vbH}`,
            preserveAspectRatio: "none"
        });

        const tc = getThemeColors();
        const defs = svgEl("defs", {}, svg);
        const grad = svgEl("linearGradient", { id: "stats-act-grad", x1: "0", y1: "0", x2: "0", y2: "1" }, defs);
        svgEl("stop", { offset: "0%", "stop-color": tc.primary, "stop-opacity": "0.30" }, grad);
        svgEl("stop", { offset: "100%", "stop-color": tc.primary, "stop-opacity": "0.02" }, grad);

        [yMax, yMid].forEach((val) => {
            const y = yAt(val).toFixed(2);
            svgEl("line", { class: "stats-xy-grid", x1: 0, y1: y, x2: vbW, y2: y }, svg);
        });
        svgEl("line", { class: "stats-xy-axis", x1: 0.5, y1: padT, x2: 0.5, y2: padT + plotH }, svg);
        svgEl("line", { class: "stats-xy-axis", x1: 0, y1: padT + plotH, x2: vbW, y2: padT + plotH }, svg);

        activityGuideEl = svgEl("line", { class: "stats-xy-guide", x1: 0, y1: padT, x2: 0, y2: padT + plotH }, svg);

        const pts = weeks.map((wk, idx) => `${xAt(idx).toFixed(1)},${yAt(wk.t).toFixed(1)}`);
        const areaPts = [`${xAt(0).toFixed(1)},${(padT + plotH).toFixed(1)}`, ...pts, `${xAt(weeks.length - 1).toFixed(1)},${(padT + plotH).toFixed(1)}`];
        svgEl("polygon", { class: "stats-xy-area", points: areaPts.join(" "), fill: "url(#stats-act-grad)" }, svg);
        svgEl("polyline", { class: "stats-xy-line", points: pts.join(" "), stroke: tc.primary }, svg);

        activityDotEls = [];
        activityWeekCoords = {};
        weeks.forEach((wk, idx) => {
            const cx = Number(xAt(idx).toFixed(1));
            const cy = Number(yAt(wk.t).toFixed(1));
            const wkId = String(wk.i);
            activityWeekCoords[wkId] = cx;
            if (wk.t > 0) {
                const dot = svgEl("circle", {
                    class: "stats-xy-dot",
                    cx,
                    cy,
                    r: 2.1,
                    fill: wk.t >= yMax * 0.65 ? tc.accent : tc.primary,
                    "data-week": wkId,
                    "data-base-r": "2.1"
                }, svg);
                activityDotEls.push(dot);
            }
            const hit = svgEl("rect", {
                class: "stats-xy-hit",
                x: (idx * colW).toFixed(1),
                y: 0,
                width: colW,
                height: vbH
            }, svg);
            hit.addEventListener("mouseenter", (e) => {
                setActiveWeek(wkId);
                const word = wk.t === 1 ? contribNoun.replace(/s$/, "") : contribNoun;
                showTooltip(e, wk.t > 0 ? tc.primary : tc.muted, `wk ${wk.s}`, `· ${wk.t} ${word}`);
            });
            hit.addEventListener("mousemove", moveTooltip);
            hit.addEventListener("mouseleave", () => {
                clearActiveWeek();
                hideTooltip();
            });
        });

        activityXyEl.textContent = "";
        activityXyEl.appendChild(svg);
    }

    renderActivityXY();

    function levelColor(level) {
        const tc = getThemeColors();
        return level === "4" ? tc.accent : level === "0" ? tc.muted : tc.primary;
    }

    let selectedDate = null;
    function closeHmDrawer() {
        selectedDate = null;
        hmCellEls.forEach((c) => c.classList.remove("is-selected"));
        if (hmDrawer) {
            hmDrawer.classList.remove("is-open");
            hmDrawer.setAttribute("aria-hidden", "true");
        }
    }

    function openHmDrawer(cell) {
        if (!hmDrawer || !hmDrawerTitle || !hmDrawerBody) return;
        const date = cell.dataset.date;
        if (selectedDate === date && hmDrawer.classList.contains("is-open")) {
            closeHmDrawer();
            return;
        }

        selectedDate = date;
        hmCellEls.forEach((c) => c.classList.toggle("is-selected", c === cell));

        const count = Number(cell.dataset.count || 0);
        const word = count === 1 ? contribNoun.replace(/s$/, "") : contribNoun;
        hmDrawerTitle.textContent = `${date} · ${count} ${word}`;
        hmDrawerBody.textContent = "";

        const commits = Array.isArray(commitsByDate[date]) ? commitsByDate[date] : [];
        const isRepoMode = contribCard && contribCard.dataset.mode === "repo";
        const defaultRepo = (contribCard && contribCard.dataset.repo) || "";
        const profile = (contribCard && contribCard.dataset.profile) || "bsod2528";

        if (commits.length > 0) {
            commits.forEach((item) => {
                const row = document.createElement("div");
                row.className = "stats-hm-commit-row";
                const itemRepo = item.repo || defaultRepo;

                const shaLink = document.createElement("a");
                shaLink.className = "stats-hm-commit-sha";
                shaLink.href = `https://github.com/${itemRepo}/commit/${item.sha}`;
                shaLink.target = "_blank";
                shaLink.rel = "noopener";
                shaLink.textContent = item.short || (item.sha ? item.sha.slice(0, 7) : "commit");
                row.appendChild(shaLink);

                if (!isRepoMode && item.repo) {
                    const repoEl = document.createElement("span");
                    repoEl.className = "stats-hm-commit-repo";
                    repoEl.textContent = `[${item.repo.split("/").pop()}]`;
                    row.appendChild(repoEl);
                }

                const msgEl = document.createElement("span");
                msgEl.className = "stats-hm-commit-msg";
                msgEl.textContent = item.message || "(no message)";
                row.appendChild(msgEl);

                hmDrawerBody.appendChild(row);
            });
        } else {
            const empty = document.createElement("div");
            empty.className = "stats-hm-drawer-empty";
            empty.textContent =
                count > 0
                    ? `${count} ${word} recorded on GitHub (outside indexed public logs).`
                    : `No ${contribNoun} recorded on ${date}.`;
            if (count > 0 && !isRepoMode) {
                const extLink = document.createElement("a");
                extLink.href = `https://github.com/${profile}?tab=overview&from=${date}&to=${date}`;
                extLink.target = "_blank";
                extLink.rel = "noopener";
                extLink.textContent = "view on github ↗";
                empty.appendChild(extLink);
            }
            hmDrawerBody.appendChild(empty);
        }

        hmDrawer.classList.add("is-open");
        hmDrawer.setAttribute("aria-hidden", "false");
    }

    if (hmDrawerClose) {
        hmDrawerClose.addEventListener("click", closeHmDrawer);
    }

    hmCellEls.forEach((cell) => {
        cell.addEventListener("mouseenter", (e) => {
            if (Date.now() - lastTouchTime < 700) return;
            setActiveWeek(cell.dataset.week);
            const count = Number(cell.dataset.count || 0);
            const word = count === 1 ? contribNoun.replace(/s$/, "") : contribNoun;
            showTooltip(
                e,
                levelColor(cell.dataset.level),
                cell.dataset.date,
                `· ${count} ${word}`
            );
        });
        cell.addEventListener("mousemove", moveTooltip);
        cell.addEventListener("mouseleave", () => {
            clearActiveWeek();
            hideTooltip();
        });
        cell.addEventListener("click", () => {
            clearActiveWeek();
            hideTooltip();
            openHmDrawer(cell);
        });
        cell.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                openHmDrawer(cell);
            }
        });
    });

    function renderContributorsXY() {
        const xyWrap = document.getElementById("stats-contributors-xy");
        const contribJsonEl = document.getElementById("stats-contributors-json");
        const contributorsCard = document.querySelector(".stats-contributors-card");
        const personCards = Array.from(document.querySelectorAll(".stats-contributor-card"));
        if (!xyWrap || !contribJsonEl) return;

        let people = [];
        try {
            const parsed = JSON.parse(contribJsonEl.textContent || "[]");
            if (Array.isArray(parsed)) people = parsed;
        } catch (_) {
            return;
        }
        if (people.length === 0 || !Array.isArray(people[0].timeline) || people[0].timeline.length === 0) return;

        const buckets = people[0].timeline;
        const nBuckets = buckets.length;
        let maxCount = 1;
        people.forEach((p) => {
            (p.timeline || []).forEach((b) => {
                if (b.count > maxCount) maxCount = b.count;
            });
        });
        const yMax = niceAxisMax(maxCount);
        const yTicks = yMax >= 4 ? [0, Math.round(yMax / 2), yMax] : [0, yMax];

        const header = document.createElement("div");
        header.className = "stats-xy-meta";
        const spanEl = document.createElement("span");
        spanEl.className = "stats-xy-meta-label";
        spanEl.textContent = `timeline · ${buckets[0].label} → ${buckets[nBuckets - 1].label}`;
        const axesEl = document.createElement("span");
        axesEl.className = "stats-xy-meta-axes";
        axesEl.textContent = "x: date · y: commits";
        header.appendChild(spanEl);
        header.appendChild(axesEl);

        const chartBox = document.createElement("div");
        chartBox.className = "stats-xy-chart-box";

        const vbW = 540;
        const vbH = 186;
        const padL = 36;
        const padR = 14;
        const padT = 12;
        const padB = 26;
        const plotW = vbW - padL - padR;
        const plotH = vbH - padT - padB;
        const xAt = (idx) => (nBuckets === 1 ? padL + plotW / 2 : padL + (idx / (nBuckets - 1)) * plotW);
        const yAt = (val) => padT + plotH - (Math.min(val, yMax) / yMax) * plotH;

        const svg = svgEl("svg", {
            class: "stats-xy-svg",
            viewBox: `0 0 ${vbW} ${vbH}`,
            preserveAspectRatio: "xMidYMid meet"
        });

        const defs = svgEl("defs", {}, svg);
        svgEl("line", { class: "stats-xy-axis", x1: padL, y1: padT, x2: padL, y2: padT + plotH }, svg);
        svgEl("line", { class: "stats-xy-axis", x1: padL, y1: padT + plotH, x2: padL + plotW, y2: padT + plotH }, svg);

        yTicks.forEach((val) => {
            const y = yAt(val).toFixed(1);
            if (val > 0) {
                svgEl("line", { class: "stats-xy-grid", x1: padL, y1: y, x2: padL + plotW, y2: y }, svg);
            }
            const lbl = svgEl("text", {
                class: "stats-xy-tick",
                x: padL - 6,
                y: Number(y) + 3.5,
                "text-anchor": "end"
            }, svg);
            lbl.textContent = String(val);
        });

        const xTickIndices = Array.from(
            new Set([0, Math.round((nBuckets - 1) * 0.25), Math.round((nBuckets - 1) * 0.5), Math.round((nBuckets - 1) * 0.75), nBuckets - 1])
        );
        xTickIndices.forEach((idx, pos) => {
            const x = xAt(idx);
            svgEl("line", { class: "stats-xy-axis", x1: x, y1: padT + plotH, x2: x, y2: padT + plotH + 4 }, svg);
            const anchor = pos === 0 ? "start" : pos === xTickIndices.length - 1 ? "end" : "middle";
            const lbl = svgEl("text", {
                class: "stats-xy-tick",
                x,
                y: padT + plotH + 17,
                "text-anchor": anchor
            }, svg);
            lbl.textContent = buckets[idx].label || "";
        });

        const crosshair = svgEl("line", { class: "stats-xy-guide", x1: padL, y1: padT, x2: padL, y2: padT + plotH }, svg);
        const seriesGroups = [];
        const dotsByBucket = Array.from({ length: nBuckets }, () => []);

        const palette = getThemeColors().palette;
        people.forEach((person, pIdx) => {
            const color = palette[pIdx % palette.length];
            const card = personCards[pIdx];
            if (card) card.style.setProperty("--contrib-color", color);

            const g = svgEl("g", { class: "stats-xy-series", "data-contrib-idx": String(pIdx) }, svg);
            const timeline = person.timeline || [];
            const pts = timeline.map((b, bIdx) => `${xAt(bIdx).toFixed(1)},${yAt(b.count || 0).toFixed(1)}`);

            if (people.length === 1) {
                const gradId = `stats-contrib-grad-${pIdx}`;
                const grad = svgEl("linearGradient", { id: gradId, x1: "0", y1: "0", x2: "0", y2: "1" }, defs);
                svgEl("stop", { offset: "0%", "stop-color": color, "stop-opacity": "0.28" }, grad);
                svgEl("stop", { offset: "100%", "stop-color": color, "stop-opacity": "0.02" }, grad);
                const areaPts = [
                    `${xAt(0).toFixed(1)},${(padT + plotH).toFixed(1)}`,
                    ...pts,
                    `${xAt(timeline.length - 1).toFixed(1)},${(padT + plotH).toFixed(1)}`
                ];
                svgEl("polygon", { class: "stats-xy-area", points: areaPts.join(" "), fill: `url(#${gradId})` }, g);
            }

            svgEl("polyline", { class: "stats-xy-line", points: pts.join(" "), stroke: color }, g);

            timeline.forEach((b, bIdx) => {
                const count = b.count || 0;
                const baseR = count > 0 ? 2.6 : 0;
                const dot = svgEl("circle", {
                    class: "stats-xy-dot",
                    cx: xAt(bIdx).toFixed(1),
                    cy: yAt(count).toFixed(1),
                    r: baseR,
                    fill: color,
                    "data-base-r": String(baseR)
                }, g);
                dotsByBucket[bIdx].push(dot);
            });

            seriesGroups.push(g);
        });

        const stepW = nBuckets > 1 ? plotW / (nBuckets - 1) : plotW;
        buckets.forEach((b, bIdx) => {
            const cx = xAt(bIdx);
            const hitX = Math.max(padL, cx - stepW / 2);
            const hitRight = Math.min(padL + plotW, cx + stepW / 2);
            const hit = svgEl("rect", {
                class: "stats-xy-hit",
                x: hitX.toFixed(1),
                y: padT,
                width: Math.max(4, hitRight - hitX).toFixed(1),
                height: plotH
            }, svg);

            hit.addEventListener("mouseenter", (e) => {
                crosshair.setAttribute("x1", cx.toFixed(1));
                crosshair.setAttribute("x2", cx.toFixed(1));
                crosshair.classList.add("is-visible");
                dotsByBucket[bIdx].forEach((dot) => dot.setAttribute("r", "4.3"));

                const rows = people.map((p, pIdx) => {
                    const c = (p.timeline && p.timeline[bIdx] && p.timeline[bIdx].count) || 0;
                    const word = c === 1 ? "commit" : "commits";
                    return {
                        color: palette[pIdx % palette.length],
                        text: `${p.name}: ${c} ${word}`
                    };
                });
                setRichTooltip(e, palette[0], b.label || `bucket ${bIdx + 1}`, rows);
            });
            hit.addEventListener("mousemove", moveTooltip);
            hit.addEventListener("mouseleave", () => {
                crosshair.classList.remove("is-visible");
                dotsByBucket[bIdx].forEach((dot) => dot.setAttribute("r", dot.dataset.baseR || "0"));
                hideTooltip();
            });
        });

        const legendEl = document.getElementById("stats-contrib-legend");
        const legendItems = [];

        function focusContributor(idx) {
            if (people.length <= 1) return;
            if (contributorsCard) contributorsCard.classList.add("has-focus");
            personCards.forEach((c, cIdx) => c.classList.toggle("is-focused", cIdx === idx));
            legendItems.forEach((l, lIdx) => l.classList.toggle("is-focused", lIdx === idx));
            seriesGroups.forEach((g, gIdx) => g.classList.toggle("is-focused", gIdx === idx));
        }

        function clearContributorFocus() {
            if (contributorsCard) contributorsCard.classList.remove("has-focus");
            personCards.forEach((c) => c.classList.remove("is-focused"));
            legendItems.forEach((l) => l.classList.remove("is-focused"));
            seriesGroups.forEach((g) => g.classList.remove("is-focused"));
        }

        if (legendEl) {
            legendEl.textContent = "";
            people.forEach((person, idx) => {
                const color = palette[idx % palette.length];
                const item = document.createElement("span");
                item.className = "stats-contrib-legend-item";
                item.style.setProperty("--contrib-color", color);
                const swatch = document.createElement("span");
                swatch.className = "stats-contrib-swatch";
                const nameEl = document.createElement("strong");
                nameEl.textContent = person.github ? `@${person.name}` : person.name;
                const pctEl = document.createElement("span");
                pctEl.textContent = `${person.commits} (${person.pct}%)`;
                item.appendChild(swatch);
                item.appendChild(nameEl);
                item.appendChild(pctEl);
                item.addEventListener("mouseenter", () => focusContributor(idx));
                item.addEventListener("mouseleave", clearContributorFocus);
                legendEl.appendChild(item);
                legendItems.push(item);
            });
        }

        personCards.forEach((card, idx) => {
            if (card.dataset.contribBound) return;
            card.dataset.contribBound = "1";
            card.addEventListener("mouseenter", () => focusContributor(idx));
            card.addEventListener("mouseleave", clearContributorFocus);
        });

        chartBox.appendChild(svg);
        xyWrap.textContent = "";
        xyWrap.appendChild(header);
        xyWrap.appendChild(chartBox);
    }

    renderContributorsXY();

    const countRafIds = new Set();
    let statsDisposed = false;

    const statsThemeObs = new MutationObserver(() => {
        if (statsDisposed) return;
        renderActivityXY();
        renderContributorsXY();
    });
    statsThemeObs.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme"]
    });

    function cleanupStats() {
        if (statsDisposed) return;
        statsDisposed = true;
        statsThemeObs.disconnect();
        clearSysinfoCommand();
        countRafIds.forEach((id) => cancelAnimationFrame(id));
        countRafIds.clear();
    }
    activeStatsCleanup = cleanupStats;

    if (activeSignal) {
        activeSignal.addEventListener("abort", cleanupStats, { once: true });
    }

    function dismissAllTooltips(target) {
        if (target && target.closest && target.closest(".stats-dna-seg, .stats-music-seg, .stats-media-seg, .stats-media-pill, .stats-xy-hit")) {
            return;
        }
        hideTooltip();
        clearActiveExt();
        clearActiveTrack();
        clearActiveMedia();
        clearActiveWeek();
        document.querySelectorAll(".stats-xy-guide.is-visible").forEach((g) => g.classList.remove("is-visible"));
        document.querySelectorAll(".stats-contributors-card .stats-xy-dot").forEach((d) => {
            d.setAttribute("r", d.dataset.baseR || "0");
        });
    }

    document.addEventListener("pointerdown", (e) => dismissAllTooltips(e.target), activeSignal ? { signal: activeSignal } : undefined);
    window.addEventListener("scroll", () => hideTooltip(), activeSignal ? { passive: true, signal: activeSignal } : { passive: true });

    document.querySelectorAll(".stats-fold-toggle").forEach((btn) => {
        btn.addEventListener("click", () => {
            const fold = btn.closest(".stats-fold");
            if (!fold) return;
            const isOpen = fold.classList.toggle("is-open");
            btn.setAttribute("aria-expanded", String(isOpen));
            const label = btn.dataset.foldLabel || "details";
            btn.textContent = isOpen ? `[-] hide ${label}` : `[+] show ${label}`;
            const clip = fold.querySelector(".stats-fold-clip");
            if (clip) clip.setAttribute("aria-hidden", String(!isOpen));
        });
    });

    document.querySelectorAll(".stats-count").forEach((el) => {
        const target = parseInt(el.dataset.count || el.textContent, 10);
        if (!Number.isFinite(target) || target <= 0) return;
        const duration = 520;
        const start = performance.now();
        function tick(now) {
            if (statsDisposed) return;
            const t = Math.min(1, (now - start) / duration);
            const eased = 1 - Math.pow(1 - t, 3);
            el.textContent = String(Math.round(target * eased));
            if (t < 1) {
                const id = requestAnimationFrame(tick);
                countRafIds.add(id);
            } else {
                el.textContent = String(target);
            }
        }
        const initialId = requestAnimationFrame(tick);
        countRafIds.add(initialId);
    });

    const readerCard = document.getElementById("stats-reader-card");
    if (readerCard) {
        const liveEl = document.getElementById("stats-live-readers");
        const readsEl = document.getElementById("stats-total-reads");
        const likesEl = document.getElementById("stats-total-likes");
        const engList = document.getElementById("stats-eng-list");
        const rows = Array.from(readerCard.querySelectorAll(".stats-eng-row[data-eng-slug]"));
        const sortBtns = Array.from(readerCard.querySelectorAll("[data-eng-sort]"));
        let currentEngSort = "likes";

        function sortEngRows(mode) {
            currentEngSort = mode;
            if (!engList) return;
            const sorted = rows.slice().sort((a, b) => {
                const ar = Number(a.dataset.engReads) || 0;
                const br = Number(b.dataset.engReads) || 0;
                const al = Number(a.dataset.engLikes) || 0;
                const bl = Number(b.dataset.engLikes) || 0;
                const ao = Number(a.dataset.engOrder) || 0;
                const bo = Number(b.dataset.engOrder) || 0;
                if (mode === "likes") return (bl - al) || (br - ar) || (ao - bo);
                if (mode === "reads") return (br - ar) || (bl - al) || (ao - bo);
                return ao - bo;
            });
            sorted.forEach((row) => engList.appendChild(row));
        }

        sortBtns.forEach((btn) => {
            btn.addEventListener("click", () => {
                sortBtns.forEach((b) => b.classList.toggle("active", b === btn));
                sortEngRows(btn.dataset.engSort || "likes");
            });
        });

        fetch("https://api.bsod2528.site/posts", activeSignal ? { mode: "cors", signal: activeSignal } : { mode: "cors" })
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
                const map = data && data.posts;
                if (!map) return;

                let totalReading = 0;
                let totalReads = 0;
                let totalLikes = 0;

                Object.keys(map).forEach((slug) => {
                    const entry = map[slug];
                    if (!entry) return;
                    totalReading += Number(entry.reading) || 0;
                    totalReads += Number(entry.reads) || 0;
                    totalLikes += Number(entry.likes) || 0;
                });

                if (liveEl) liveEl.textContent = totalReading.toLocaleString();
                if (readsEl) readsEl.textContent = totalReads.toLocaleString();
                if (likesEl) likesEl.textContent = totalLikes.toLocaleString();

                rows.forEach((row) => {
                    const slug = row.getAttribute("data-eng-slug");
                    const stats = (slug && map[slug]) || { reading: 0, reads: 0, likes: 0 };
                    const rCount = Number(stats.reads) || 0;
                    const lCount = Number(stats.likes) || 0;
                    const aCount = Number(stats.reading) || 0;

                    row.dataset.engReads = String(rCount);
                    row.dataset.engLikes = String(lCount);

                    const liveTag = row.querySelector(".stats-eng-live-tag");
                    const readsTag = row.querySelector(".stats-eng-reads-tag");
                    const likesNum = row.querySelector(".stats-eng-likes-num");

                    if (liveTag) {
                        liveTag.textContent = `${aCount.toLocaleString()} reading`;
                        liveTag.hidden = aCount <= 0;
                    }
                    if (readsTag) {
                        readsTag.textContent = `${rCount.toLocaleString()} ${rCount === 1 ? "read" : "reads"}`;
                    }
                    if (likesNum) {
                        likesNum.textContent = lCount.toLocaleString();
                    }
                });

                sortEngRows(currentEngSort);
            })
            .catch(() => {});
    }
    }

    window.bsodHooks = window.bsodHooks || {};
    window.bsodHooks.stats = initStats;
    window.bsodHooks.statsCleanup = () => {
        if (typeof activeStatsCleanup === "function") {
            activeStatsCleanup();
            activeStatsCleanup = null;
        }
    };
    initStats(window.bsodCurrentSignal);
})();
