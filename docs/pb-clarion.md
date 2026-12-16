# Clarion

Clarion is the Peebee destination for lawful, nonpolitical community development. Giving is one way to respond, not a requirement for every listing.

## First slice
- Dedicated customer bottom navigation and sidebar entry at `/clarion`. The Clarion dock switches between Campaigns, Projects, Groups and Petitions, each with its own URL. Groups includes clubs, associations and other membership communities.
- Projects list existing public fundraisers; `/give` remains a compatible entry and `/give/[slug]` remains the donation path.
- Fundraiser creation can still open the existing Creator Studio when enabled. This slice does not detach fundraising eligibility from an active channel, change payment handling, or collect signatures, pledges, or member details.
- In live mode, Campaigns, Groups and Petitions explain their scope without showing fake results or claimable actions.
- In Customer UI Practice, `/clarion` instead shows fictional projects, campaigns, groups and petitions. Users can try a donation, signature, volunteer sign-up, RSVP, free or paid membership, and publish a sample listing. These interactions use component state only: no network writes, payments, identity data, or persistent storage. Progress survives switching Clarion sections, then resets on reload. `/give` still exercises the original compatible directory.

## Next slices
1. Add first-class Clarion organizer profiles and publishing independent of a Stream channel. Preserve campaign IDs, payment history, old share links, review settings and the existing payout checks. Give organizers a way to describe the beneficiary and post progress. Review the lawful, nonpolitical development scope at publishing and give users a reporting path.
2. Add campaigns with a specific action (pledge support, volunteer or RSVP) and petitions with signatures, one response per account where applicable, private signatory details by default, and counts separate from donation totals. Collect the minimum personal information; make any public name display opt-in.
3. Add groups with owner/admin roles and free or approval-based membership, then paid membership with clear billing, cancellation and separate records for dues and donations. Test in Practice or sandbox before enabling payments.
4. Let Stream link to a Clarion project without making a broadcast or a channel a prerequisite for using Clarion.

## Savings Circles
- Clarion calls the destination **Savings Circles** (short dock label: **Savings**). Keep the group type visible on each listing: SACCO, savings and loan association, or rider savings circle. Do not present all groups as registered co-operatives.
- The Customer UI Practice walkthrough uses fictional listings and simulates a membership request, officer approval, savings cycle, share-based contribution, officer confirmation, ledger entry and a pending loan request. No rider API, money, payment method, member identity, or persistent storage is involved.
- The Boda RSLA already implements stage onboarding/review, member/officer roles, cycles, shares, confirmed ledger entries and loans with officer approvals. It is a cash-first recordkeeping system, not a payment processor. Keep the rider routes, membership, and balances unchanged.
- For a live rollout, first add an explicitly opted-in directory backed by a small allowlist of public profile fields. No member lists, balances, phone numbers, demographic fields, or financial history in discovery. Retain the Rider app for existing rider members. For community circles, extract reusable savings workflows behind circle-scoped membership and officer checks, then give Clarion its own customer endpoints. Don’t relax the rider-only stage route or silently enrol customers into existing stage circles.
- Treat SACCOs and savings associations as distinct group types with their own eligibility and approval steps. Before handling any live deposits, lending, or mobile money, confirm who operates each group, what permissions are needed, and the intended role of Peebee. Keep contributions distinct from donations and membership dues.
