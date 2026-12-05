# Buy refresh and shared filter-bar design QA

Source visual truth: `docs/reference/buy-refresh/approved-buy.png`, `approved-deals.png` and `approved-nearby.png`.

Implementation: Buy home, Deals and Nearby collections, plus `packages/shared/filter-bar.css` and explicitly marked category/status/period/content-tab rows in Customer, Admin, Merchant, Rider, Partner, Restaurant, Work, Learn, Gas, Pharmacy, Sales and Taxibee. Carousel indicators and bottom navigation retain their dedicated design.

## Evidence and normalization

- Sources: Buy and Deals 852 × 1846 pixels; Nearby 853 × 1844 pixels. Each was fitted proportionally into a 391 × 844 comparison cell, with no content cropped.
- Final local mobile captures: `buy-final.jpg`, `deals-final.jpg`, `nearby-final.jpg`, each 391 × 844 pixels. CSS viewport 391 × 844; the local browser reported devicePixelRatio 0.75, so its viewport override was compensated and DOM dimensions verified.
- Hosted Buy evidence: `buy-hosted.jpg`, 390 × 844 pixels and CSS pixels, devicePixelRatio 1. This capture predates the last compact-spacing refinements.
- Full source/implementation comparisons: `comparison-buy.jpg`, `comparison-deals.jpg`, `comparison-nearby.jpg`. The Buy comparison caught a moving carousel between slides, so it is not a settled-slide fidelity pass. The earlier hosted Buy capture shows the settled layout; final settled-slide recapture is unavailable.
- Focused filter/search/Stream comparison: `comparison-controls.jpg`.
- Narrow screens: `buy-small.jpg` (320 × 666) and `nearby-small-hosted.jpg` (320 × 667). DOM checks found no document horizontal overflow. The final shopping filter scrolled into view and remained selected at 320 CSS pixels.
- Operational components: `operational-light-final.jpg` and `operational-dark-final.jpg`, 391 × 844 pixels. These render the actual Admin TabBar, Rider TabBar and Merchant Seg components in an isolated local harness using shared production styles. They do not represent authenticated operational pages.
- Practice mode intentionally uses the existing navy shell and fixture images; production retains the existing black shell and actual catalogue assets. Product names, images, shop order, counts and prices remain data-driven, so these differ from the illustrative samples.

## Comparison history and fixes

1. Initial mobile render: catalogue-image priority could select a missing/stale promotional poster ahead of the product. The hero now prefers the product-owned catalogue image. Rechecked in hosted Buy.
2. P1: the collection crossfade grid let the slider's intrinsic width expand its child and product cards beyond the mobile viewport. Applied minmax(0, 1fr) and min-width: 0. Rechecked both collections: content/container widths match, no horizontal document overflow.
3. P2: a Rider tab label truncated at phone width. Shared controls now retain their content width and scroll within the track. Operational re-capture confirms complete labels.
4. P2: dark selected tabs had weak separation from the track. Selected surface uses the existing elevated surface-muted token in dark mode. Operational light/dark re-captures confirm the distinction.
5. Reduced Buy hero/section spacing and product image height to restore the approved density while retaining the requested 64px search and Stream bars. Latest code passed full CI. A fresh settled Buy capture remains outstanding because browser access became unavailable after the chat resumed.

## Required fidelity surfaces

- Typography: existing app fonts and canonical title-only page headers retained. Clear hero/card hierarchy; secondary superscript currency. Longer real titles wrap. Final collection card typography was re-captured after reload.
- Layout: slider first on Buy, shared category track below, larger search/list field, then Stream and existing sections. See all keeps title, search, filters, slider and cards. No title-row Back arrow; bottom Back remains. Filter tracks scroll without widening the page.
- Colors/tokens: existing cream, ink, gold and surface tokens only. Selected light tabs are white; inactive labels muted. Existing dark surfaces supply dark selection contrast. One-fill input wrappers retain field-box.
- Images: real catalogue/shop imagery is preserved rather than replaced by generated mock assets. Photography, aspect and rounding are owned by the new Home-style hero/card treatment; practice fixtures remain their existing illustrations. No new product images or business promises were hard-coded.
- Copy/content: actual products, shop names, statuses, distances, minimums and actions remain wired to existing data. List entry, camera/microphone controls, pricing, cart and checkout behavior remain connected. No new business settings or database migrations.

## Functional and build verification

- 31 existing Buy, cart, shopping-feature, motion and navigation tests passed.
- TypeScript passed for all 13 frontend apps. Customer changed-component ESLint passed.
- CI run 47460643769 on runtime commit fcfa22e4 passed verify, every frontend production build, customer practice-isolation checks and Taxibee checks.
- Taxibee local typecheck and production asset build passed.
- Buy Audio filter produced Bluetooth speaker; list entry exposed Send to shopper; adding a product opened View cart and the cart's Back returned correctly.
- Deals search for charger reduced the grid to one item; Audio filtering worked; clearing restored results.
- Nearby Open filter and Botanical search worked; collection content stayed within the mobile container.
- Actual Admin/Rider/Merchant components changed selection correctly in light/dark mode. Console error checks were empty in the verified Buy, Deals, Nearby and isolated operational sessions.
- The separate dependency security workflow reports existing customer-mobile/Capacitor transitive tar advisories. This change modifies no dependencies.

## Release and remaining limitation

On December 5, 2026, after the browser-verification blocker was disclosed, the user explicitly instructed publication to live. Publication proceeds under that instruction using the completed functional browser checks and passing CI. The visual gate is recorded honestly as blocked: a new settled-slide capture and fresh live browser recheck could not be completed because in-app browser access is unavailable, and Windows browser control stopped when it could not verify the URL. No browser automation bypass is used.

Follow-up: perform a settled-slide/live visual recheck when browser access returns. No failed build, failed functional interaction, migration or new business rule is being deferred.

final result: blocked
