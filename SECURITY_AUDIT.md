# Security Audit — `bsod2528.github.io`

**Date:** 2026-12-31
**Scope:** Jekyll site (Liquid templates, HTML, JavaScript, SCSS), build scripts, Cloudflare Worker (`scripts/stopcode-worker`), GitHub Actions workflow, and repository configuration.
**Method:** Static review of the working tree; fixes for H1–H3 applied and verified on 2026-12-31. Remediation for M1–M8 and L1–L7 applied and verified on 2026-12-31.
**Status:** All findings (H1–H3, M1–M8, L1–L7) fixed. New Worker secrets `MEDIA_SIGNING_SECRET` and `CONTACT_HASH_SECRET` must be provisioned before deploying the updated Worker (see M4/M5).

> **Caveat:** Items marked *conditional* depend on who can get content merged into the repository or on third-party service availability.

---

## 1. Executive Summary

| ID | Severity | Finding | Est. Effort | Status |
|----|----------|---------|-------------|--------|
| H1 | High (conditional) | Stored XSS in stats dashboard via unescaped contributor/commit metadata | 30–60 min | **Fixed** |
| H2 | High | Third-party `banner.js` without integrity/CSP, alongside admin token in `localStorage` | 2–3 hrs (incl. CSP) | **Fixed** |
| H3 | High | Unpinned `hls.js` loaded from jsDelivr can steal media session tokens | 20–45 min | **Fixed** |
| M1 | Medium | Request body buffered in full before size limit is enforced | 45–90 min | **Fixed** |
| M2 | Medium | Post view/like metrics trivially forgeable; unbounded in-memory reader state | 2–4 hrs | **Fixed** |
| M3 | Medium | Media token accepted in query string, propagated to segments, and logged | 1–4 hrs | **Fixed** |
| M4 | Medium | Media signing secret silently falls back to Turnstile secret | 15–30 min | **Fixed** |
| M5 | Medium | Contact PII stored indefinitely; weak fixed-salt IP hash | 1–2 hrs | **Fixed** |
| M6 | Medium | Missing security headers/CSP and remote Google Fonts import | 1–2 hrs (shares work with H2) | **Fixed** |
| M7 | Medium | CI supply-chain risk: mutable action tags, unpinned Pillow | 30–45 min | **Fixed** |
| M8 | Medium (conditional) | Build-script path traversal via frontmatter media paths | 15–30 min | **Fixed** |
| L1 | Low | `/links/track` analytics pollution and unbounded table growth | 1–2 hrs | **Fixed** |
| L2 | Low | Email relay error detail returned to client | 10 min | **Fixed** |
| L3 | Low | `withTimeout` does not cancel underlying work | 30–60 min | **Fixed** |
| L4 | Low | Weak static IP hash salt for contact rate limiting | Covered by M5 | **Fixed** |
| L5 | Low | Media URI rewriting appends token to arbitrary schemes/hosts | 30–45 min | **Fixed** |
| L6 | Low | Local build script auto-installs packages with `--break-system-packages` | 15–30 min | **Fixed** |
| L7 | Info | Stray untracked `NUL` file; local `.wrangler` cache properly ignored | 1 min | **Fixed** |

**No real secrets were found in tracked files.** Grep hits for `secret`/`token` were variable names, UI labels, documentation, or placeholders.

---

## 2. Recommended Fix Order

1. **Sanitize stats page data** (H1) — **Fixed**
2. **Remove/pin third-party banner, add CSP, move admin token out of `localStorage`, self-host fonts** (H2 + M6) — **Fixed**
3. **Pin or self-host `hls.js`** (H3) — **Fixed**
4. **Enforce streaming request-body limits** (M1) — **Fixed**
5. **Rate-limit and deduplicate post view/like endpoints** (M2) — **Fixed**
6. **Reduce media token exposure** (M3 + M4) — **Fixed**
7. **Contact data retention and IP hashing** (M5) — **Fixed**
8. **CI hardening** (M7) — **Fixed**
9. **Path containment in build script** (M8) — **Fixed**
10. **Low-priority cleanup** (L1–L7) — **Fixed**

**Estimated total effort:** ~14–20 hours including testing and deployment overhead (roughly 2–3 focused days, or a couple of weeks of evenings). A minimum useful pass (H1–H3 + M1) is ~4–6 hours.

---

## 3. Findings

### H1. Stored XSS in stats dashboard via untrusted commit/contributor metadata

**Severity:** High (conditional on repository contribution trust boundary)
**Status:** Fixed (2026-12-31)
**Locations:**
- `_includes/stats_dashboard.html:559` — `<script type="application/json" id="stats-commits-json">{{ contrib.commits_by_date | jsonify }}</script>`
- `_includes/stats_dashboard.html:560` — inline JSON for activity weeks
- `_includes/stats_dashboard.html:587`, `:589` — `{{ person.name }}` rendered unescaped
- `_includes/stats_dashboard.html:610` — `{{ contributors | jsonify }}`
- Data source: `scripts/repo_git_stats.rb:110-111`, `:227-233`, `:247-260`
- Feeding path: `scripts/fetch_github_contributions.rb:203-225`, `:229`

**Issue:**
Contributor names come from git author metadata (`%an`, `%ae`) and are rendered directly into HTML without escaping. The dashboard also embeds JSON using Liquid's `jsonify` filter, which relies on Ruby `JSON.generate`. Ruby's generator does **not** escape `</script>`, so a value containing `</script><script>…` terminates the script block and injects markup/script into the page. Commit subjects are included in `commits_by_date` JSON and contributor names in `contributors` JSON.

**Impact:**
An external contributor whose pull request is merged, or anyone who can otherwise influence commit author names/messages, could persist JavaScript on `/stats/` and venture stats pages. Since `ANALYTICS_TOKEN` is stored origin-wide in `localStorage` (see H2), that script could read the admin token and call protected analytics/reset endpoints.

**Remediation:**
- HTML-escape all untrusted values (`{{ person.name | escape }}`, same for dates/messages if rendered in HTML).
- Replace inline `jsonify` output with a serializer that escapes `<`, `>`, `&`, `'`, `"` — for example `| jsonify | replace: '<', '\u003c' | replace: '>', '\u003e' | replace: '&', '\u0026'`, or move data to `data-*` attributes / a separately fetched JSON file.
- Apply the same `jsonify` hardening to `_includes/not_found.html:35-52` (page/post titles are repo-controlled but still should be safely serialized).
- Consider stripping/validating git author metadata before writing `_data/*.yml`.

**Effort:** 30–60 minutes.

**Remediation applied (2026-12-31):**
- Escaped contributor `name`, `github` handle, and first/last dates in `_includes/stats_dashboard.html`.
- Added safe JSON escaping (`<`, `>`, `&`) to all `jsonify` outputs in `_includes/stats_dashboard.html` and `_includes/not_found.html`.
- Excluded `SECURITY_AUDIT.md` from the published site via `_config.yml` so the audit report is not copied into `_site`.
- Verified with `bundle exec jekyll build`, JSON parsing of generated script blocks, and a `</script>` payload test.

---

### H2. Third-party script without integrity/CSP, alongside admin token in origin-wide `localStorage`

**Severity:** High
**Status:** Fixed (2026-12-31)
**Locations:**
- `_includes/layout_scripts.html:29` — `<script src="https://keepandroidopen.org/banner.js?animation=on&hidebutton=on" defer></script>`
- `assets/js/links_stats.js:3` — `const TOKEN_KEY = "bsod-links-analytics-token";`
- `assets/js/links_stats.js:22`, `:30` — reads/writes token in `localStorage`
- `_layouts/links_stats.html:127-129` — loads `theme.js`, `go_up.js`, `links_stats.js`

**Issue:**
Every default/post page loads a classic script from `keepandroidopen.org` with no SRI, pinned version, or CSP. Any compromise of that origin, DNS, path, or maintainers yields arbitrary same-origin JavaScript. The admin analytics page shares the same origin and stores `ANALYTICS_TOKEN` in `localStorage`.

**Impact:**
A supply-chain XSS can read the admin token, call `/links/analytics` and `/post/reset`, and exfiltrate analytics data. It also has access to the DOM and any other same-origin storage (e.g., media session tokens).

**Remediation:**
- Remove the banner, or self-host/pin it with a Subresource Integrity hash.
- Add a strict Content-Security-Policy allowing only required script origins/hashes.
- Stop persisting the admin bearer token in `localStorage`; keep it in memory for the session, or use a short-lived `HttpOnly`, `Secure`, `SameSite=Strict` cookie scoped to the API/admin path.
- Consider hosting admin UI on a separate origin/subdomain.

**Effort:** 2–3 hours (CSP allowlist tuning included, shared with M6).

**Remediation applied (2026-12-31):**
- Removed the external `keepandroidopen.org/banner.js` script from `_includes/layout_scripts.html`. The banner was later restored as a pinned, self-hosted snapshot at `assets/js/vendor/keepandroidopen-banner.js` (with its GPL-3.0 license) so the UI is preserved without third-party script execution.
- Changed `assets/js/links_stats.js` to keep the admin token in memory only and clear the legacy `bsod-links-analytics-token` key from `localStorage`.
- Added `_headers` with CSP and security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`) and included it in the Jekyll build via `_config.yml`.
- Removed inline executable scripts and inline event handlers so the strict CSP works: moved `head.html` logic into `assets/js/init_theme.js`, moved the `dump_log.html` inline script into `assets/js/dump.js`, and replaced `oncontextmenu` attributes in `_includes/latest_gallery.html` / `_includes/mv_card.html` with a delegated listener in `init_theme.js`.
- Verified `bundle exec jekyll build`, `_site/_headers`, zero inline executable scripts/handlers, and syntax checks for modified JS.
- Residual: M6 still tracks self-hosting the Google Fonts import; headers/CSP only take effect after deployment.

---

### H3. Unpinned third-party `hls.js` loader can steal media session tokens

**Severity:** High
**Status:** Fixed (2026-12-31)
**Locations:**
- `assets/js/media_auth.js:9` — `const HLS_SRC = "https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js";`
- `assets/js/media_auth.js:35-74` — dynamic script loader
- `assets/js/media_auth.js:2`, `:96-99` — media token stored in `sessionStorage["bsod-media-token"]`
- `assets/js/media_auth.js:189-194` — token appended to media URLs

**Issue:**
`hls.js` is loaded dynamically from jsDelivr using a floating major version (`@1`) with no exact version pin or integrity verification. Any future release under `@1`, package takeover, or CDN compromise executes code on media pages.

**Impact:**
Malicious script can read the session media token from `sessionStorage` / module state and exfiltrate it. The token is IP-bound and short-lived (2 hours), limiting replay, but still grants access to protected media.

**Remediation:**
- Pin an exact version (e.g., `hls.js@1.x.y`) and self-host the file, or verify a hard-coded SRI hash before executing the loaded script.
- Add CSP restrictions.
- Prefer `HttpOnly` cookies for media auth so JS cannot read tokens.

**Effort:** 20–45 minutes.

**Remediation applied (2026-12-31):**
- Self-hosted `hls.js` 1.7.5 at `assets/js/vendor/hls.min.js` with its Apache-2.0 license at `assets/js/vendor/hls.min.js.LICENSE.txt`.
- Updated `assets/js/media_auth.js` to load `/assets/js/vendor/hls.min.js?v=1.7.5` instead of jsDelivr.
- Removed `https://cdn.jsdelivr.net` from the CSP in `_headers`; scripts now come from `'self'` or `https://challenges.cloudflare.com` (Turnstile).
- Verified build, vendored file copied to `_site`, loaded `Hls` version `1.7.5`, zero `cdn.jsdelivr.net` references in the built site, and SHA-256 `99a4302fc2142d36c221ab34a88a0804efe1f4670b4420da8e2a712f4f77d85a`.
- Residual: media token is still stored in `sessionStorage` and passed in media URLs; moving it to `HttpOnly` cookies requires Worker auth changes, with related exposure tracked under M3.

---

### M1. Request body is fully buffered before size limit is enforced

**Severity:** Medium
**Status:** Fixed (2026-12-31)
**Locations:**
- `scripts/stopcode-worker/src/utils.mjs:156-171` — `readLimitedBody`
- Callers: `contact.mjs:59`, `media.mjs:37`, `hit_counter.mjs:234`, `:320-346`

**Issue:**
If `Content-Length` is absent or the request uses chunked transfer encoding, `await request.text()` reads the entire body into memory before checking `maxBytes`. Attackers can stream oversized bodies to public POST endpoints (`/contact`, `/media/unlock`, `/post/view`, `/post/heartbeat`, `/post/like`, `/links/track`) to consume Worker memory/CPU or trigger platform errors.

**Impact:**
Unauthenticated resource exhaustion on the Worker and Durable Object.

**Remediation:**
- Read `request.body` via `ReadableStream` with a running byte counter and cancel once the limit is exceeded.
- Reject/verify `Content-Length` when present.
- Add rate limiting in front of body-parsing endpoints.

**Effort:** 45–90 minutes (including chunked-request tests).

**Remediation applied (2026-12-31):**
- Rewrote `readLimitedBody` in `scripts/stopcode-worker/src/utils.mjs` to stream `request.body` via `ReadableStreamDefaultReader` with a running byte counter; once the limit is exceeded it cancels the reader and rejects. `Content-Length` is strictly parsed (digits only) and rejected if invalid or above the limit.
- Verified chunked/streamed oversized bodies are rejected without buffering the full payload, and normal bodies still decode correctly.

---

### M2. Post view/like metrics trivially forgeable; unbounded in-memory reader state

**Severity:** Medium
**Status:** Fixed (2026-12-31)
**Locations:**
- `scripts/stopcode-worker/src/hit_counter.mjs:27` — `this.activeReaders = new Map();`
- `hit_counter.mjs:97-127` — reader tracking
- `hit_counter.mjs:190-193` — pruning/export
- `hit_counter.mjs:320-340` — `/post/view`, `/post/heartbeat`
- `hit_counter.mjs:342-362` — `/post/like`

**Issue:**
- `/post/view` and `/post/heartbeat` only require an `Origin` header, which non-browser clients can set freely. `touchReader` inserts into `activeReaders` using attacker-chosen `slug` and `viewerId` with no cap, allowing memory growth. `body.countView === true` increments `read:<slug>` with no dedup or rate limit.
- `/post/like` has only a coarse per-IP limit (40 per 5 minutes) and accepts arbitrary `unlike`, allowing counter deflation to zero or inflation via rotating IPs. `viewerId` is client-supplied and not recorded per viewer.

**Impact:**
Manipulated engagement metrics, memory pressure/unbounded map growth in the Durable Object, and potential denial of service.

**Remediation:**
- Rate-limit `/post/view` and `/post/heartbeat` by IP/slug.
- Enforce `VIEWER_ID_RE` and cap entries per slug/reader TTL; consider LRU eviction.
- Persist per-viewer/day view dedup and per-viewer like state in SQLite; clamp counters at zero.
- Do not treat `Origin` as authentication.

**Effort:** 2–4 hours.

**Remediation applied (2026-12-31):**
- Capped in-memory reader state in `hit_counter.mjs`: max 250 active slugs, max 500 readers per slug, TTL pruning, and LRU/oldest-entry eviction.
- Added per-(IP hash, slug) rate limiting to `/post/view` and `/post/heartbeat`; `viewerId` must match `VIEWER_ID_RE`.
- Added SQLite `post_views` deduplication (one read increment per viewer per slug per day, 3-day retention) and `post_likes` per-viewer like state so repeated likes/unlikes cannot inflate or deflate counters.
- `/post/like` now uses per-viewer state (falling back to IP-derived state for legacy requests) and clamps decrements at zero via existing `MAX(0, value + ?)` update.
- `assets/js/post_read.js` now sends `viewerId` with like requests. Origin remains a CSRF check, not authentication.

---

### M3. Media token accepted in query string, propagated to segments, and logged

**Severity:** Medium
**Status:** Fixed (2026-12-31)
**Locations:**
- `scripts/stopcode-worker/src/media.mjs:221` — token read from `url.searchParams.get("token")`
- `media.mjs:300` — rewritten playlist
- `scripts/stopcode-worker/src/utils.mjs:262-281` — `appendTokenToMediaUri` / `rewriteM3u8Playlist`
- `scripts/stopcode-worker/wrangler.jsonc:12-17` — `observability.logs.invocation_logs: true`

**Issue:**
The Worker accepts `?token=` and rewrites M3U8 playlists so every segment and key URI also carries the token. With invocation logging enabled, full request URLs can be retained in Cloudflare logs; tokens also leak into browser history, caches, and intermediary logs.

**Impact:**
Valid media tokens may be exposed to log readers or third parties. IP binding and 2-hour expiry reduce but do not eliminate replay risk.

**Remediation:**
- Prefer `Authorization: Bearer` or `HttpOnly` cookie; customize the HLS loader to attach headers if needed.
- If query tokens are unavoidable: shorten TTL, disable/scrub invocation logging for media routes, keep tokenized responses `Cache-Control: private, no-store`, and ensure edge cache keys never include the token.
- Rotate tokens regularly.

**Effort:** 4–8 hours (full header/cookie migration).

**Remediation applied (2026-12-31):**
- Removed query-string token acceptance from `handleMediaServe`; media requests now authenticate via `Authorization: Bearer` or an `HttpOnly; Secure; SameSite=None; Path=/media` cookie (`bsod_media_token`) set by `/media/unlock`. The raw token is no longer returned in the unlock JSON response.
- Updated `assets/js/media_auth.js` to use `credentials: "include"` for unlock/probe requests and `xhrSetup` with `withCredentials = true` for `hls.js`; protected media URLs no longer carry `?token=`. `sessionStorage` keeps only a non-sensitive `"cookie-session"` sentinel, and legacy raw tokens are purged.
- `media.mjs` no longer rewrites M3U8 playlists with tokens (playlist contents are returned as stored; segment/key requests use the cookie/header).
- Set `observability.logs.invocation_logs: false` in `scripts/stopcode-worker/wrangler.jsonc`.
- Tokenized playlist/key responses remain `Cache-Control: private, no-store` (segments are `private, max-age=3600`), and edge cache keys are based only on the object key, never the token. CORS now allows credentials only for exact allowlisted origins.
- Updated `dock_player.js`/`cover_focus.js` fetches to include credentials; verified build has zero `?token=` URLs in client JS.

---

### M4. Signing-key reuse: `MEDIA_SIGNING_SECRET` falls back to `TURNSTILE_SECRET_KEY`

**Severity:** Medium
**Status:** Fixed (2026-12-31)
**Locations:** `scripts/stopcode-worker/src/media.mjs:25-27`, `:210-211`
**Issue:** When `MEDIA_SIGNING_SECRET` is unset, the Turnstile secret is reused for media token HMAC and IP-bound token hashing.
**Impact:** Rotating Turnstile invalidates media tokens; exposure of one secret affects both trust domains; violates key separation.
**Remediation:**
- Require dedicated `MEDIA_SIGNING_SECRET`; fail closed if unset.
- Support key rotation (key IDs / dual-secret verification).
- Document secret provisioning in deployment docs.

**Effort:** 15–30 minutes (plus setting/rotating secrets).

**Remediation applied (2026-12-31):**
- `handleMediaUnlock` and `handleMediaServe` now require `env.MEDIA_SIGNING_SECRET` and return HTTP 503 when it is unset; the Turnstile secret is only used for Turnstile siteverify.
- Media IP binding and unlock rate-limit keys now use HMAC-SHA256 with the signing secret.
- Optional rotation: `handleMediaServe` verifies tokens against `MEDIA_SIGNING_SECRET` and, if configured, `MEDIA_SIGNING_SECRET_PREVIOUS`; unlock always signs with the current secret. Remove the previous secret after the 2-hour max token TTL.
- Deployment note: set `MEDIA_SIGNING_SECRET` via `wrangler secret put` before deploying this Worker.

---

### M5. Contact PII stored indefinitely and weak fixed-salt IP hash

**Severity:** Medium
**Status:** Fixed (2026-12-31)
**Locations:**
- `scripts/stopcode-worker/src/contact.mjs:108-124` — IP hash and `recordContact`
- `scripts/stopcode-worker/src/hit_counter.mjs:39-47` — `contact_messages` schema
- `hit_counter.mjs:197-216`, `:218-226` — insert / mark delivered (no deletion)

**Issue:**
Every submission is stored with name, email, subject, and message before delivery and never deleted. `markContactDelivered` only sets a flag. IP hashes use `sha256("<ip>:contact")` with a public constant suffix, making IPv4 addresses brute-forceable.
**Impact:** Unbounded PII retention/privacy compliance risk; weak pseudonymization.
**Remediation:**
- Delete or redact PII after successful delivery or a short retention window (scheduled cleanup).
- Store only a delivery status/audit stub if needed.
- Hash IPs with HMAC using a secret pepper.
- Add a privacy/retention notice.

**Effort:** 1–2 hours.

**Remediation applied (2026-12-31):**
- `contact.mjs` now requires a dedicated `CONTACT_HASH_SECRET` (HTTP 503 if unset) and hashes client IPs with HMAC-SHA256. Missing/unknown client IPs are rejected with HTTP 400 instead of sharing a bucket.
- Successful delivery now redacts `name`, `email`, `subject`, and `message` in `contact_messages` via `markContactDelivered`, leaving only an audit stub (`id`, `created_at`, `delivered`).
- Added Durable Object alarm/maintenance cleanup (`runMaintenance`, `alarm`, `maybeRunMaintenance`) that deletes undelivered/old contact rows older than 24 hours, stale rate-limit rows, expired post-view dedup rows, and link events older than 90 days.
- Added a short retention notice under the contact form (`_includes/contact_form.html` / `_sass/meta/contact.scss`).
- Deployment note: set `CONTACT_HASH_SECRET` via `wrangler secret put` before deploying this Worker.

---

### M6. Missing security headers/CSP and remote Google Fonts import

**Severity:** Medium
**Status:** Fixed (2026-12-31)
**Locations:**
- Repository root: no `_headers` or `_redirects`
- `_sass/core/tokens.scss:78` — `@import url("https://fonts.googleapis.com/...")`

**Issue:**
No CSP, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS, or `frame-ancestors` policy is defined. Remote Google Fonts CSS is imported. Lack of CSP removes defense-in-depth for all script injection issues.
**Impact:** Amplifies H1–H3; clickjacking and referrer leakage possible.
**Remediation:**
- Add Cloudflare Pages `_headers` (or equivalent) with:
  - `Content-Security-Policy` (self + exact needed origins/hashes; `frame-ancestors 'none'`, `base-uri 'self'`, `object-src 'none'`)
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Strict-Transport-Security`
  - `Permissions-Policy`
- Self-host fonts, or allow `fonts.googleapis.com` / `fonts.gstatic.com` explicitly.

**Effort:** 1–2 hours (overlaps H2).

**Remediation applied (2026-12-31):**
- Added `_headers` with a CSP plus `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, and `Strict-Transport-Security`, and included it in the build via `_config.yml`.
- Self-hosted Noto Sans Mono (7 WOFF2 subsets + SIL OFL license) under `assets/fonts/noto-sans-mono/`, defined local `@font-face` rules in `_sass/core/fonts.scss`, included them from `_sass/main.scss`, and removed the Google Fonts `@import` from `_sass/core/tokens.scss`.
- Removed `https://fonts.googleapis.com` and `https://fonts.gstatic.com` from `_headers` CSP; verified the built CSS references only `/assets/fonts/noto-sans-mono/*` and the built site contains no Google Fonts URLs.

---

### M7. CI supply-chain risk: mutable action tags and unpinned pip install

**Severity:** Medium
**Status:** Fixed (2026-12-31)
**Locations:** `.github/workflows/jekyll.yml:13-14`, `:25`, `:28`, `:34`, `:39`, `:57`
**Issue:**
- `actions/checkout@v4`, `ruby/setup-ruby@v1`, `actions/setup-python@v5` are tag-pinned rather than SHA-pinned.
- `python3 -m pip install --quiet pillow` is unpinned.
- Deploy hook is invoked with `curl` from a secret env var (quoted, lower risk).

**Impact:** A compromised action, moved tag, or PyPI package could tamper with the generated site or CI environment. `GITHUB_TOKEN` has `contents: read` only, limiting blast radius.
**Remediation:**
- Pin all actions to full commit SHAs.
- Pin Pillow in a requirements file with hashes / exact version.
- Set `persist-credentials: false` on checkout.
- Restrict deploy hook to protected environments if possible.

**Effort:** 30–45 minutes.

**Remediation applied (2026-12-31):**
- Pinned `actions/checkout` to `11d5960a326750d5838078e36cf38b85af677262` (v4.4.0), `ruby/setup-ruby` to `e5517072e87f198d9533967ae13d97c11b604005` (v1.99.0), and `actions/setup-python` to `a26af69be951a213d495a4c3e4e4022e16d87065` (v5.6.0).
- Set `persist-credentials: false` on checkout.
- Added `scripts/requirements-media-cover.txt` pinning `Pillow==12.3.0` with SHA-256 hashes for all CPython 3.12 platform wheels (Linux x86_64/aarch64, musllinux, macOS x86_64/arm64, Windows x86/amd64/arm64) plus the sdist; CI installs with `pip install --require-hashes -r scripts/requirements-media-cover.txt`.

---

### M8. Build-script path traversal via frontmatter media paths

**Severity:** Medium (conditional on untrusted PRs/frontmatter)
**Status:** Fixed (2026-12-31)
**Location:** `scripts/generate_media_cover.py:83-90`
**Issue:**
`resolve_local_asset()` joins `ROOT / rel` with no normalization or containment check. Values containing `../` can point outside the repository and be opened by Pillow during cover generation.
**Impact:** On untrusted PR/build execution, reads files outside the repo and may embed them into generated assets.
**Remediation:**
- Resolve paths with `Path.resolve()` and reject anything not inside `ROOT` (`is_relative_to`).
- Reject `..` segments and restrict to allowed asset directories/extensions.

**Effort:** 15–30 minutes.

**Remediation applied (2026-12-31):**
- `resolve_local_asset()` now strips query/fragment, rejects URLs and backslashes, resolves the path, and requires containment under the repository `assets/` directory (`ASSETS_ROOT`) with an allowed raster/GIF extension.
- Verified valid blog/music asset paths still resolve while `../`, encoded traversal, outside-repo paths, backslashes, and non-image extensions return `None`.

---

### L1. `/links/track` analytics pollution and unbounded table growth

**Severity:** Low
**Status:** Fixed (2026-12-31)
**Location:** `scripts/stopcode-worker/src/hit_counter.mjs:364-413`
**Issue:** Authenticated only by spoofable `Origin` and per-IP rate limit (180/5m). Attackers can submit arbitrary `page`/`target`/`label`/`referrer` strings (bounded to 120 chars) and inflate `link_events`. SQL is parameterized; admin dashboard uses `textContent` (no XSS). No retention/cleanup exists.
**Remediation:** Add retention/aggregation (e.g., delete events older than 90 days), whitelist/normalize known pages/targets, consider edge-derived analytics instead of client-supplied values.
**Effort:** 1–2 hours.

**Remediation applied (2026-12-31):**
- `/links/track` and `/site/track` now validate `page` against a normalized safe path grammar (rejects traversal/invalid pages with HTTP 400), sanitize `target`/`label`/`referrer` control characters, and keep source/device/country normalization.
- Added 90-day retention cleanup in Durable Object maintenance/alarm and hourly `maybeRunMaintenance`; `/links/analytics` clamps `days` to the 90-day retention window (matching the dashboard's 7d/30d/90d options).
- Visitor/IP rate keys now use the HMAC pepper when `CONTACT_HASH_SECRET` is configured.

---

### L2. Email relay error detail returned to client

**Severity:** Low
**Status:** Fixed (2026-12-31)
**Location:** `scripts/stopcode-worker/src/contact.mjs:155-161`
**Issue:** `Email relay error: ${detail}` exposes internal provider/error text to the submitter.
**Remediation:** Return a generic message with the message ID; log details server-side only.
**Effort:** 10 minutes.

**Remediation applied (2026-12-31):**
- Native `EMAIL.send` failures and Resend failures/rejections now log details server-side via `console.error` and return a generic client message containing only the reference `#<messageId>`.

---

### L3. `withTimeout` does not cancel underlying work

**Severity:** Low
**Status:** Fixed (2026-12-31)
**Locations:** `scripts/stopcode-worker/src/utils.mjs:322-328`; used in `contact.mjs:143`, `:167`, `media.mjs:76`
**Issue:** `Promise.race` rejects on timeout but does not abort `fetch`/`EMAIL.send`, so upstream operations continue consuming quota/resources. `media.mjs:139` creates an `AbortController`; ensure timeouts are wired to abort too.
**Remediation:** Accept/pass an `AbortSignal` to `fetch` and abort on timeout; combine with caller signals.
**Effort:** 30–60 minutes.

**Remediation applied (2026-12-31):**
- `withTimeout` now accepts a task callback that receives an `AbortSignal`, creates an internal `AbortController`, aborts it on timeout, and forwards/combines the caller's `request.signal`. All timeout-wrapped `fetch` calls (Resend relay, Turnstile siteverify) pass the signal. The native `EMAIL.send` binding does not expose a cancellation signal, so its timeout still only races the send; it receives the same timeout/abort plumbing where supported.

---

### L4. Weak static IP hash salt for contact rate limiting

**Severity:** Low
**Status:** Fixed (2026-12-31)
**Location:** `scripts/stopcode-worker/src/contact.mjs:109`; `utils.mjs:111-154`
**Issue:** Covered in M5. Additionally, `normalizeClientIp` returns `"unknown"` when the header is missing, making all such clients share one rate-limit bucket.
**Remediation:** HMAC with a secret pepper; handle unknown IP explicitly (reject or separate bucket).
**Effort:** Included in M5.

**Remediation applied (2026-12-31):**
- Covered by M5: HMAC-SHA256 with `CONTACT_HASH_SECRET`, and `/contact` rejects unknown/missing client IPs with HTTP 400. Media unlock rate keys also use HMAC with `MEDIA_SIGNING_SECRET`.

---

### L5. Media URI rewriting appends token to arbitrary schemes/hosts

**Severity:** Low
**Status:** Fixed (2026-12-31)
**Location:** `scripts/stopcode-worker/src/utils.mjs:262-267`
**Issue:** `appendTokenToMediaUri` skips absolute `http(s)://` and `data:` URIs but appends `?token=` to any other format, including protocol-relative `//host/...` paths. Playlist contents are R2/repository-controlled, so risk is limited unless playlists become user-uploaded.
**Remediation:** Only append token to relative paths or same-origin prefixes; explicitly reject/skip absolute, protocol-relative, and non-media schemes.
**Effort:** 30–45 minutes.

**Remediation applied (2026-12-31):**
- `appendTokenToMediaUri` now appends only to relative/root-relative media paths; absolute schemes (`http:`, `https:`, `data:`, `blob:`, etc.), protocol-relative `//`, backslash-prefixed, fragment/query-only URIs are returned unchanged, and empty tokens are a no-op. `rewriteM3u8Playlist` skips rewriting when no token is supplied, and `media.mjs` no longer injects tokens into playlists at all.

---

### L6. Local build script auto-installs packages with `--break-system-packages`

**Severity:** Low
**Status:** Fixed (2026-12-31)
**Location:** `scripts/fetch_all.rb:24-37`
**Issue:** Fallback commands automatically run `pip install ... --break-system-packages`; weakens CI/dev environment integrity if hijacked.
**Remediation:** Require Pillow via a pinned requirements file; fail with a clear message instead of auto-installing with system overrides.
**Effort:** 15–30 minutes.

**Remediation applied (2026-12-31):**
- Removed all automatic `pip install` fallbacks (including `--break-system-packages`) from `scripts/fetch_all.rb`; it now fails with a clear message pointing to the pinned `scripts/requirements-media-cover.txt` install command if Python/Pillow is unavailable.

---

### L7. Repository hygiene artifacts

**Severity:** Informational
**Status:** Fixed (2026-12-31)
**Locations:** `scripts/stopcode-worker/NUL` (untracked, 0 bytes); `.wrangler` (ignored local cache)
**Issue:** No real secrets were found in tracked files during grep. `.wrangler` contains local Cloudflare account metadata and is correctly gitignored. `NUL` is a Windows artifact and untracked.
**Remediation:** Remove the stray `NUL` file; keep `.wrangler` and `.dev.vars` ignored; rotate local API tokens if the cache was ever shared.
**Effort:** 1 minute.

**Remediation applied (2026-12-31):**
- Removed `scripts/stopcode-worker/NUL` (via `\\?\` extended path). `.wrangler` and `.dev.vars` remain ignored; no secrets were found in tracked files.

---

## 4. Positive Controls Observed

- Worker uses parameterized SQL for contact and analytics inserts/queries.
- Admin endpoints verify bearer tokens with constant-time SHA-256 digest comparison (`verifySecretToken`).
- Media object keys are validated against traversal (`media.mjs:236-244`); media unlock verifies the Turnstile hostname via server-side siteverify.
- Analytics dashboard renders event data with `textContent`/DOM APIs rather than HTML injection.
- `contact.mjs` HTML-escapes origin/fields in the outgoing email body.
- `.gitignore` excludes `.wrangler`, `.dev.vars`, and generated media cover assets.
- CI workflow has minimal `contents: read` permissions and now pins actions by full commit SHA with `persist-credentials: false`.
- Worker analytics/contact queries remain parameterized; contact table cleanup and PII redaction are implemented in the Durable Object.
- Self-hosted font files include their SIL OFL license at `assets/fonts/noto-sans-mono/OFL.txt`.

---

## 5. Notes and Assumptions

- The audit targeted the **current working tree**, which includes a large uncommitted diff and new media-vault/gallery/worker files.
- Severity ratings assume the site is publicly reachable and the Worker is deployed at `api.bsod2528.site`.
- H1 and M8 are marked conditional because they require an attacker to influence repository content or have a PR executed in CI. If all commits/frontmatter come only from trusted maintainers, their practical risk is lower, but the missing escaping/containment have been fixed.
- The initial audit was read-only; remediation fixes were applied on 2026-12-31 and left uncommitted with the existing working-tree changes.
- **Deployment requirements for the updated Worker:** provision dedicated secrets `MEDIA_SIGNING_SECRET` and `CONTACT_HASH_SECRET` (for example via `wrangler secret put`) before deploying. Optionally set `MEDIA_SIGNING_SECRET_PREVIOUS` only during key rotation; remove it after the 2-hour token TTL. Media unlock now relies on an `HttpOnly; Secure; SameSite=None` cookie and the browser sending credentials; verify media playback in production after deploy, especially on any cross-site preview origin where third-party cookie blocking may apply.
- Verification performed on 2026-12-31: `node --check` on modified Worker/JS files; utils behavior tests for streaming body limits, URI token scoping, timeout abort, HMAC, and cookie parsing; Python compile + path-containment tests for `generate_media_cover.py`; Ruby syntax check; `bundle exec jekyll build`; built-site checks for self-hosted fonts, CSP without Google origins, zero `?token=` client URLs, and zero inline executable scripts.
