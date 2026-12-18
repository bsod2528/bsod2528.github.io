(function () {
    const API_URL = "https://api.bsod2528.site/links/analytics";
    const TOKEN_KEY = "bsod-links-analytics-token";

    const authCard = document.getElementById("lstats-auth-card");
    const authForm = document.getElementById("lstats-auth-form");
    const tokenInput = document.getElementById("lstats-token-input");
    const authStatus = document.getElementById("lstats-auth-status");
    const dash = document.getElementById("lstats-dash");
    const controls = document.getElementById("lstats-controls");
    const refreshBtn = document.getElementById("lstats-refresh");
    const logoutBtn = document.getElementById("lstats-logout");
    const pagesCard = document.getElementById("ls-pages-card");
    const dayBtns = Array.from(document.querySelectorAll("[data-days]"));
    const scopeBtns = Array.from(document.querySelectorAll("[data-scope]"));

    let activeDays = 30;
    let activeScope = "all";

    function getSavedToken() {
        try {
            return localStorage.getItem(TOKEN_KEY) || "";
        } catch (_) {
            return "";
        }
    }

    function saveToken(tok) {
        try {
            if (tok) localStorage.setItem(TOKEN_KEY, tok);
            else localStorage.removeItem(TOKEN_KEY);
        } catch (_) {}
    }

    function setAuthError(msg) {
        if (authStatus) authStatus.textContent = msg || "";
    }

    function renderBarList(el, items, valueFn, nameFn, subFn, emptyMsg) {
        if (!el) return;
        el.textContent = "";
        if (!items || !items.length) {
            const p = document.createElement("div");
            p.className = "lstats-empty";
            p.textContent = emptyMsg || "no data yet";
            el.appendChild(p);
            return;
        }
        const maxVal = Math.max(1, ...items.map(valueFn));
        items.forEach((item) => {
            const val = valueFn(item);
            const pct = Math.round((val / maxVal) * 100);
            const row = document.createElement("div");
            row.className = "lstats-bar-row";

            const top = document.createElement("div");
            top.className = "lstats-bar-top";

            const nameSpan = document.createElement("span");
            nameSpan.className = "lstats-bar-name";
            nameSpan.textContent = nameFn(item);

            const numSpan = document.createElement("span");
            numSpan.className = "lstats-bar-val";
            numSpan.textContent = subFn(item);

            top.appendChild(nameSpan);
            top.appendChild(numSpan);

            const track = document.createElement("div");
            track.className = "lstats-bar-track";
            const fill = document.createElement("div");
            fill.className = "lstats-bar-fill";
            fill.style.width = `${pct}%`;
            track.appendChild(fill);

            row.appendChild(top);
            row.appendChild(track);
            el.appendChild(row);
        });
    }

    function renderDaily(daily) {
        const el = document.getElementById("ls-daily");
        if (!el) return;
        el.textContent = "";
        if (!daily || !daily.length) {
            const p = document.createElement("div");
            p.className = "lstats-empty";
            p.textContent = "no activity recorded in this window yet";
            el.appendChild(p);
            return;
        }
        const maxViews = Math.max(1, ...daily.map((d) => Math.max(d.views, d.clicks)));
        daily.forEach((d) => {
            const col = document.createElement("div");
            col.className = "lstats-day-col";
            col.title = `${d.day}: ${d.views} views (${d.uniqueVisitors} unique), ${d.clicks} clicks`;

            const bars = document.createElement("div");
            bars.className = "lstats-day-pair";

            const vBar = document.createElement("span");
            vBar.className = "lstats-day-bar lstats-day-bar--views";
            vBar.style.height = `${Math.max(4, Math.round((d.views / maxViews) * 100))}%`;

            const cBar = document.createElement("span");
            cBar.className = "lstats-day-bar lstats-day-bar--clicks";
            cBar.style.height = `${d.clicks > 0 ? Math.max(4, Math.round((d.clicks / maxViews) * 100)) : 0}%`;

            bars.appendChild(vBar);
            bars.appendChild(cBar);

            const lbl = document.createElement("span");
            lbl.className = "lstats-day-lbl";
            lbl.textContent = d.day.slice(5);

            col.appendChild(bars);
            col.appendChild(lbl);
            el.appendChild(col);
        });
    }

    function renderDevices(dev) {
        const summary = document.getElementById("ls-devices-summary");
        const el = document.getElementById("ls-devices");
        if (!el) return;
        const m = dev.mobile || 0;
        const t = dev.tablet || 0;
        const d = dev.desktop || 0;
        const total = m + t + d;
        if (summary) summary.textContent = `${total} views`;
        renderBarList(
            el,
            [
                { label: "mobile", count: m },
                { label: "desktop", count: d },
                { label: "tablet", count: t }
            ],
            (x) => x.count,
            (x) => x.label,
            (x) => `${x.count} (${total > 0 ? Math.round((x.count / total) * 100) : 0}%)`,
            "no views yet"
        );
    }

    function renderRecent(recent) {
        const el = document.getElementById("ls-recent");
        if (!el) return;
        el.textContent = "";
        if (!recent || !recent.length) {
            const p = document.createElement("div");
            p.className = "lstats-empty";
            p.textContent = "no events yet";
            el.appendChild(p);
            return;
        }
        recent.forEach((ev) => {
            const row = document.createElement("div");
            row.className = "lstats-rec-row";

            const kind = document.createElement("span");
            kind.className = `lstats-rec-kind is-${ev.kind}`;
            kind.textContent = ev.kind;

            const what = document.createElement("span");
            what.className = "lstats-rec-what";
            what.textContent = ev.kind === "click" && ev.page
                ? `${ev.label || ev.target} (on ${ev.page})`
                : (ev.label || ev.target);

            const meta = document.createElement("span");
            meta.className = "lstats-rec-meta";
            const dt = new Date(ev.tsMs);
            const tStr = Number.isFinite(dt.getTime()) ? dt.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
            meta.textContent = `${ev.source} · ${ev.country} · ${ev.device} · ${tStr}`;

            row.appendChild(kind);
            row.appendChild(what);
            row.appendChild(meta);
            el.appendChild(row);
        });
    }

    async function loadAnalytics(token) {
        if (!token) return;
        setAuthError("loading...");
        if (refreshBtn) refreshBtn.disabled = true;

        try {
            const res = await fetch(`${API_URL}?days=${activeDays}&scope=${activeScope}`, {
                method: "GET",
                mode: "cors",
                headers: { "Authorization": `Bearer ${token}` },
                signal: AbortSignal.timeout ? AbortSignal.timeout(12000) : undefined
            });
            const data = await res.json().catch(() => null);
            if (!res.ok) {
                if (res.status === 401) {
                    saveToken("");
                    if (dash) dash.hidden = true;
                    if (controls) controls.hidden = true;
                    if (authCard) authCard.hidden = false;
                }
                throw new Error((data && data.error) || `HTTP ${res.status}`);
            }

            saveToken(token);
            setAuthError("");
            if (authCard) authCard.hidden = true;
            if (dash) dash.hidden = false;
            if (controls) controls.hidden = false;

            const s = data.summary || {};
            const scopeLabel = activeScope === "links" ? "/links/ bio" : "all site";
            document.getElementById("ls-views").textContent = (s.views || 0).toLocaleString();
            document.getElementById("ls-unique").textContent = (s.uniqueVisitors || 0).toLocaleString();
            document.getElementById("ls-clicks").textContent = (s.clicks || 0).toLocaleString();
            document.getElementById("ls-ctr").textContent = `${s.ctrPct || 0}%`;
            document.getElementById("ls-window-label").textContent = `${scopeLabel} · last ${s.periodDays || activeDays} days`;

            if (pagesCard) {
                pagesCard.hidden = activeScope === "links";
            }

            renderDaily(data.daily);
            renderBarList(
                document.getElementById("ls-pages"),
                data.topPages,
                (x) => x.views,
                (x) => x.page || "/",
                (x) => `${x.views}v (${x.uniqueVisitors}u) / ${x.clicks}c`,
                "no page views yet"
            );
            renderBarList(
                document.getElementById("ls-targets"),
                data.byTarget,
                (x) => x.clicks,
                (x) => x.label || x.target,
                (x) => `${x.clicks} ${x.clicks === 1 ? "click" : "clicks"}`,
                "no link clicks yet"
            );
            renderBarList(
                document.getElementById("ls-sources"),
                data.bySource,
                (x) => x.views + x.clicks,
                (x) => x.source,
                (x) => `${x.views}v / ${x.clicks}c`,
                "no sources yet"
            );
            renderBarList(
                document.getElementById("ls-countries"),
                data.byCountry,
                (x) => x.views + x.clicks,
                (x) => x.country,
                (x) => `${x.views}v / ${x.clicks}c`,
                "no country data yet"
            );
            renderDevices(data.byDevice || {});
            renderRecent(data.recent);
        } catch (err) {
            setAuthError((err && err.message) || "failed to load analytics");
        } finally {
            if (refreshBtn) refreshBtn.disabled = false;
        }
    }

    if (authForm) {
        authForm.addEventListener("submit", (e) => {
            e.preventDefault();
            const tok = tokenInput ? tokenInput.value.trim() : "";
            if (!tok) return;
            loadAnalytics(tok);
        });
    }

    scopeBtns.forEach((btn) => {
        btn.addEventListener("click", () => {
            activeScope = btn.dataset.scope === "links" ? "links" : "all";
            scopeBtns.forEach((b) => b.classList.toggle("active", b === btn));
            loadAnalytics(getSavedToken());
        });
    });

    dayBtns.forEach((btn) => {
        btn.addEventListener("click", () => {
            const d = Number(btn.dataset.days);
            if (!Number.isFinite(d)) return;
            activeDays = d;
            dayBtns.forEach((b) => b.classList.toggle("active", b === btn));
            loadAnalytics(getSavedToken());
        });
    });

    if (refreshBtn) {
        refreshBtn.addEventListener("click", () => loadAnalytics(getSavedToken()));
    }

    if (logoutBtn) {
        logoutBtn.addEventListener("click", () => {
            saveToken("");
            if (tokenInput) tokenInput.value = "";
            if (dash) dash.hidden = true;
            if (controls) controls.hidden = true;
            if (authCard) authCard.hidden = false;
            setAuthError("locked.");
        });
    }

    document.querySelectorAll("[data-copy-src]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const src = btn.getAttribute("data-copy-src");
            const url = `https://bsod2528.site/links/?src=${src}`;
            const orig = btn.textContent;
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(url).then(() => {
                    btn.textContent = "copied!";
                    setTimeout(() => { btn.textContent = orig; }, 1200);
                }).catch(() => {});
            }
        });
    });

    const saved = getSavedToken();
    if (saved) {
        loadAnalytics(saved);
    }
})();
