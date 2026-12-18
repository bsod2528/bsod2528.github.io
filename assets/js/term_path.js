(function () {
    function initTermPath() {
        const root = document.documentElement;
        const toggle = document.getElementById("term-path-toggle");
        if (!toggle || toggle.dataset.tpBound === "1") return;
        toggle.dataset.tpBound = "1";

        function syncAria() {
            const isFolded = root.getAttribute("data-path-folded") === "true";
            toggle.setAttribute("aria-expanded", String(!isFolded));
            toggle.setAttribute(
                "title",
                isFolded ? "Unfold terminal path" : "Fold terminal path"
            );
        }

        syncAria();

        requestAnimationFrame(() => {
            root.classList.add("term-path-animate");
        });

        toggle.addEventListener("click", () => {
            const currentlyFolded = root.getAttribute("data-path-folded") === "true";
            if (currentlyFolded) {
                root.removeAttribute("data-path-folded");
                localStorage.setItem("bsod-path-folded", "0");
            } else {
                root.setAttribute("data-path-folded", "true");
                localStorage.setItem("bsod-path-folded", "1");
            }
            syncAria();
        });
    }

    window.bsodHooks = window.bsodHooks || {};
    window.bsodHooks.termPath = initTermPath;
    initTermPath();
})();
