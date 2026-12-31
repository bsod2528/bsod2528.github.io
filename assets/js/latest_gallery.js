(function () {
    if (window.bsodHooks && typeof window.bsodHooks.latestGallery === "function") {
        if (document.readyState !== "loading") {
            window.bsodHooks.latestGallery(window.bsodCurrentSignal);
        }
        return;
    }

    const mountedCleanups = new Map();

    function sortSlides(track, sortMode = "order", selector = ".lg-slide") {
        const slides = Array.from(track.querySelectorAll(selector));
        const mode = String(sortMode || "order").toLowerCase().trim();
        if (slides.length <= 1 || mode === "manual") return slides;

        const indexed = slides.map((el, idx) => {
            const rawOrder = el.getAttribute("data-order");
            const parsedOrder = rawOrder !== null && rawOrder.trim() !== "" ? Number(rawOrder) : NaN;
            const rawNo = el.getAttribute("data-blog-no");
            const parsedNo = rawNo !== null && rawNo.trim() !== "" ? Number(rawNo) : NaN;
            return {
                el,
                idx,
                hasOrder: Number.isFinite(parsedOrder),
                order: Number.isFinite(parsedOrder) ? parsedOrder : Infinity,
                hasNo: Number.isFinite(parsedNo),
                blogNo: Number.isFinite(parsedNo) ? parsedNo : 0,
                date: el.getAttribute("data-date") || "",
                title: (el.getAttribute("data-title") || "").trim()
            };
        });

        indexed.sort((a, b) => {
            if (mode === "title") {
                const cmp = a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: "base" });
                if (cmp !== 0) return cmp;
                return a.idx - b.idx;
            }
            if (mode === "date-asc") {
                if (a.date !== b.date) {
                    if (!a.date) return 1;
                    if (!b.date) return -1;
                    return a.date < b.date ? -1 : 1;
                }
                if (a.hasNo !== b.hasNo) return a.hasNo ? -1 : 1;
                if (a.blogNo !== b.blogNo) return a.blogNo - b.blogNo;
                return a.idx - b.idx;
            }
            if (mode === "date" || mode === "date-desc") {
                if (a.date !== b.date) return a.date > b.date ? -1 : 1;
                if (a.hasNo !== b.hasNo) return a.hasNo ? -1 : 1;
                if (a.blogNo !== b.blogNo) return b.blogNo - a.blogNo;
                if (a.hasOrder !== b.hasOrder) return a.hasOrder ? -1 : 1;
                if (a.order !== b.order) return a.order - b.order;
                return a.idx - b.idx;
            }
            if (a.hasOrder !== b.hasOrder) return a.hasOrder ? -1 : 1;
            if (a.order !== b.order) return a.order - b.order;
            if (a.date !== b.date) return a.date > b.date ? -1 : 1;
            if (a.hasNo !== b.hasNo) return a.hasNo ? -1 : 1;
            if (a.blogNo !== b.blogNo) return b.blogNo - a.blogNo;
            return a.idx - b.idx;
        });

        const changed = indexed.some((item, i) => item.el !== slides[i]);
        if (changed) {
            const frag = document.createDocumentFragment();
            indexed.forEach((item) => frag.appendChild(item.el));
            track.appendChild(frag);
        }

        return indexed.map((item) => item.el);
    }

    function mountGallery(root, signal) {
        if (!root || root.dataset.lgBound === "true") return;
        const track = root.querySelector(".lg-track");
        if (!track) return;

        const sortMode = root.dataset.sort || (root.dataset.preserveOrder === "true" ? "manual" : "order");
        const slides = sortSlides(track, sortMode, ".lg-slide");
        const total = slides.length;
        if (total === 0) return;

        slides.forEach((slideEl, i) => {
            slideEl.classList.toggle("is-active", i === 0);
        });

        root.dataset.lgBound = "true";
        const localAbort = new AbortController();
        const activeSignal = localAbort.signal;
        const onExternalAbort = () => combinedCleanup();
        if (signal) {
            if (signal.aborted) return;
            signal.addEventListener("abort", onExternalAbort, { once: true });
        }

        let galleryApi = null;
        if (total === 1) {
            slides[0].classList.add("is-active");
        } else if (typeof window.bsodMountScrollGallery === "function") {
            galleryApi = window.bsodMountScrollGallery({
                track,
                slides,
                dotsWrap: root.querySelector(".lg-dots"),
                counterEl: root.querySelector(".lg-counter"),
                prevBtn: root.querySelector(".lg-prev"),
                nextBtn: root.querySelector(".lg-next"),
                dotClass: "lg-dot",
                signal: activeSignal
            });
        }

        const gate = window.bsodMediaGate;
        let gateCleanup = null;
        if (gate) {
            gateCleanup = root.dataset.lgProtected === "true"
                ? gate.setupProtectedGallery(root, galleryApi, activeSignal)
                : gate.setupPublicHlsVideos(root, activeSignal);
        }

        const lbCleanup = typeof window.bsodMountGalleryLightbox === "function"
            ? window.bsodMountGalleryLightbox({ root, slides, galleryApi, signal: activeSignal })
            : () => {};

        if (typeof window.bsodAutoFocusCovers === "function") {
            window.bsodAutoFocusCovers(root, ".lg-preview", activeSignal);
        } else {
            document.addEventListener("DOMContentLoaded", () => {
                if (typeof window.bsodAutoFocusCovers === "function") {
                    window.bsodAutoFocusCovers(root, ".lg-preview", activeSignal);
                }
            }, { once: true, signal: activeSignal });
        }

        if (typeof window.bsodMountVideoControls === "function") {
            slides.forEach((slideEl, slideIdx) => {
                const vid = slideEl.querySelector("video.lg-video, video");
                if (!vid) return;
                const host = vid.closest(".lg-media-wrap") || slideEl;
                window.bsodMountVideoControls(vid, host, {
                    signal: activeSignal,
                    showFullscreen: true,
                    onFullscreen: () => {
                        if (typeof lbCleanup.openAt === "function") {
                            lbCleanup.openAt(slideIdx);
                        }
                    }
                });
            });
        }

        let cleaned = false;
        const combinedCleanup = () => {
            if (cleaned) return;
            cleaned = true;
            mountedCleanups.delete(root);
            if (signal) {
                signal.removeEventListener("abort", onExternalAbort);
            }
            localAbort.abort();
            if (typeof lbCleanup === "function") lbCleanup();
            if (typeof gateCleanup === "function") gateCleanup();
        };

        mountedCleanups.set(root, combinedCleanup);
    }

    function cleanupDetachedGalleries() {
        for (const [root, cleanup] of mountedCleanups.entries()) {
            if (!document.contains(root)) {
                try {
                    cleanup();
                } catch (_) {}
                mountedCleanups.delete(root);
            }
        }
    }

    function initLatestGalleries(signal) {
        cleanupDetachedGalleries();
        document.querySelectorAll(".latest-gallery").forEach((el) => {
            mountGallery(el, signal);
        });
    }

    window.bsodHooks = window.bsodHooks || {};
    window.bsodHooks.latestGallery = initLatestGalleries;
    window.bsodHooks.latestGalleryCleanup = cleanupDetachedGalleries;
    window.bsodSortGallerySlides = sortSlides;

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => {
            initLatestGalleries(window.bsodCurrentSignal);
        });
    } else {
        initLatestGalleries(window.bsodCurrentSignal);
    }
})();
