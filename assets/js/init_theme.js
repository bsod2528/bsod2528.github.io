if (!window.bsodAbortController) {
    window.bsodAbortController = new AbortController();
    window.bsodCurrentSignal = window.bsodAbortController.signal;
}

document.addEventListener("contextmenu", (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;
    if (target.closest(".lg-photo-backdrop, .lg-preview, .mv-backdrop, .mv-img, .lg-video")) {
        e.preventDefault();
    }
});

(function () {
    const root = document.documentElement;
    const saved = localStorage.getItem("bsod-theme");
    const system = window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    root.setAttribute("data-theme", saved || system);

    if (localStorage.getItem("bsod-path-folded") === "1") {
        root.setAttribute("data-path-folded", "true");
    }

    const palettes = ["purple-red", "cyan-gold", "mint-apricot", "sky-lime", "seafoam-sand"];
    const STORAGE_KEY = "bsod-music-palette-unlocked";

    function applyRandomTheme() {
        const pageUrl = root.getAttribute("data-page-url") || window.location.pathname || "";
        const isMusicPage = Boolean(root.getAttribute("data-page-music"));
        const isVenturesPage = /^\/pages\/ventures(\.html)?$/i.test(pageUrl);

        let unlocked = false;
        try {
            unlocked = localStorage.getItem(STORAGE_KEY) === "1";
        } catch (_) {}

        let picked;
        if ((isMusicPage || isVenturesPage) && !unlocked) {
            picked = "purple-red";
        } else {
            picked = palettes[Math.floor(Math.random() * palettes.length)];
        }

        root.setAttribute("data-music-palette", picked);
        if (Math.random() < 0.5) {
            root.setAttribute("data-music-flip", "true");
        } else {
            root.removeAttribute("data-music-flip");
        }

        if (isMusicPage && !unlocked) {
            try {
                localStorage.setItem(STORAGE_KEY, "1");
            } catch (_) {}
        }
    }

    window.bsodApplyPalette = applyRandomTheme;
    applyRandomTheme();
    window.addEventListener("pageshow", function (e) {
        if (e.persisted) {
            applyRandomTheme();
        }
    });
})();
