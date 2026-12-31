(function () {
    const gallery = document.getElementById("links-gallery");
    if (!gallery || gallery.dataset.lgBound === "true") return;

    if (window.bsodHooks && typeof window.bsodHooks.latestGallery === "function") {
        window.bsodHooks.latestGallery(window.bsodCurrentSignal);
        return;
    }

    const track = gallery.querySelector(".lg-track");
    const slides = Array.from(gallery.querySelectorAll(".lg-slide"));
    if (!track || slides.length === 0) return;

    if (slides.length === 1) {
        slides[0].classList.add("is-active");
        return;
    }

    if (typeof window.bsodMountScrollGallery === "function") {
        window.bsodMountScrollGallery({
            track,
            slides,
            dotsWrap: gallery.querySelector(".lg-dots"),
            counterEl: gallery.querySelector(".lg-counter"),
            prevBtn: gallery.querySelector(".lg-prev"),
            nextBtn: gallery.querySelector(".lg-next"),
            dotClass: "lg-dot"
        });
    }
})();
