(function () {
    const TRACK_URL = "https://api.bsod2528.site/site/track";

    function normPage(rawPath) {
        const p = String(rawPath || window.location.pathname || "/").split(/[?#]/)[0];
        return p.startsWith("/") ? p : `/${p}`;
    }

    function getSource() {
        try {
            const params = new URLSearchParams(window.location.search);
            const tag = params.get("src") || params.get("utm_source") || params.get("ref") || "";
            if (tag.trim()) return tag.trim().toLowerCase().slice(0, 60);
        } catch (_) {}
        return "";
    }

    function getReferrerHost() {
        try {
            if (!document.referrer) return "";
            return new URL(document.referrer).hostname.replace(/^www\./, "").toLowerCase();
        } catch (_) {
            return "";
        }
    }

    function getDevice() {
        const w = window.innerWidth || screen.width || 1024;
        if (w <= 640) return "mobile";
        if (w <= 1024) return "tablet";
        return "desktop";
    }

    const sessionMeta = {
        source: getSource(),
        referrer: getReferrerHost(),
        device: getDevice()
    };

    function isLocalHost() {
        const h = window.location.hostname;
        return h === "localhost" || h === "127.0.0.1";
    }

    function sendTrack(kind, page, target, label) {
        if (isLocalHost()) return;
        if (!page || page.startsWith("/links/stats")) return;
        const payload = JSON.stringify({
            kind,
            page,
            target,
            label,
            source: sessionMeta.source,
            referrer: sessionMeta.referrer,
            device: sessionMeta.device
        });
        try {
            fetch(TRACK_URL, {
                method: "POST",
                mode: "cors",
                keepalive: true,
                headers: { "Content-Type": "application/json" },
                body: payload
            }).catch(() => {});
        } catch (_) {}
    }

    let lastTracked = "";
    function trackPage(rawPath) {
        const page = normPage(rawPath);
        if (page.startsWith("/links/stats")) return;
        if (lastTracked === page) return;
        lastTracked = page;
        sendTrack("view", page, page, page);
    }

    window.bsodTrackPage = trackPage;
    trackPage(window.location.pathname);

    document.addEventListener("click", (e) => {
        const el = e.target instanceof Element ? e.target.closest("[data-track-target], a[href]") : null;
        if (!el) return;
        const currentPage = normPage(window.location.pathname);
        if (currentPage.startsWith("/links/stats")) return;

        const explicit = el.getAttribute("data-track-target");
        if (explicit) {
            const label = el.getAttribute("data-track-label") || explicit;
            sendTrack("click", currentPage, explicit, label);
            return;
        }

        const href = el.getAttribute("href") || "";
        if (!href || href.startsWith("#") || href.startsWith("javascript:")) return;
        let url;
        try {
            url = new URL(el.href, window.location.href);
        } catch (_) {
            return;
        }
        if (url.origin !== window.location.origin) {
            const host = url.hostname.replace(/^www\./, "");
            const text = (el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 48);
            const label = text ? `${text} (${host})` : url.href.slice(0, 80);
            sendTrack("click", currentPage, `ext:${host}:${url.pathname.slice(0, 40)}`, label);
        }
    });
})();
