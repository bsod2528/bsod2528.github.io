(function () {
    var dock = document.getElementById("corner-dock");
    var btn = document.getElementById("scroll-top");
    if (!btn && !dock) return;

    var shown = false;
    var lastLift = -1;
    var lastPct = -1;
    var rafPending = false;
    var cachedBaseBottom = 14;

    function updateBaseBottom() {
        if (!dock) return;
        cachedBaseBottom = parseFloat(getComputedStyle(dock).bottom) || 14;
    }

    function syncAll() {
        rafPending = false;

        // Read all layout metrics before performing DOM writes
        var scrollY = window.scrollY;
        var winH = window.innerHeight || document.documentElement.clientHeight;
        var maxScroll = btn ? Math.max(1, document.documentElement.scrollHeight - winH) : 1;
        var footer = dock ? document.querySelector(".footer") : null;
        var footerRect = footer ? footer.getBoundingClientRect() : null;
        var dockRect = footer && dock ? dock.getBoundingClientRect() : null;

        if (btn) {
            var next = scrollY > 300;
            if (next !== shown) {
                shown = next;
                btn.classList.toggle("visible", next);
            }
            var pct = Math.max(0, Math.min(1, scrollY / maxScroll));
            var rounded = Math.round(pct * 1000) / 1000;
            if (rounded !== lastPct) {
                lastPct = rounded;
                btn.style.setProperty("--scroll-pct", String(rounded));
            }
        }

        if (dock) {
            var lift = 0;
            if (footerRect && dockRect) {
                var restBottom = winH - cachedBaseBottom;
                var restTop = restBottom - dockRect.height;
                var gap = 10;
                if (footerRect.top < restBottom && footerRect.bottom > restTop - gap) {
                    lift = Math.max(0, Math.round(restBottom - (footerRect.top - gap)));
                }
            }
            if (lift !== lastLift) {
                lastLift = lift;
                dock.style.transform = lift > 0 ? "translate3d(0, " + (-lift) + "px, 0)" : "";
            }
        }
    }

    function requestSync() {
        if (!rafPending) {
            rafPending = true;
            requestAnimationFrame(syncAll);
        }
    }

    window.addEventListener("scroll", requestSync, { passive: true });
    window.addEventListener("resize", function () {
        updateBaseBottom();
        requestSync();
    }, { passive: true });

    if (typeof ResizeObserver === "function") {
        var ro = new ResizeObserver(requestSync);
        ro.observe(document.body);
    }

    if (btn) {
        btn.addEventListener("click", function () {
            if (typeof window.bsodSmoothScrollTo === "function") {
                window.bsodSmoothScrollTo(0);
            } else {
                window.scrollTo({ top: 0, behavior: "smooth" });
            }
        });
    }

    updateBaseBottom();
    syncAll();
})();
