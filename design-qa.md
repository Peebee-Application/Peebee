# Buy refresh and shared filter-bar design QA

Source visual truth: `docs/reference/buy-refresh/approved-buy.png`, `approved-deals.png` and `approved-nearby.png`.

Approved direction: slider first on Buy, shared muted filter track with inset selected white tab, preserved larger one-fill search/list field and larger Stream bar, simple Home-style cards. See all pages keep title-only headers and Back in bottom navigation. Thumbnails stay below their slider. The user extended the filter standard to customer and operational apps.

Implementation: Buy home, Deals and Nearby collections, plus `packages/shared/filter-bar.css` and explicitly marked filter/content-tab rows across the apps. Carousel indicators, bottom navigation and standalone actions keep their dedicated design.

## Initial findings and comparison history

- The first local render exposed a catalogue-image priority issue: a missing promotional poster could win over the product image. Product-owned catalogue imagery now wins.
- Carousel focus now pauses rotation so keyboard users can inspect and activate a slide without it moving away.
- Final normalized source/implementation comparisons and cross-module interaction checks are pending. This report will be completed before merge.

## Validation so far

- 31 existing Buy, cart, shopping-feature, motion and navigation tests passed.
- Customer TypeScript and changed Buy component ESLint passed.
- Taxibee TypeScript and production asset build passed.
- Typechecks for the remaining apps and full build CI are running.

final result: blocked
