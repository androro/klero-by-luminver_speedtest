# KLERO by LuminVer — Rebranding & validation report

Release: 1.3.3. Developer: Lumin Vertikal Studio.
Category: Internet Speed Test. Tagline: Test your connection.

## 1. Audit and scope

Baseline: complete v1.3.2 ZIP extracted into an isolated working directory. Three static HTML pages, Vanilla JS modules, three Vercel Functions, local development server and static payloads. The old brand was present in page titles, metadata, header, footer, SVG assets, copied results, one cross-tab error, documentation, package metadata and test expectations. No PWA manifest, loading splash, light-mode implementation or separate branded modal existed. Existing dialogs and state handling are unchanged. The thin outer gauge circle remains removed.

Brand direction: independent `klero.` wordmark in the existing neutral graphite palette, eucalyptus dot and geometric K mark, secondary `by LuminVer` attribution. The existing layout, dark theme, navigation, gauges, graphs and metric cards remain intact. No decorative features or new runtime dependencies. The share image is a static graphic without sample test results.

## 2. Files changed

22 existing files modified:

- `public/index.html`, `public/results.html`, `public/about.html` — titles, descriptions, application/author metadata, Open Graph, Twitter Card, canonical URLs, brand lockup, footer and applicable product copy.
- `public/assets/logo.svg`, `public/assets/favicon.svg` — new original K and dot symbol.
- `public/css/main.css`, `public/css/responsive.css` — header/footer branding typography and sizing only.
- `public/js/app.js` — cross-tab error wording only.
- `public/js/results.js` — copied result title and quality attribution only.
- `public/js/quality.js` — attribution comment only, scoring unchanged.
- `scripts/dev.mjs` — local console product name only.
- `package.json` — name `klero`, version 1.3.3, description and developer author; scripts and Node requirement unchanged.
- `tests/api.test.mjs`, `tests/browser.mjs`, `tests/compression.test.mjs`, `tests/math-and-history.test.mjs` — branding expectations or test origin name only.
- `README.md`, `docs/TEST-REPORT.md`, `docs/TEST-REPORT-v1.1.0.md`, `docs/TEST-REPORT-v1.2.0.md`, `docs/TEST-REPORT-v1.2.1.md`, `docs/TEST-REPORT-v1.2.2.md` — documentation, branding and report. Historical measurements remain unchanged; archive terminology is normalized to KLERO and identified as historical. The previous gauge-cleanup release is retained in functionality.

2 new files:

- `public/assets/social-card.png` — 1200 x 630 Open Graph/Twitter Card image.
- `tests/branding.test.mjs` — five additional tests for pages, metadata, asset routes and compatibility.

No files removed. The ZIP wrapper is now `klero/`; its internal architecture is unchanged. Copy contents into the existing project root when updating an existing deployment.

## 3. Verification

- `npm run build`: PASS.
- `npm test`: 169 passed, 0 failed, 0 skipped/cancelled. Includes 164 existing tests and 5 new branding tests.
- Local HTTP 200: `/`, `/results.html`, `/about.html`, linked JS/CSS/SVG assets and social image; checked MIME types and PNG dimensions.
- HTML IDs: unchanged, unique (75 index, 21 results, 16 about); local asset and navigation paths exist; SVG icon references resolve.
- Compared files directly to the baseline ZIP: 28 protected files byte-identical (API, provider/server library, Vercel configuration, payloads, core engine modules, chart and gauge, build/generation scripts and other protected files). The three changed runtime JS modules match baseline exactly after replacing only their brand strings/comment.
- Existing history key and Web Locks identifier unchanged; legacy result fixture loads with original values and copies using KLERO branding. No data migration or API change.
- Case-insensitive audit of user-facing files: old product display name removed. Deliberate exceptions are technical namespace keys, the existing deployment URL, developer attribution and negative assertions in tests.
- Social card visually inspected as an actual PNG. Browser attempted with Chromium/Playwright, blocked at localhost by `net::ERR_BLOCKED_BY_ADMINISTRATOR`. Desktop/mobile layout rendering, actual browser speedtest and social crawler behavior remain unverified. Node tests used v22.16.0; deployment target remains Node 24.x.
- No production deployment performed; actual Vercel runtime remains to be checked.

## 4. Deployment and compatibility

Keep existing Vercel project settings: Framework Other, build `npm run build`, output `public`, Node 24.x, region `sin1`, same API functions and environment variables. No new environment variables. Copy files into the existing configured root, rather than changing the Root Directory merely because the ZIP wrapper is now `klero/`.

Metadata URLs deliberately refer to the existing deployment at `https://lumin-speedtest.vercel.app/` because no new domain was specified. If a new domain is assigned, update canonical, og:url, og:image and twitter:image across the three HTML files and redeploy. Browser history is origin-specific; keeping the original origin preserves existing local results. A new domain will have a separate LocalStorage.

Verify About shows `KLERO / 1.3.3` after deployment. Verify the tab title, favicon (a hard refresh may be needed), metadata, all three routes, and complete one speedtest on desktop/mobile. Existing dark theme is retained; light mode and PWA were not part of the baseline.
