(function () {
const VENTURE_MONTHS = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

function formatVentureDate(iso) {
    if (!iso) return "";
    const parts = iso.split("-").map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return iso;
    const [year, month, day] = parts;
    const dd = String(day).padStart(2, "0");
    return `${dd} ${VENTURE_MONTHS[month - 1]} ${year}`;
}

function parseUtcMs(iso) {
    return Date.parse(`${iso}T00:00:00Z`);
}

function escapeVentureHtml(str) {
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function renderVentureCalendar(cards, activeFilter) {
    const mount = document.getElementById("venture-calendar");
    if (!mount) return;

    const datedCards = Array.from(cards).filter(
        (c) => c.dataset.start && c.dataset.end,
    );
    if (datedCards.length === 0) {
        mount.innerHTML = "";
        return;
    }

    const years = datedCards.flatMap((c) => [
        Number(c.dataset.start.slice(0, 4)),
        Number(c.dataset.end.slice(0, 4)),
    ]);
    const minYear = Math.min(...years);
    const maxYear = Math.max(...years);
    const numYears = maxYear - minYear + 1;
    const rangeStart = Date.UTC(minYear, 0, 1);
    const rangeEnd = Date.UTC(maxYear + 1, 0, 1);
    const totalMs = rangeEnd - rangeStart;

    const yearCols = [];
    for (let y = minYear; y <= maxYear; y++) {
        yearCols.push(`<div class="v-cal-year">${y}</div>`);
    }

    const gridCols = [];
    for (let y = minYear; y <= maxYear; y++) {
        gridCols.push(`<div class="v-cal-grid-col"></div>`);
    }

    const defaultHint = "Click a project to jump to it";
    const rowsHtml = datedCards
        .map((card) => {
            const cat = card.dataset.category || "tech";
            const title = card.dataset.title || "";
            const startIso = card.dataset.start;
            const endIso = card.dataset.end;
            const startMs = parseUtcMs(startIso);
            const endMs = parseUtcMs(endIso);
            const leftPct = Math.max(
                0,
                Math.min(100, ((startMs - rangeStart) / totalMs) * 100),
            );
            const rightPct = Math.max(
                0,
                Math.min(100, ((endMs - rangeStart) / totalMs) * 100),
            );
            const widthPct = Math.max(0.8, rightPct - leftPct);
            const isPoint = startIso === endIso;
            const dateLabel =
                card.dataset.dateLabel ||
                (isPoint
                    ? formatVentureDate(startIso)
                    : `${formatVentureDate(startIso)} - ${formatVentureDate(endIso)}`);
            const hidden =
                activeFilter !== "all" && cat !== activeFilter ? " hidden" : "";

            const safeId = escapeVentureHtml(card.id);
            const safeCat = escapeVentureHtml(cat);
            const safeTitle = escapeVentureHtml(title);
            const safeDateLabel = escapeVentureHtml(dateLabel);
            const marker = isPoint
                ? `<span class="v-cal-point v-cal-point--${safeCat}" style="left: ${leftPct.toFixed(2)}%;"></span>`
                : `<span class="v-cal-span v-cal-span--${safeCat}" style="left: ${leftPct.toFixed(2)}%; width: ${widthPct.toFixed(2)}%;"></span>`;

            return `<button type="button" class="v-cal-row" data-target="${safeId}" data-category="${safeCat}" data-hint="${safeTitle}: ${safeDateLabel}" title="${safeTitle} (${safeDateLabel})"${hidden}>
                <span class="v-cal-label">${safeTitle}</span>
                <span class="v-cal-track">
                    <span class="v-cal-grid" style="--year-cols: ${numYears};">${gridCols.join("")}</span>
                    ${marker}
                </span>
            </button>`;
        })
        .join("");

    const spanText = minYear === maxYear ? `${minYear}` : `${minYear} - ${maxYear}`;
    mount.innerHTML = `
        <div class="v-cal-header">
            <span class="v-cal-title">Ventures Calendar</span>
            <span class="v-cal-range">${spanText}</span>
        </div>
        <div class="v-cal-axis">
            <span class="v-cal-axis-spacer"></span>
            <div class="v-cal-years" style="--year-cols: ${numYears};">${yearCols.join("")}</div>
        </div>
        <div class="v-cal-rows">${rowsHtml}</div>
        <div class="v-cal-footer">
            <span class="v-cal-legend">
                <span class="v-cal-legend-item"><span class="v-cal-swatch v-cal-swatch--tech"></span>tech</span>
                <span class="v-cal-legend-item"><span class="v-cal-swatch v-cal-swatch--music"></span>music</span>
            </span>
            <span class="v-cal-hint">${defaultHint}</span>
        </div>
    `;

    const hintEl = mount.querySelector(".v-cal-hint");
    mount.querySelectorAll(".v-cal-row").forEach((row) => {
        row.addEventListener("mouseenter", () => {
            if (hintEl) hintEl.textContent = row.dataset.hint;
        });
        row.addEventListener("mouseleave", () => {
            if (hintEl) hintEl.textContent = defaultHint;
        });
        row.addEventListener("click", () => {
            const target = document.getElementById(row.dataset.target);
            if (!target) return;
            target.scrollIntoView({ behavior: "smooth", block: "center" });
            target.classList.remove("v-highlight");
            void target.offsetWidth;
            target.classList.add("v-highlight");
        });
    });
}

async function fetchRepoCommitDates(repo, knownFirstCommit) {
    const cacheKey = `venture_dates_${repo}`;
    const cacheTtlMs = 6 * 60 * 60 * 1000;
    try {
        const cached = JSON.parse(localStorage.getItem(cacheKey) || "null");
        if (cached && Date.now() - cached.ts < cacheTtlMs) {
            return cached.data;
        }
    } catch (_) {}

    const baseUrl = `https://api.github.com/repos/${repo}/commits?per_page=1`;
    const res = await fetch(baseUrl, {
        headers: { Accept: "application/vnd.github+json" },
    });
    if (!res.ok) return null;

    const latestCommits = await res.json();
    const lastRaw =
        latestCommits?.[0]?.commit?.committer?.date ||
        latestCommits?.[0]?.commit?.author?.date;
    if (!lastRaw) return null;

    const lastCommit = lastRaw.slice(0, 10);
    let firstCommit = knownFirstCommit || lastCommit;

    if (!knownFirstCommit) {
        const link = res.headers.get("link");
        const match = link && link.match(/<([^>]+)>;\s*rel="last"/);
        if (match) {
            const firstRes = await fetch(match[1], {
                headers: { Accept: "application/vnd.github+json" },
            });
            if (firstRes.ok) {
                const firstCommits = await firstRes.json();
                const firstRaw =
                    firstCommits?.[0]?.commit?.committer?.date ||
                    firstCommits?.[0]?.commit?.author?.date;
                if (firstRaw) firstCommit = firstRaw.slice(0, 10);
            }
        }
    }

    const data = { first_commit: firstCommit, last_commit: lastCommit };
    try {
        localStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), data }));
    } catch (_) {}
    return data;
}

function hydrateMissingRepoDates(cards, getActiveFilter, signal) {
    cards.forEach(async (card) => {
        if (signal && signal.aborted) return;
        const repo = card.dataset.repo;
        if (!repo) return;

        const knownStart = card.dataset.start || "";
        const knownEnd = card.dataset.end || "";
        let dates = null;
        try {
            dates = await fetchRepoCommitDates(repo, knownStart);
        } catch (_) {}
        if ((signal && signal.aborted) || !document.contains(card)) return;

        const pill = card.querySelector(".v-date-pill");
        if (!dates) {
            if ((!knownStart || !knownEnd) && pill) {
                pill.textContent = "Dates unavailable";
            }
            return;
        }

        const nextStart = knownStart || dates.first_commit;
        const nextEnd =
            !knownEnd || dates.last_commit > knownEnd ? dates.last_commit : knownEnd;
        if (nextStart === knownStart && nextEnd === knownEnd) return;

        card.dataset.start = nextStart;
        card.dataset.end = nextEnd;
        const label =
            nextStart === nextEnd
                ? formatVentureDate(nextStart)
                : `${formatVentureDate(nextStart)} - ${formatVentureDate(nextEnd)}`;
        card.dataset.dateLabel = label;

        if (pill) {
            pill.classList.remove("v-date-pill--loading");
            pill.textContent = label;
            pill.title = `First commit: ${nextStart} | Last commit: ${nextEnd}`;
        }
        renderVentureCalendar(cards, getActiveFilter());
    });
}

function initLangTooltips(signal) {
    if (!document.querySelector(".v-lang-seg")) return;

    let tip = document.querySelector(".v-lang-tooltip");
    if (!tip) {
        tip = document.createElement("div");
        tip.className = "v-lang-tooltip";
        tip.innerHTML =
            '<span class="v-lang-tooltip-dot"></span><span class="v-lang-tooltip-text"></span>';
        document.body.appendChild(tip);
    }

    const dotEl = tip.querySelector(".v-lang-tooltip-dot");
    const textEl = tip.querySelector(".v-lang-tooltip-text");

    const hideTip = () => {
        tip.classList.remove("is-visible");
    };

    const listenerOpts = signal ? { signal } : undefined;

    document.addEventListener("mousemove", (e) => {
        const seg =
            e.target instanceof Element ? e.target.closest(".v-lang-seg") : null;
        if (!seg) {
            hideTip();
            return;
        }
        const langColor = seg.dataset.color || "var(--link)";
        tip.style.setProperty("--tip-color", langColor);
        dotEl.style.backgroundColor = langColor;
        textEl.textContent = `${seg.dataset.lang} ${seg.dataset.pct}%`;
        tip.style.left = `${e.clientX}px`;
        tip.style.top = `${e.clientY - 12}px`;
        tip.classList.add("is-visible");
    }, listenerOpts);

    document.querySelectorAll(".v-lang-bar").forEach((bar) => {
        bar.addEventListener("mouseleave", hideTip, listenerOpts);
    });
    document.addEventListener("mouseleave", hideTip, listenerOpts);
    window.addEventListener("scroll", hideTip, signal ? { capture: true, passive: true, signal } : { capture: true, passive: true });
    window.addEventListener("blur", hideTip, listenerOpts);
}

let activeVenturesCleanup = null;

function initVentureFilter(signal) {
    if (typeof activeVenturesCleanup === "function") {
        activeVenturesCleanup();
        activeVenturesCleanup = null;
    }

    const activeSignal = signal || window.bsodCurrentSignal;
    const btns = document.querySelectorAll(".v-filter-btn");
    const cards = document.querySelectorAll(
        ".venture-container[data-category]",
    );
    if (!btns.length && !cards.length) return;

    const localAbort = new AbortController();
    const combinedSignal = localAbort.signal;
    const listenerOpts = { signal: combinedSignal };
    let activeFilter = "all";

    btns.forEach((btn) => {
        const countEl = btn.querySelector(".v-count");
        if (!countEl) return;
        const filter = btn.dataset.filter;
        const count =
            filter === "all"
                ? cards.length
                : Array.from(cards).filter(
                      (c) => c.dataset.category === filter,
                  ).length;
        countEl.textContent = `(${count})`;
    });

    renderVentureCalendar(cards, activeFilter);
    hydrateMissingRepoDates(cards, () => activeFilter, combinedSignal);
    initLangTooltips(combinedSignal);

    const calBtn = document.getElementById("v-cal-toggle-btn");
    const calWrap = document.getElementById("venture-calendar-wrap");
    if (calBtn && calWrap) {
        calBtn.addEventListener("click", () => {
            const isOpen = calWrap.classList.toggle("is-open");
            calBtn.classList.toggle("active", isOpen);
            calBtn.setAttribute("aria-expanded", String(isOpen));
        }, listenerOpts);
    }

    btns.forEach((btn) => {
        btn.addEventListener("click", () => {
            btns.forEach((b) => b.classList.remove("active"));
            btn.classList.add("active");
            activeFilter = btn.dataset.filter;

            cards.forEach((card) => {
                const hide =
                    activeFilter !== "all" &&
                    card.dataset.category !== activeFilter;
                card.hidden = hide;
                if (!hide) {
                    card.classList.remove("v-reveal");
                    void card.offsetWidth;
                    card.classList.add("v-reveal");
                }
            });

            renderVentureCalendar(cards, activeFilter);
        }, listenerOpts);
    });

    const onExternalAbort = () => cleanupVentures();
    if (activeSignal) {
        if (activeSignal.aborted) {
            localAbort.abort();
            return;
        }
        activeSignal.addEventListener("abort", onExternalAbort, { once: true });
    }

    function cleanupVentures() {
        if (activeSignal) {
            activeSignal.removeEventListener("abort", onExternalAbort);
        }
        localAbort.abort();
        const tip = document.querySelector(".v-lang-tooltip");
        if (tip) tip.classList.remove("is-visible");
    }

    activeVenturesCleanup = cleanupVentures;
}

window.bsodHooks = window.bsodHooks || {};
window.bsodHooks.ventures = initVentureFilter;
window.bsodHooks.venturesCleanup = () => {
    if (typeof activeVenturesCleanup === "function") {
        activeVenturesCleanup();
        activeVenturesCleanup = null;
    }
};

initVentureFilter(window.bsodCurrentSignal);
})();
