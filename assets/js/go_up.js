(function () {
    var btn = document.getElementById("scroll-top");
    if (!btn) return;

    var shown = false;
    var rafPending = false;

    function syncScrollBtn() {
        rafPending = false;
        var next = window.scrollY > 300;
        if (next !== shown) {
            shown = next;
            btn.classList.toggle("visible", next);
        }
    }

    window.addEventListener("scroll", function () {
        if (!rafPending) {
            rafPending = true;
            requestAnimationFrame(syncScrollBtn);
        }
    }, { passive: true });

    btn.addEventListener("click", function () {
        window.scrollTo({ top: 0, behavior: "smooth" });
    });
})();
