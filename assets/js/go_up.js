(function () {
    var dock = document.getElementById("corner-dock");
    var btn = document.getElementById("scroll-top");
    if (!btn && !dock) return;

    var shown = false;
    var lastLift = -1;
    var rafPending = false;

    function syncDockPosition() {
        if (!dock) return;
        var footer = document.querySelector(".footer");
        if (!footer) {
            if (lastLift !== 0) {
                lastLift = 0;
                dock.style.transform = "";
            }
            return;
        }
        var footerRect = footer.getBoundingClientRect();
        var dockRect = dock.getBoundingClientRect();
        var baseBottom = parseFloat(getComputedStyle(dock).bottom) || 14;
        var winH = window.innerHeight || document.documentElement.clientHeight;
        var restBottom = winH - baseBottom;
        var restTop = restBottom - dockRect.height;
        var gap = 10;

        var lift = 0;
        if (footerRect.top < restBottom && footerRect.bottom > restTop - gap) {
            lift = Math.max(0, Math.round(restBottom - (footerRect.top - gap)));
        }

        if (lift !== lastLift) {
            lastLift = lift;
            dock.style.transform = lift > 0 ? "translate3d(0, " + (-lift) + "px, 0)" : "";
        }
    }

    function syncAll() {
        rafPending = false;
        if (btn) {
            var next = window.scrollY > 300;
            if (next !== shown) {
                shown = next;
                btn.classList.toggle("visible", next);
            }
        }
        syncDockPosition();
    }

    function requestSync() {
        if (!rafPending) {
            rafPending = true;
            requestAnimationFrame(syncAll);
        }
    }

    window.addEventListener("scroll", requestSync, { passive: true });
    window.addEventListener("resize", requestSync, { passive: true });

    if (typeof ResizeObserver === "function") {
        var ro = new ResizeObserver(requestSync);
        ro.observe(document.body);
    }

    if (btn) {
        btn.addEventListener("click", function () {
            window.scrollTo({ top: 0, behavior: "smooth" });
        });
    }

    syncAll();
})();
