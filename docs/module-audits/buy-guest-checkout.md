# Buy Guest checkout handoff audit

The scoped review covered a shared product link, the guest checkout and tracking pages, common Merchant checkout and fulfilment, Rider order handoff, and Admin Guest Checkout and Services settings.

The Guest switch was checked at intake, but the enclosing Buy switch was missing from guest availability and order creation. Both paths now use the effective Guest Checkout and Marketplace controls. Existing tracking stays available under its own controls. The existing scoped order token, stock and minimum validation, and pay-before-fulfilment handoff are exercised by the guest integration suite.

The migration fallback test covers a database without `0122_guest_checkout.sql`. This change adds no migration. The fixture order and payment stayed local. Live delivery, notifications and payment provider behavior remain unverified.
