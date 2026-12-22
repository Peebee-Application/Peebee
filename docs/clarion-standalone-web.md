# Standalone Clarion web

The customer web app serves a dedicated, signed-out landing experience at `/clarion-web`. It has a split desktop feature hero and discovery grid. Phones reuse the Customer Clarion shell and screens. Search and filters are section-specific.

- Live public campaigns and funded projects use the same `api.publicCauses()` catalogue as the Customer app. The current response does not distinguish campaign vs. project or expose a reliable location field; both section pages label this shared catalogue. Public detail and share links stay under `/clarion-web/campaigns/:slug` and `/clarion-web/projects/:slug`. Their website presentation reuses the existing cause controller for receipts, payments, updates and reports. The web campaign workspace previews and saves through the existing cause endpoints. No website-specific data store.
- Practice uses the app’s existing fictional campaign and project data with dedicated web detail screens. The school-books example models offers and handover. Distinct birthday and wedding pages offer local-only RSVPs, a guestbook, simulated gifts or pledges, and an example pass. Sample area filtering never requests location. Circles remain private: the public website does not read a roster, balance or ledger. An example is not a real invitation.
- Live area-based discovery, project contributions in kind, real celebration invites and birthday reminders need shared API support and product/privacy checks. This branch adds no migration, data synchronization, payments rail, notification jobs or live write endpoint.
- Atlas's native Clarion home and the existing `/clarion-demo/` are unchanged by this branch.

The hero’s **Create** action opens one chooser for campaigns, projects, celebrations, petitions, groups and Circles. The campaign path walks through story, funding and preview before saving to the shared campaign API. The other choices offer clearly labeled, session-only Practice draft walkthroughs; they do not have live publishing endpoints. Discovery cards use different layouts for funding, project milestones, invitations, signature targets, groups and private Circle examples.

## Installed app boundary

The shared Android and iOS packaging step excludes the standalone `/clarion-web` routes from its local static export. The installed app still uses `/clarion` and `/give` for its own screens. Links to the standalone site are browser links; do not navigate to them with a relative URL inside the installed app. This keeps server-rendered sharing metadata and signed-out public detail pages on the web.

## Phone presentation

On phones, Clarion discovery, section lists, and supported entity pages use the actual Customer Clarion screens and styles rather than a scaled-down desktop design. Shared screens route back into the standalone website. Campaign and project public details keep their standalone URL and social metadata while using the app’s existing detail components. The desktop sidebar is on interior pages only. The all-types Create chooser and demonstration-only pages (the school-books walkthrough and private Circle introduction) are web-specific.

## Desktop discovery

The desktop homepage starts with Campaigns, then rotates through Projects, Celebrations, Petitions, Groups and Circles. Visitors can pause the preview or select a feature directly; reduced-motion settings disable automatic rotation and entry animation. Below it, the category and search controls show up to three matching items. View all is on the left and opens the full category archive. Projects, campaigns, petitions and groups use the same card components as the app. Public campaign and project lists still share one catalogue; the website does not infer distinct kinds or verified areas from that catalogue.

## Desktop revision

The hero is a contained white card on the app’s cream background. The slim announcement sits outside and above the card on that cream background. Its Clarion logo and Projects/Campaigns navigation sit at the top left, above the animated copy; the image stretches to match the full copy column, including its CTAs and labeled dot/bar controls. The Practice announcement stays clear. Manual selection pauses rotation and keeps focus; reduced motion disables autoplay and entry animation.

The base and footer remain edge-to-edge black with soft gold glows. Category tabs have their own dark enclosure on the left, separated by open space from the standalone search field at the right. Category details and View all sit on the left of a horizontal row showing three light app cards. More than three matches are retained and page horizontally in groups of three. A final partial page keeps empty space rather than stretching its cards. Up to three results do not scroll or show paging controls. Desktop archives retain three-column grids. Phones keep the actual Clarion app screens and styles.

The footer has four columns: About Clarion, Explore Clarion, Peebee services, and support links. Below them, social icons sit at the left and the two store badges at the right on one row. A final row contains copyright, privacy, terms and account-deletion help. Legal URLs reuse the existing Customer privacy settings destinations.

### Admin footer links

**Admin → Settings → Clarion → Clarion website footer** controls Facebook, Instagram, YouTube, Google Play and App Store destinations. The same fields are also present in the Channels settings directory. They use the existing `channels_config` settings record and `/admin/channels/config` permission checks and activity log; there is no new endpoint, table, column or migration. The existing public `/channels/config` response exposes only these public URLs as `website`. Missing values on older API deployments are safe.

All five fields default to empty. Icons and badges remain visible without links until Admin supplies a destination. URLs are trimmed and must use HTTPS without credentials. Validation runs through the shared config sanitizer on the server and again before the website renders an anchor. Partial changes preserve the other settings. No real profile URL or store listing is invented.

The Cloudflare bot link on PR #818 points to the marketing Worker, which returns 404 for `/clarion-web`. Use a Customer app preview at the exact `/clarion-web?practice=ui` route. Hosted authentication verification remains subject to the existing approval gate; local browser verification uses the same Customer route.

## Production hostname

`clarion.peebee.online` is a custom domain of the existing `peebee-customer` Worker. Its root redirects to `/clarion-web` on that same host, retaining query parameters. All standalone routes remain available directly. Clarion metadata uses this public origin; the existing app/customer host behavior is preserved. The shared API allows this exact origin in its CORS list. There is no wildcard origin change and no separate backend or database.

Release through PR #818 into clean, current main, then use the existing Deploy to Cloudflare workflow. The Customer deploy attaches the custom domain and provisions Cloudflare-managed DNS/TLS. The API deploy applies the origin and public footer config; the Admin deploy publishes its footer controls. Each deploy retains `scripts/preflight-deploy.mjs`.
