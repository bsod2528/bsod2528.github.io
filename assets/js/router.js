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
        "/assets/js/sitemap.js": "sitemap"
    };

    const STATIC_SCRIPTS = new Set([
        "/assets/js/init_theme.js",
        "/assets/js/theme.js",
        "/assets/js/prism.js",
        "/assets/js/go_up.js",
        "/assets/js/scroll.js",
        "/assets/js/dock_player.js",
        "/assets/js/analytics.js",
        "/assets/js/router.js",
        "/assets/js/spotlight.js"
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
    document.querySelectorAll("script[src]").forEach((s) => {
        const p = normScriptPath(s.getAttribute("src"));
        if (p) loadedScripts.add(p);
    });

    let currentAbort = new AbortController();
    let navSeq = 0;

    function loadExternalScript(rawSrc, normPath) {
        return new Promise((resolve) => {
            const el = document.createElement("script");
            el.src = rawSrc;
            el.onload = () => {
                loadedScripts.add(normPath);
                resolve(true);
            };
            el.onerror = () => resolve(false);
            document.body.appendChild(el);
        });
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
        document.querySelectorAll(".v-lang-tooltip, .stats-tooltip").forEach((el) => {
            el.classList.remove("is-visible", "is-rich");
        });
    }

    async function navigateTo(targetUrl, opts = {}) {
        const { push = true } = opts;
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
        const signal = currentAbort.signal;

        hideStrayTooltips();

        const nextRoot = doc.documentElement;
        const nextMusic = nextRoot.getAttribute("data-page-music") || "";
        const nextPageUrl = nextRoot.getAttribute("data-page-url") || url.pathname;
        document.documentElement.setAttribute("data-page-music", nextMusic);
        document.documentElement.setAttribute("data-page-url", nextPageUrl);
        if (typeof window.bsodApplyPalette === "function") {
            window.bsodApplyPalette();
        }

        document.title = doc.title || document.title;
        syncProgressBar(doc);

        if (push) {
            window.history.pushState({ bsodUrl: url.href }, "", url.href);
        }

        const docScripts = [];
        doc.querySelectorAll("script[src]").forEach((s) => {
            const raw = s.getAttribute("src");
            const p = normScriptPath(raw);
            if (!p || STATIC_SCRIPTS.has(p) || p.startsWith("//") || !raw.startsWith("/")) {
                if (raw && raw.startsWith("/") && p && !STATIC_SCRIPTS.has(p)) {
                    docScripts.push({ raw, path: p });
                }
                return;
            }
            docScripts.push({ raw, path: p });
        });

        const importedChild = document.importNode(nextChild, true);
        importedChild.querySelectorAll("script[src]").forEach((s) => s.remove());
        curChild.replaceWith(importedChild);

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

        ["termPath", "spotlightSync", "responsive", "musicPlayer"].forEach((hookName) => {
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
