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

The homepage hero reaches the top edge. Its slim announcement includes the Practice disclosure and mode switch. Clarion branding and the Projects/Campaigns links live in the upper-right of the hero; the contextual CTA and all-types Create stay in its copy area. Six labeled keyboard buttons show inactive dots and an active bar directly below the CTAs. Manual selection pauses rotation and keeps focus. Reduced motion disables autoplay and animation, including when enabled during the session.

Discovery and the three-column footer share one edge-to-edge black background with soft gold glows. Category tabs and the right-aligned search share the app’s filter-bar treatment; search only narrows that category. The preview and desktop archives use exactly three grid columns, including when two entries match. The View all link is on the left above the cards. Shared app cards remain in use for campaigns, projects, petitions and groups. Phone layout and native packaging are unchanged.

Footer service destinations are existing Customer routes. Both store URLs in `apps/web/lib/stores.ts` are null; Google Play and App Store are therefore labeled Coming soon without placeholder links. Peebee on the web remains available.

The Cloudflare bot link on PR #818 currently points to the marketing Worker, which returns 404 for `/clarion-web`. Use a Customer app preview and verify the exact route, including `?practice=ui`, before handing off.
