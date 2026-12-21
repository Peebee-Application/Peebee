# Buy Fuel handoff audit

Baseline `c5e3ad0d30b9287cd3a004abb562e542290a65a1`. This follow-up retains the same-wallet refund and receipt recovery work from #777.

| Journey | Verified contract |
| --- | --- |
| Rider voucher | The Rider Fuel screen gets a wallet-backed voucher. The Fuel and Buy switches govern new voucher issuance. A daily cap of zero now reaches the voucher API as unlimited, with available wallet balance still enforced. |
| Station redemption | An authenticated attendant on shift verifies and redeems the voucher at the authorized outlet. The receipt records the dispense and any pending unused credit. A retry can reopen the recorded receipt. |
| Station withdrawal | A station manager chooses a saved payout destination and submits within the available station balance. Sandbox completes the simulation. A live request appears in Admin → Fuel station payouts for staff with the merchant finance permission. |
| Admin outcome | Staff record a confirmed provider reference or a failure reason. The API checks that the withdrawal is still open and belongs to the live environment. The queue reloads after recording and hides actions if that refresh fails. |

Admin → Store, digital & services options → Services exposes the existing cap, voucher validity, station session length, PIN attempt limit, minimum station withdrawal, and lookup rate. The existing settings validation and activity log cover edits. The legacy platform-discount setting appears in service status only. Applying a discount requires a product decision about funding and settlement.

The Gas fixtures exercise voucher balances, outlet isolation, expiry, concurrent redemption, original-wallet refunds, and sandbox payout isolation. A Chromium check uses synthetic settings and a stubbed Admin payout request to verify recording and reload behavior.

There is no new migration. Existing refund recovery still depends on `0214_gas_voucher_refunds.sql`. The audit used local fixtures. Live wallet movements, provider payouts, and station hardware remain unverified.
