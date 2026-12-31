(function () {
    let activeArchiveCleanup = null;

    function initArchiveView(signal) {
        if (typeof activeArchiveCleanup === "function") {
            activeArchiveCleanup();
            activeArchiveCleanup = null;
        }
        const activeSignal = signal || window.bsodCurrentSignal;
        const localAbort = new AbortController();
        const viewSignal = localAbort.signal;
        if (activeSignal) {
            if (activeSignal.aborted) return;
            activeSignal.addEventListener("abort", () => localAbort.abort(), { once: true });
        }
        const page = document.getElementById("archive-page");
        const allGalleries = Array.from(document.querySelectorAll(".asc-year-group"));
        if (!page && !allGalleries.length) return;

        const timelineEl = page ? page.querySelector(".archive-timeline") : null;
        const scrollEl = page ? page.querySelector(".archive-scroll") : null;
        const buttons = page ? Array.from(page.querySelectorAll("[data-archive-view]")) : [];
        const galleries = allGalleries;

        const listenerOpts = { signal: viewSignal };
        let groupControllers = [];
        let lbCleanups = [];
        let switchTimer = null;
        let jumpTimer = null;
        let onTocClick = null;

        function syncAnchors(mode) {
            const activeRoot = mode === "scroll" ? scrollEl : timelineEl;
            const inactiveRoot = mode === "scroll" ? timelineEl : scrollEl;

            inactiveRoot.querySelectorAll("[data-anchor-id]").forEach((el) => {
                if (el.id) el.removeAttribute("id");
            });

            activeRoot.querySelectorAll("[data-anchor-id]").forEach((el) => {
                const anchorId = el.getAttribute("data-anchor-id");
                if (anchorId) el.setAttribute("id", anchorId);
            });
        }

        function setupYearGalleries() {
            groupControllers = [];
            lbCleanups = [];
            if (typeof window.bsodMountScrollGallery !== "function") return;

            galleries.forEach((group) => {
                const track = group.querySelector(".asc-gallery-track");
                const sortMode = group.dataset.sort || "date";
                const slides = (track && typeof window.bsodSortGallerySlides === "function")
                    ? window.bsodSortGallerySlides(track, sortMode, ".asc-card")
                    : Array.from(group.querySelectorAll(".asc-card"));
                const ctrl = window.bsodMountScrollGallery({
                    track,
                    slides,
                    dotsWrap: group.querySelector(".asc-gallery-dots"),
                    counterEl: group.querySelector(".asc-gallery-counter"),
                    prevBtn: group.querySelector('.asc-nav-btn[data-dir="-1"]'),
                    nextBtn: group.querySelector('.asc-nav-btn[data-dir="1"]'),
                    dotClass: "asc-dot",
                    dotLabelPrefix: "Go to slide ",
                    signal: viewSignal
                });
                if (ctrl) groupControllers.push(ctrl);
                if (typeof window.bsodMountGalleryLightbox === "function") {
                    const lbCleanup = window.bsodMountGalleryLightbox({
                        root: group,
                        slides,
                        galleryApi: ctrl,
                        fsBtn: group.querySelector(".asc-fs-btn"),
                        kickerText: group.dataset.year || "archive",
                        signal: viewSignal
                    });
                    if (typeof lbCleanup === "function") lbCleanups.push(lbCleanup);
                }
            });

            if (typeof window.bsodAutoFocusCovers === "function") {
                window.bsodAutoFocusCovers(scrollEl, ".asc-img", viewSignal);
                window.bsodAutoFocusCovers(timelineEl, ".timeline-cover-img", viewSignal);
            }
        }

        function applyView(mode, animateSwitch) {
            if (!page || !timelineEl || !scrollEl) return;
            const resolved = mode === "scroll" ? "scroll" : "timeline";
            page.setAttribute("data-view", resolved);

            timelineEl.setAttribute("aria-hidden", resolved === "timeline" ? "false" : "true");
            scrollEl.setAttribute("aria-hidden", resolved === "scroll" ? "false" : "true");

            syncAnchors(resolved);

            const incoming = resolved === "scroll" ? scrollEl : timelineEl;
            timelineEl.classList.remove("is-leaving");
            scrollEl.classList.remove("is-leaving");

            if (animateSwitch) {
                incoming.classList.remove("is-entering");
                void incoming.offsetWidth;
                incoming.classList.add("is-entering");
            }

            if (resolved === "scroll") {
                requestAnimationFrame(function () {
                    groupControllers.forEach((ctrl) => {
                        ctrl.updateActiveUI(0);
                        ctrl.track.scrollLeft = 0;
                    });
                    if (typeof window.bsodAutoFocusCovers === "function") {
                        window.bsodAutoFocusCovers(scrollEl, ".asc-img", viewSignal);
                    }
                });
            } else if (typeof window.bsodAutoFocusCovers === "function") {
                window.bsodAutoFocusCovers(timelineEl, ".timeline-cover-img", viewSignal);
            }
        }

        function switchView(mode) {
            const resolved = mode === "scroll" ? "scroll" : "timeline";
            const current = page.getAttribute("data-view");
            if (current === resolved) return;

            if (switchTimer) {
                clearTimeout(switchTimer);
                switchTimer = null;
            }

            buttons.forEach((btn) => {
                const isSelected = btn.getAttribute("data-archive-view") === resolved;
                btn.classList.toggle("is-active", isSelected);
                btn.setAttribute("aria-pressed", isSelected ? "true" : "false");
            });

            const outgoing = current === "scroll" ? scrollEl : timelineEl;
            outgoing.classList.remove("is-entering");
            outgoing.classList.add("is-leaving");

            switchTimer = setTimeout(function () {
                switchTimer = null;
                applyView(resolved, true);
            }, 145);
        }

        // Scroll track horizontally when clicking TOC month links while in gallery view
        if (page) {
            onTocClick = function (e) {
                if (page.getAttribute("data-view") !== "scroll") return;
                const a = e.target instanceof Element ? e.target.closest('.toc a[href^="#"]') : null;
                if (!a) return;
                const raw = a.getAttribute("href").slice(1);
                const target = raw ? document.getElementById(raw) : null;
                if (!target || !target.classList.contains("asc-card")) return;

                const ctrl = groupControllers.find((g) => g.slides.indexOf(target) !== -1);
                if (ctrl) {
                    const group = ctrl.track.closest(".asc-year-group");
                    if (group && !group.classList.contains("is-open")) {
                        group.classList.add("is-open");
                        const fb = group.querySelector(".asc-fold-btn");
                        if (fb) {
                            fb.setAttribute("aria-expanded", "true");
                            fb.setAttribute("aria-label", "Collapse gallery");
                            fb.textContent = "[-]";
                        }
                    }
                    const idx = ctrl.slides.indexOf(target);
                    if (jumpTimer) clearTimeout(jumpTimer);
                    jumpTimer = setTimeout(function () {
                        jumpTimer = null;
                        ctrl.goToIndex(idx);
                    }, 120);
                }
            };
            document.addEventListener("click", onTocClick, listenerOpts);
        }

        buttons.forEach((btn) => {
            btn.addEventListener(
                "click",
                function () {
                    const target = btn.getAttribute("data-archive-view");
                    if (target) switchView(target);
                },
                listenerOpts
            );
        });

        function cleanupArchive() {
            if (switchTimer) {
                clearTimeout(switchTimer);
                switchTimer = null;
            }
            if (jumpTimer) {
                clearTimeout(jumpTimer);
                jumpTimer = null;
            }
            if (onTocClick) {
                document.removeEventListener("click", onTocClick);
                onTocClick = null;
            }
            lbCleanups.forEach((fn) => {
                try { fn(); } catch (_) {}
            });
            lbCleanups = [];
            groupControllers.forEach((ctrl) => {
                if (ctrl && typeof ctrl.destroy === "function") {
                    try { ctrl.destroy(); } catch (_) {}
                }
            });
            groupControllers = [];
            localAbort.abort();
        }
        activeArchiveCleanup = cleanupArchive;

        if (activeSignal) {
            activeSignal.addEventListener("abort", cleanupArchive, { once: true });
        }

        setupYearGalleries();
        // Default is the per-year gallery view
        applyView("scroll", false);
    }

    window.bsodHooks = window.bsodHooks || {};
    window.bsodHooks.archiveView = initArchiveView;
    window.bsodHooks.archiveViewCleanup = function () {
        if (typeof activeArchiveCleanup === "function") {
            activeArchiveCleanup();
            activeArchiveCleanup = null;
        }
    };

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", function () {
            initArchiveView(window.bsodCurrentSignal);
        });
    } else {
        initArchiveView(window.bsodCurrentSignal);
    }
})();
