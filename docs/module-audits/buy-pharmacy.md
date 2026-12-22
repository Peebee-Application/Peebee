# Buy Pharmacy handoff audit

Baseline `c5e3ad0d30b9287cd3a004abb562e542290a65a1`. This follow-up uses the retained licence review and exact-case workbench from #772 and covers the Customer, Provider and Admin handoffs.

| Journey | Verified contract |
| --- | --- |
| Customer upload and submission | The sheet starts with an empty file and selects a pharmacy from the current approved list. Closing the sheet clears the staged photo. The API validates image content, size and ownership. It accepts submissions for an active approved pharmacy in the current environment. |
| Provider review | An active owner or manager opens their selected store's inbox and exact case. The API computes the quote from its lines and records status changes and slip views. The Customer reads the resulting quote in Your Prescriptions. Quotes are informational and payment and delivery remain outside the prescription workflow. |
| Admin approval and returns | A verified owner or manager submits a private licence for independent review. Staff with merchant management permission can approve a current application or return it with feedback. A failed queue read replaces the count and hides review actions until a fresh read succeeds. |

The Pharmacy and Buy switches govern new intake. The Customer and pharmacy workspace reads, images, cancellations, updates, and staff approval queries use the active environment. Existing migration checks still protect the prescription and licence application paths.

Admin → Store, digital & services options → Services exposes the existing maximum photo size and submissions per customer per hour. The existing settings validation and activity log cover both fields. A failed read hides the limits form.

The focused prescription suite covers quote totals, upload checks, licence review permissions, current-environment views and the migration gate. The provider selection and Buy Practice fixtures cover the workbench handoff. Chromium verifies that reopening a discarded draft requires a new photo. The Admin Chromium check uses synthetic settings and a stubbed queue.

There is no new migration. Verification uses fictional data and local fixtures. A device camera and live pharmacy handover remain unverified.
