(function () {
    function initSitemap(signal) {
        const activeSignal = signal || window.bsodCurrentSignal;
        const root = document.getElementById("sitemap-page");
        if (!root) return;

        const cards = Array.from(root.querySelectorAll("[data-sitemap-fold]"));
        const allSectors = Array.from(root.querySelectorAll(".mmap-sector"));
        const allTiles = Array.from(root.querySelectorAll("[data-sm-search]"));
        const filterInput = document.getElementById("sitemap-filter");
        const filterCount = document.getElementById("sitemap-filter-count");
        const emptyEl = document.getElementById("sitemap-empty");
        const expandAllBtn = document.getElementById("sitemap-expand-all");
        const collapseAllBtn = document.getElementById("sitemap-collapse-all");
        const tooltip = document.getElementById("mmap-tooltip");
        const tipDot = tooltip ? tooltip.querySelector(".mmap-tooltip-dot") : null;
        const tipAddr = tooltip ? tooltip.querySelector(".mmap-tooltip-addr") : null;
        const tipText = tooltip ? tooltip.querySelector(".mmap-tooltip-text") : null;
        const allocSegments = Array.from(root.querySelectorAll(".mmap-alloc-seg[data-seg-type]"));
        const evtOpt = activeSignal ? { signal: activeSignal } : undefined;

        function hideSegTip() {
            if (!tooltip) return;
            tooltip.classList.remove("is-visible");
            tooltip.setAttribute("aria-hidden", "true");
        }

        function positionSegTip(xPos, yPos) {
            if (!tooltip) return;
            const vw = document.documentElement.clientWidth || window.innerWidth;
            const halfW = (tooltip.offsetWidth || 0) / 2;
            const minX = halfW + 8;
            const maxX = Math.max(minX, vw - halfW - 8);
            const x = Math.min(Math.max(xPos, minX), maxX);
            const tipH = tooltip.offsetHeight || 0;
            const y = Math.max(tipH + 8, yPos);
            tooltip.style.left = `${x}px`;
            tooltip.style.top = `${y}px`;
        }

        function showSegTip(seg, clientX, clientY) {
            if (!tooltip || !tipDot || !tipAddr || !tipText) return;
            const color = seg.dataset.segColor || "var(--link)";
            tooltip.style.setProperty("--tip-color", color);
            tipDot.style.backgroundColor = color;
            tipAddr.textContent = seg.dataset.segAddr || "";
            const meta = seg.dataset.segMeta ? ` (${seg.dataset.segMeta})` : "";
            tipText.textContent = `${seg.dataset.segType || ""}${meta}`;
            tooltip.classList.add("is-visible");
            tooltip.setAttribute("aria-hidden", "false");
            positionSegTip(clientX, clientY - 12);
        }

        allocSegments.forEach((seg) => {
            seg.addEventListener("mouseenter", (e) => {
                showSegTip(seg, e.clientX, e.clientY);
            }, evtOpt);
            seg.addEventListener("mousemove", (e) => {
                showSegTip(seg, e.clientX, e.clientY);
            }, evtOpt);
            seg.addEventListener("focus", () => {
                const rect = seg.getBoundingClientRect();
                showSegTip(seg, rect.left + rect.width / 2, rect.top);
            }, evtOpt);
            seg.addEventListener("mouseleave", hideSegTip, evtOpt);
            seg.addEventListener("blur", hideSegTip, evtOpt);
        });

        window.addEventListener("scroll", hideSegTip, activeSignal ? { capture: true, passive: true, signal: activeSignal } : { capture: true, passive: true });
        window.addEventListener("blur", hideSegTip, evtOpt);
        if (activeSignal) {
            activeSignal.addEventListener("abort", hideSegTip, { once: true });
        }

        function setCardOpen(card, open) {
            const btn = card.querySelector(".sitemap-fold-btn");
            const clip = card.querySelector(".sitemap-fold-clip");
            card.classList.toggle("is-open", open);
            if (btn) {
                btn.setAttribute("aria-expanded", String(open));
                btn.textContent = open ? "[-]" : "[+]";
            }
            if (clip) {
                clip.setAttribute("aria-hidden", String(!open));
            }
        }

        function applyFilter() {
            const q = (filterInput ? filterInput.value : "").trim().toLowerCase();
            let visibleCount = 0;

            allSectors.forEach((sec) => {
                const tiles = Array.from(sec.querySelectorAll("[data-sm-search]"));
                let secVisible = 0;
                tiles.forEach((tile) => {
                    const hay = tile.dataset.smSearch || tile.textContent.toLowerCase();
                    const hit = !q || hay.includes(q);
                    tile.hidden = !hit;
                    if (hit) {
                        secVisible++;
                        visibleCount++;
                    }
                });
                sec.hidden = q ? secVisible === 0 : false;
                if (q && secVisible > 0 && sec.hasAttribute("data-sitemap-fold")) {
                    setCardOpen(sec, true);
                }
            });

            if (filterCount) {
                filterCount.textContent = `${visibleCount} visible`;
            }
            if (emptyEl) {
                emptyEl.hidden = visibleCount > 0;
            }
        }

        function openForHash() {
            const hash = (window.location.hash || "").slice(1);
            if (!hash) return;
            const target = document.getElementById(hash);
            if (!target) return;
            const card = target.closest("[data-sitemap-fold]");
            if (card) setCardOpen(card, true);
        }

        cards.forEach((card) => {
            const headLeft = card.querySelector(".mmap-head-left");
            const btn = card.querySelector(".sitemap-fold-btn");
            setCardOpen(card, card.classList.contains("is-open"));

            if (headLeft) {
                headLeft.addEventListener("click", (e) => {
                    if (e.target.closest("a.anchor")) return;
                    e.preventDefault();
                    setCardOpen(card, !card.classList.contains("is-open"));
                }, evtOpt);
            } else if (btn) {
                btn.addEventListener("click", () => {
                    setCardOpen(card, !card.classList.contains("is-open"));
                }, evtOpt);
            }
        });

        if (expandAllBtn) {
            expandAllBtn.addEventListener("click", () => {
                cards.forEach((card) => setCardOpen(card, true));
            }, evtOpt);
        }
        if (collapseAllBtn) {
            collapseAllBtn.addEventListener("click", () => {
                cards.forEach((card) => setCardOpen(card, false));
            }, evtOpt);
        }
        if (filterInput) {
            filterInput.addEventListener("input", applyFilter, evtOpt);
        }
        if (filterCount && allTiles.length > 0) {
            filterCount.textContent = `${allTiles.length} visible`;
        }

        openForHash();
        window.addEventListener("hashchange", openForHash, evtOpt);
    }

    window.bsodHooks = window.bsodHooks || {};
    window.bsodHooks.sitemap = initSitemap;
    initSitemap(window.bsodCurrentSignal);
})();
