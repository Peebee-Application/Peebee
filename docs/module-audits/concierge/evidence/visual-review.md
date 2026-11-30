# Concierge entry: limited visual review

Captured 2026-11-30 using the Codex in-app browser at **331 × 1013**. Source: live `https://app.peebee.online/shoplist`, which redirected to `/login`. Deployment commit was not verified. These are current-run screenshots, saved directly from browser captures and reopened for inspection. No account identifier was entered and no production order was submitted.

## 1. Sign-in choice — entry is clear; shopping flow is gated

![Sign-in entry](01-login.jpg)

The screen explains the shopping/delivery proposition, offers Google and email/phone sign-in, and includes Terms, Privacy and Help links. The visible buttons fit the narrow viewport. Opening the list service requires authentication; therefore list construction and the authenticated journey cannot be assessed from this screen. Button contrast, keyboard order, screen-reader names and large-text reflow were not measured. Do not infer accessibility compliance from the screenshot.

## 2. Identifier entry — clear label and focus state; authentication untested

![Phone or email entry](02-identifier.jpg)

After selecting **Continue with email or phone**, the screen shows a Back button, Step 1 of 2, a labelled phone/email field, a visible focus outline and disabled Continue while empty. The input appears to have a consistent dark fill; this observation covers this screen only, not all Concierge fields. No keyboard activation sequence, invalid identifier, password/reset, existing/new account or successful sign-in was exercised.

## 3. Authenticated shopping and fulfillment — unverified

No authenticated audit account was established in this run. List creation, destination selection, checkout, substitution review, tracking, receipt/PIN, rider purchases/delivery/settlement and Admin screens have no accepted screenshots here. Source inspection and local API probes are reported separately and are not substitutes for that visual review. Continue this stage with disposable authenticated accounts in a non-production environment.
