(function () {
    function getTheme() {
        return document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
    }

    function applyTheme(theme, animateBtn) {
        const next = theme === "light" ? "light" : "dark";
        document.documentElement.setAttribute("data-theme", next);
        const btn = document.getElementById("theme-toggle");
        if (btn) {
            if (animateBtn) {
                btn.classList.remove("is-switching");
                void btn.offsetWidth;
                btn.classList.add("is-switching");
            }
            const icon = btn.querySelector(".theme-icon") || btn;
            icon.textContent = next === "light" ? "\u263E" : "\u2600\uFE0E";
        }
        return next;
    }

    function setTheme(theme) {
        const next = applyTheme(theme, true);
        try {
            localStorage.setItem("bsod-theme", next);
        } catch (_) {}
        return next;
    }

    function toggleTheme() {
        return setTheme(getTheme() === "dark" ? "light" : "dark");
    }

    const saved = (() => {
        try {
            return localStorage.getItem("bsod-theme");
        } catch (_) {
            return null;
        }
    })();
    const system = window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    applyTheme(saved || system, false);

    const btn = document.getElementById("theme-toggle");
    if (btn) {
        btn.addEventListener("click", () => toggleTheme());
    }

    document.addEventListener("keydown", (e) => {
        const keyLower = (e.key || "").toLowerCase();
        if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (keyLower === "t" || e.code === "KeyT")) {
            e.preventDefault();
            toggleTheme();
        }
    });

    window.bsodTheme = {
        get: getTheme,
        set: setTheme,
        toggle: toggleTheme
    };
})();
