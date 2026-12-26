# SACCO approval rehearsal accounts

Super Admins can invite Finance or Accounting sandbox staff in Admin > Staff.
These identities have no production admin role. Their permanent account ID
namespace restricts API access to their own authentication/security endpoints
and the synthetic authorization desk. The original production approval
workflow continues to require real independent Super Admin confirmation.

Finance sees only its own proposals; Accounting reviews synthetic proposals, and an approval requires both accounts to remain active and unprivileged. Practice is excluded. Approved records are immutable and cannot be deleted.

The test desk only records synthetic product proposals and approvals in
`sacco_sandbox_approvals`. It cannot authorize payment switches, issue
wallet movements, or access production customer/staff settings.

Deployment requires the additive manual D1 migration
`0360_sacco_sandbox_approvals.sql`. After it lands, invite each test identity
using its respective sandbox duty; sign in with the delivered temporary
password and change it. Finance proposes a test record. Accounting signs in
separately and approves. The test approval does not satisfy live financial
authorization. Suspend test identities when rehearsal is finished.
