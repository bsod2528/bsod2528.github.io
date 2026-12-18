(function () {
    function initQuote() {
        const quotes = [
            "Games the game - Harry Lewis (W2S)",
        ];

        const box = document.querySelector(".box-2");
        if (!box || box.querySelector(".quote-text")) return;

        const randomQuote = quotes[Math.floor(Math.random() * quotes.length)];
        const sepIdx = randomQuote.lastIndexOf(" - ");
        const quoteText = sepIdx !== -1 ? randomQuote.slice(0, sepIdx) : randomQuote;
        const authorText = sepIdx !== -1 ? randomQuote.slice(sepIdx + 3) : "";

        const quoteEl = document.createElement("blockquote");
        quoteEl.className = "quote-text";

        const lineEl = document.createElement("span");
        lineEl.className = "quote-line";
        lineEl.textContent = quoteText;
        quoteEl.appendChild(lineEl);

        if (authorText) {
            const authorEl = document.createElement("span");
            authorEl.className = "quote-author";
            authorEl.textContent = `— ${authorText}`;
            quoteEl.appendChild(authorEl);
        }

        box.appendChild(quoteEl);
    }

    window.bsodHooks = window.bsodHooks || {};
    window.bsodHooks.quote = initQuote;
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initQuote);
    } else {
        initQuote();
    }
})();
