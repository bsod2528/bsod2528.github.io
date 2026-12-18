(function () {
    const gallery = document.getElementById("links-gallery");
    if (!gallery) return;

    const slides = Array.from(gallery.querySelectorAll(".links-slide"));
    if (slides.length <= 1) return;

    const prevBtn = document.getElementById("links-prev");
    const nextBtn = document.getElementById("links-next");
    const countEl = document.getElementById("links-gallery-count");
    const dots = Array.from(gallery.querySelectorAll(".links-gallery-dot"));

    let idx = 0;

    function showSlide(nextIdx) {
        idx = ((nextIdx % slides.length) + slides.length) % slides.length;
        slides.forEach((slide, i) => {
            const active = i === idx;
            slide.hidden = !active;
            slide.classList.toggle("is-active", active);
        });
        dots.forEach((dot, i) => {
            dot.classList.toggle("is-active", i === idx);
        });
        if (countEl) {
            countEl.textContent = `${idx + 1} / ${slides.length}`;
        }
        const accent = slides[idx].style.getPropertyValue("--rel-accent");
        if (accent) {
            gallery.style.setProperty("--rel-accent", accent);
        }
    }

    if (prevBtn) prevBtn.addEventListener("click", () => showSlide(idx - 1));
    if (nextBtn) nextBtn.addEventListener("click", () => showSlide(idx + 1));
    dots.forEach((dot) => {
        dot.addEventListener("click", () => {
            const target = Number(dot.dataset.slide);
            if (Number.isFinite(target)) showSlide(target);
        });
    });

    gallery.addEventListener("keydown", (e) => {
        if (e.key === "ArrowLeft") {
            e.preventDefault();
            showSlide(idx - 1);
        } else if (e.key === "ArrowRight") {
            e.preventDefault();
            showSlide(idx + 1);
        }
    });

    let touchStartX = null;
    gallery.addEventListener("touchstart", (e) => {
        if (e.touches.length === 1) touchStartX = e.touches[0].clientX;
    }, { passive: true });
    gallery.addEventListener("touchend", (e) => {
        if (touchStartX === null || !e.changedTouches.length) return;
        const dx = e.changedTouches[0].clientX - touchStartX;
        touchStartX = null;
        if (Math.abs(dx) > 40) {
            showSlide(dx < 0 ? idx + 1 : idx - 1);
        }
    }, { passive: true });

    showSlide(0);
})();
