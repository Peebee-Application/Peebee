# Shopping cart design QA

Source visual truth: `docs/reference/cart-reveal/approved.png` (the final user-approved mockup).

Implementation: `apps/customer/components/CartDrawer.tsx`, rendered at `/shopping?practice=ui` in the in-app browser. The Buy page's View cart action and its bag icon open the same cart.

## Evidence and normalization

- Source: 852 × 1846 pixels. It was proportionally fitted into the 391 × 844 comparison cell; no source content was cropped.
- Mobile implementation: `docs/reference/cart-reveal/cart-final.jpg`, 391 × 844 pixels, approximately 391 × 844 CSS pixels. The browser reported devicePixelRatio 0.75; its viewport override was compensated and the captured content region was checked against DOM bounds.
- Full comparison: `docs/reference/cart-reveal/comparison-final.jpg`.
- Focused footer comparison: `docs/reference/cart-reveal/footer-comparison.jpg`.
- Small-screen evidence: `docs/reference/cart-reveal/cart-small.jpg`, 320 × 667 pixels. The cart/nav bounds fit the viewport and document horizontal overflow was false.
- Hosted product-page evidence: `docs/reference/cart-reveal/cart-product-final.jpg`, 390 × 844 pixels, confirms the corrected standalone layer/footer. After incorporating current main, `cart-product-latest-main.jpg` and `cart-shared-latest-main.jpg` confirm both navigation paths at 390 × 844 CSS pixels with devicePixelRatio 1.
- State: open shopping cart, three product lines, one store, existing practice fixtures. Products, prices, store names, and the page fragment differ from the illustrative grocery mock. These are live component data, not replacements for the cart layout.
- Practice mode intentionally uses a navy navigation shell and has its own badge. Production retains the app's existing black navigation token. The cart itself uses the existing dark palette in both themes.

## Comparison history

1. `cart-first.jpg`: header/product type was heavier and long store metadata wrapped. Reduced the heading/product weights, kept metadata on one line, reduced the heading-to-items gap, and removed the intrusive scrolling gutter. Re-captured in `cart-final.jpg` and compared together with the approved source.
2. Product-page flow check found a P1: the page-owned nav lived inside the main element that becomes inert and moves away. The cart now borrows only navigation outside main and renders its own existing-style back/continue bar otherwise. Re-tested opening from a product, returning via Back to shopping, reopening, and continuing to the Delivery heading. Both fallback controls were present and operable. Additional raster captures of this product state were unavailable in the browser session; this interaction check used the rendered accessibility tree and navigation outcome.
3. Inactive cart instances no longer claim ownership of the shared navigation. Hidden swipe-delete controls are excluded from keyboard and accessibility navigation until exposed.
4. The deployed product-page capture (`cart-product-before.jpg`) exposed a second P1: the elevated application stage still painted cream over the cart. The open-cart standalone stage and its inner wrapper are now transparent; its displaced navigation is hidden. Local computed styles confirm this. A deployed raster re-capture is pending before release because the local browser capture is unavailable for this product tab.
5. The deployed re-capture confirmed iteration 4's layering fix. It also exposed a P1 in the standalone footer: the reusable shell relies on flex display normally supplied by BottomNav's utilities. The standalone shell now explicitly uses flex/stretch, and the displaced main owns its cream background. `cart-product-final.jpg` confirms the corrected split footer and cream cap.
6. Incorporated current main's shared action component, retaining its single trailing arrow and scoping the approved cart alignment to the open cart. Both hosted captures on commit `43240afd` confirm the shared and standalone footers. Back, reopening, and the Delivery handoff passed again.

## Required fidelity surfaces

- Typography: existing app sans-serif retained; clear cart heading and product hierarchy. Currency prefixes are smaller, raised and muted; amounts are bright gold. Long real product names can wrap, while secondary metadata truncates.
- Spacing/layout: cream page remnant above the revealed dark cart, rounded-square thumbnails, open rows, one-fill quantity steppers, fixed subtotal and the existing split navigation. Larger/longer bags scroll without hiding the primary action.
- Colors/tokens: existing cream, ink, gold and surface values only; subtle gold wash at the top right. The cart adds no logo.
- Images: production continues using each product's actual image through ProductImage. The practice capture uses existing fixture imagery. No mock groceries were hard-coded into the application.
- Copy/content: quantities, store summary and item subtotal derive from the shared cart. Delivery remains the next step; no delivery amount, promotion or new business rule is invented. View full cart remains available for existing selection management.

## Functional verification

- Quantity increase/decrease updates item amounts and subtotal (105,000 → 130,000 → 105,000 in the three-line fixture).
- Shared-nav Back returns to shopping and preserves the bag.
- Removal, empty state and Escape-to-shopping verified.
- Continue to delivery reaches the existing Step 2 of 3: Delivery. No payment/order was submitted. The practice delivery quote's Retry state is outside this cart change.
- Product-owned cart fallback verified through back, reopen and delivery navigation.
- Console error checks were empty for the verified production preview and corrected product-page flow.
- The final current-main run logged one browser View Transition DOM-update timeout while opening a product route. The route loaded and cart/Back/Delivery interactions completed; no cart exception occurred.
- Customer production build, TypeScript, changed-component ESLint and 22 cart/motion/navigation/service-worker unit tests passed. Existing BuyHome image warnings remain unchanged.

## Findings and follow-up

The source-matched shopping cart comparison and hosted product-page re-capture passed. No P1/P2 cart finding remains. P3: long fixture product names may require scrolling to the secondary Continue shopping link; the persistent Back control serves the same return action. The browser View Transition timeout above is a non-blocking navigation observation.

final result: passed
