# Clarion

Clarion is the Peebee destination for lawful, nonpolitical community development. Giving is one way to respond, not a requirement for every listing.

## First slice
- Dedicated customer bottom navigation and sidebar entry at `/clarion`. The Clarion dock switches between Campaigns, Projects, Groups, Petitions and DSLAs, each with its own URL. Groups includes clubs, associations and other membership communities.
- Projects list existing public fundraisers; `/give` remains a compatible entry and `/give/[slug]` remains the donation path.
- Fundraiser creation can still open the existing Creator Studio when enabled. This slice does not detach fundraising eligibility from an active channel, change payment handling, or collect signatures, pledges, or member details.
- In live mode, Campaigns, Groups and Petitions explain their scope without showing fake results or claimable actions.
- In Customer UI Practice, `/clarion` instead shows fictional projects, campaigns, groups and petitions. Users can try a donation, signature, volunteer sign-up, RSVP, free or paid membership, and publish a sample listing. These interactions use component state only: no network writes, payments, identity data, or persistent storage. Progress survives switching Clarion sections, then resets on reload. `/give` still exercises the original compatible directory.

## Next slices
1. Add first-class Clarion organizer profiles and publishing independent of a Stream channel. Preserve campaign IDs, payment history, old share links, review settings and the existing payout checks. Give organizers a way to describe the beneficiary and post progress. Review the lawful, nonpolitical development scope at publishing and give users a reporting path.
2. Add campaigns with a specific action (pledge support, volunteer or RSVP) and petitions with signatures, one response per account where applicable, private signatory details by default, and counts separate from donation totals. Collect the minimum personal information; make any public name display opt-in.
3. Add groups with owner/admin roles and free or approval-based membership, then paid membership with clear billing, cancellation and separate records for dues and donations. Test in Practice or sandbox before enabling payments.
4. Let Stream link to a Clarion project without making a broadcast or a channel a prerequisite for using Clarion.

## Digital Savings and Loan Associations (DSLAs)
- Clarion DSLAs are private, small, self-managed customer groups, not SACCOs, microfinance providers or Boda rider stages. No public discovery or self-join. The group owns its funds, books, decisions and rules; Peebee supplies the software. Customers can start a group without belonging to a rider stage or Stream channel.
- A founder sets the share price, cycle, loan cap and interest, and appoints admins from approved members. Any active member can nominate a friend by invitation. An admin reviews each invitation; only approval creates active membership. The invitee cannot see member details, balances or the ledger while pending. For a live design, prove the invite is bound to the correct recipient, capture consent before activating membership, and record who invited and who approved.
- Reuse the Boda RSLA lifecycle: group-defined share price, meeting contributions declared then confirmed, loan limit tied to confirmed savings and available fund, loan decision distinct from disbursement, repayments declared then verified, and an auditable ledger. Do not reuse rider enrollment or visibility: joining a Boda stage has rider-specific side effects.
- A cycle is commonly 9–12 months. At close, reconcile the wallet and settle outstanding items. Preview principal plus earned interest allocated by each member’s confirmed shares. Confirm share-out, preserve the closed ledger and start a fresh cycle without losing membership or history.
- Practice provides one private starter example, an in-memory creation form, fictional invites, separate member/admin views, share logging and confirmation, loan approval and release, repayment, and pro-rata share-out. A demo wallet displays the group balance but never handles actual money, signs up real people, accesses rider APIs, or persists any records.
- Before implementing live payments, confirm how a member-owned cash box maps to the wallet: external cash ledger or a group-controlled provider wallet. Keep verified receipts, ledger entries and payment settlement distinct; define signatories, funds custody, reversals and reconciliation before enabling any transfers. Enforce group membership and officer permissions server side, separate customer data from rider stages, and test each transition before starting a live pilot.
