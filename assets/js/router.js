(function () {
    if (!window.fetch || !window.DOMParser || !window.history || !window.history.pushState) {
        return;
    }

    const SCRIPT_HOOKS = {
        "/assets/js/term_path.js": "termPath",
        "/assets/js/responsive.js": "responsive",
        "/assets/js/music_player.js": "musicPlayer",
        "/assets/js/stats.js": "stats",
        "/assets/js/dump.js": "dump",
        "/assets/js/tags_filter.js": "tagsFilter",
        "/assets/js/graph.js": "graph",
        "/assets/js/not_found.js": "notFound",
        "/assets/js/stopcode.js": "stopcode",
        "/assets/js/contact.js": "contact",
        "/assets/js/post_read.js": "postRead",
        "/assets/js/command_ui.js": "commandUi",
        "/assets/js/quote.js": "quote",
        "/assets/js/sitemap.js": "sitemap",
        "/assets/js/latest_gallery.js": "latestGallery",
        "/assets/js/archive_view.js": "archiveView",
        "/assets/js/media_vault.js": "mediaVault",
        "/assets/js/project_toggler.js": "ventures"
    };

    const STATIC_SCRIPTS = new Set([
        "/assets/js/init_theme.js",
        "/assets/js/theme.js",
        "/assets/js/archive_banner.js",
        "/assets/js/callout_squiggles.js",
        "/assets/js/prism.js",
        "/assets/js/go_up.js",
        "/assets/js/scroll.js",
        "/assets/js/cover_focus.js",
        "/assets/js/dock_player.js",
        "/assets/js/analytics.js",
        "/assets/js/router.js",
        "/assets/js/spotlight.js",
        "/assets/js/graph_engine.js",
        "/assets/js/link_preview.js",
        "/assets/js/media_auth.js",
        "/assets/js/video_controls.js",
        "/assets/js/gallery_lightbox.js",
        "/assets/js/media_gate.js"
    ]);

    const SKIP_EXT_RE = /\.(mp3|mp4|webm|ogg|wav|m4a|png|jpe?g|gif|svg|webp|ico|pdf|txt|sql|xml|json|zip|css|js)$/i;

    function normScriptPath(src) {
        try {
            return new URL(src, window.location.origin).pathname;
        } catch (_) {
            return "";
        }
    }

    const loadedScripts = new Set();
    const pendingScripts = new Map();
    document.querySelectorAll("script[src]").forEach((s) => {
        const p = normScriptPath(s.getAttribute("src"));
        if (p) loadedScripts.add(p);
    });

    let currentAbort = window.bsodAbortController || new AbortController();
    window.bsodAbortController = currentAbort;
    window.bsodCurrentSignal = currentAbort.signal;
    let navSeq = 0;

    let graphDataCache = null;
    let graphDataPromise = null;
    window.bsodGetGraphData = function bsodGetGraphData() {
        if (graphDataCache) return Promise.resolve(graphDataCache);
        if (!graphDataPromise) {
            graphDataPromise = fetch("/assets/data/graph.json")
                .then((res) => (res.ok ? res.json() : null))
                .then((data) => {
                    if (data) {
                        graphDataCache = data;
                    } else {
                        graphDataPromise = null;
                    }
                    return data;
                })
                .catch(() => {
                    graphDataPromise = null;
                    return null;
                });
        }
        return graphDataPromise;
    };

    function stopDetachedMedia(containerEl) {
        if (!containerEl) return;
        containerEl.querySelectorAll("video, audio").forEach((media) => {
            try {
                if (!media.paused) media.pause();
                media.muted = true;
                media.removeAttribute("src");
                media.querySelectorAll("source").forEach((srcEl) => srcEl.removeAttribute("src"));
                media.load();
            } catch (_) {}
        });
    }

    function loadExternalScript(rawSrc, normPath) {
        if (loadedScripts.has(normPath)) return Promise.resolve(true);
        if (pendingScripts.has(normPath)) return pendingScripts.get(normPath);

        const promise = new Promise((resolve) => {
            const el = document.createElement("script");
            el.src = rawSrc;
            el.onload = () => {
                loadedScripts.add(normPath);
                pendingScripts.delete(normPath);
                resolve(true);
            };
            el.onerror = () => {
                pendingScripts.delete(normPath);
                resolve(false);
            };
            document.body.appendChild(el);
        });

        pendingScripts.set(normPath, promise);
        return promise;
    }

    function runInlineScripts(containerEl) {
        Array.from(containerEl.querySelectorAll("script")).forEach((oldScript) => {
            if (oldScript.src || (oldScript.type && oldScript.type !== "text/javascript")) {
                return;
            }
            const fresh = document.createElement("script");
            fresh.textContent = oldScript.textContent;
            oldScript.replaceWith(fresh);
        });
    }

    function syncProgressBar(nextDoc) {
        const curProg = document.getElementById("post-progress");
        const nextProg = nextDoc.getElementById("post-progress");
        if (nextProg && !curProg) {
            const div = document.createElement("div");
            div.className = "post-progress";
            div.id = "post-progress";
            div.setAttribute("aria-hidden", "true");
            document.body.insertBefore(div, document.body.firstChild);
        } else if (!nextProg && curProg) {
            curProg.remove();
        }
    }

    function hideStrayTooltips() {
        document.querySelectorAll(".v-lang-tooltip, .stats-tooltip, #mmap-tooltip").forEach((el) => {
            el.classList.remove("is-visible", "is-rich");
        });
    }

    async function navigateTo(targetUrl, opts = {}) {
        const { push = true, replace = false } = opts;
        const seq = ++navSeq;

        let url;
        try {
            url = new URL(targetUrl, window.location.href);
        } catch (_) {
            window.location.href = targetUrl;
            return;
        }

        if (url.origin !== window.location.origin || SKIP_EXT_RE.test(url.pathname)) {
            window.location.href = url.href;
            return;
        }

        let res;
        try {
            res = await fetch(url.href, { headers: { "X-Requested-With": "bsod-router" } });
        } catch (_) {
            window.location.href = url.href;
            return;
        }
        if (seq !== navSeq) return;

        const ct = (res.headers.get("content-type") || "").toLowerCase();
        if ((!res.ok && res.status !== 404) || (ct && !ct.includes("text/html"))) {
            window.location.href = url.href;
            return;
        }

        let html;
        try {
            html = await res.text();
        } catch (_) {
            window.location.href = url.href;
            return;
        }
        if (seq !== navSeq) return;

        const doc = new DOMParser().parseFromString(html, "text/html");
        const nextChild = doc.querySelector(".child-container");
        const curChild = document.querySelector(".child-container");
        if (!nextChild || !curChild) {
            window.location.href = url.href;
            return;
        }

        currentAbort.abort();
        currentAbort = new AbortController();
        window.bsodAbortController = currentAbort;
        const signal = currentAbort.signal;
        window.bsodCurrentSignal = signal;

        if (window.bsodHooks) {
            [
                "notFoundCleanup",
                "stopcodeCleanup",
                "graphCleanup",
                "statsCleanup",
                "postReadCleanup",
                "dumpCleanup",
                "archiveViewCleanup",
                "musicPlayerCleanup",
                "mediaVaultCleanup",
                "venturesCleanup",
                "linkPreviewHide"
            ].forEach((hook) => {
                if (typeof window.bsodHooks[hook] === "function") {
                    try {
                        window.bsodHooks[hook]();
                    } catch (_) {}
                }
            });
        }
        stopDetachedMedia(curChild);

        hideStrayTooltips();

        const nextRoot = doc.documentElement;
        const nextMusic = nextRoot.getAttribute("data-page-music") || "";
        const nextPageUrl = nextRoot.getAttribute("data-page-url") || url.pathname;
        const nextLinkPreview = nextRoot.getAttribute("data-link-preview") || "true";
        document.documentElement.setAttribute("data-page-music", nextMusic);
        document.documentElement.setAttribute("data-page-url", nextPageUrl);
        document.documentElement.setAttribute("data-link-preview", nextLinkPreview);
        if (typeof window.bsodApplyPalette === "function") {
            window.bsodApplyPalette();
        }

        document.title = doc.title || document.title;
        syncProgressBar(doc);

        if (replace) {
            window.history.replaceState({ bsodUrl: url.href }, "", url.href);
        } else if (push) {
            window.history.pushState({ bsodUrl: url.href }, "", url.href);
        }

        const docScripts = [];
        doc.querySelectorAll("script[src]").forEach((s) => {
            const raw = s.getAttribute("src");
            if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return;
            const p = normScriptPath(raw);
            if (!p || STATIC_SCRIPTS.has(p)) return;
            docScripts.push({ raw, path: p });
        });

        const importedChild = document.importNode(nextChild, true);
        importedChild.querySelectorAll("script[src]").forEach((s) => s.remove());
        curChild.replaceWith(importedChild);

        if (window.bsodHooks && typeof window.bsodHooks.latestGalleryCleanup === "function") {
            window.bsodHooks.latestGalleryCleanup();
        }

        const justLoaded = new Set();
        for (const item of docScripts) {
            if (!loadedScripts.has(item.path)) {
                await loadExternalScript(item.raw, item.path);
                if (seq !== navSeq) return;
                justLoaded.add(item.path);
            }
        }

        runInlineScripts(importedChild);

        const hooks = window.bsodHooks || {};
        const ranHooks = new Set();

        ["termPath", "spotlightSync", "responsive", "musicPlayer", "archiveBanner", "calloutSquiggles"].forEach((hookName) => {
            const matchingPath = Object.keys(SCRIPT_HOOKS).find((k) => SCRIPT_HOOKS[k] === hookName);
            if (typeof hooks[hookName] === "function" && (!matchingPath || !justLoaded.has(matchingPath))) {
                hooks[hookName](signal);
                ranHooks.add(hookName);
            }
        });

        docScripts.forEach(({ path }) => {
            const hookName = SCRIPT_HOOKS[path];
            if (!hookName || ranHooks.has(hookName) || justLoaded.has(path)) return;
            if (typeof hooks[hookName] === "function") {
                hooks[hookName](signal);
                ranHooks.add(hookName);
            }
        });

        if (window.Prism && typeof window.Prism.highlightAll === "function") {
            window.Prism.highlightAll();
        }

        if (url.hash) {
            let target = null;
            try {
                target = document.getElementById(decodeURIComponent(url.hash.slice(1)));
            } catch (_) {}
            if (target) {
                target.scrollIntoView();
            } else {
                window.scrollTo(0, 0);
            }
        } else {
            window.scrollTo(0, 0);
        }

        if (window.bsodDockPlayer && typeof window.bsodDockPlayer.syncVisibility === "function") {
            window.bsodDockPlayer.syncVisibility();
        }

        if (typeof window.bsodTrackPage === "function") {
            window.bsodTrackPage(url.pathname);
        }
    }

    document.addEventListener("click", (e) => {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
            return;
        }
        const anchor = e.target instanceof Element ? e.target.closest("a[href]") : null;
        if (!anchor) return;
        if (anchor.target && anchor.target !== "_self") return;
        if (anchor.hasAttribute("download") || anchor.hasAttribute("data-no-pjax")) return;

        const rawHref = anchor.getAttribute("href");
        if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("mailto:") || rawHref.startsWith("tel:") || rawHref.startsWith("javascript:")) {
            return;
        }

        let url;
        try {
            url = new URL(anchor.href, window.location.href);
        } catch (_) {
            return;
        }

        if (url.origin !== window.location.origin) return;
        if (SKIP_EXT_RE.test(url.pathname)) return;
        if (url.pathname === window.location.pathname && url.search === window.location.search && url.hash) {
            return;
        }

        e.preventDefault();
        navigateTo(url.href, { push: true });
    });

    window.bsodNavigate = navigateTo;

    window.addEventListener("popstate", () => {
        navigateTo(window.location.href, { push: false });
    });
})();
