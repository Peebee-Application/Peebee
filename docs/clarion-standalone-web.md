# Standalone Clarion web

The customer web app serves a dedicated, signed-out landing experience at `/clarion-web`. It has its own desktop navigation, mobile bottom bar, an action hero and horizontal rails. Search and filters are section-specific.

- Live public campaigns and funded projects use the same `api.publicCauses()` catalogue as the Customer app. The current response does not distinguish campaign vs. project or expose a reliable location field; both section pages label this shared catalogue. Public share and detail links use the existing `/give/:slug` route, where contribution, updates and reporting keep the server's existing rules. Organizer links open the shared Clarion workspace, not a website-specific data store.
- Practice uses the app's existing fictional data and shared example links, plus clearly labeled school-books and celebration fixtures. Sample area filtering never requests location. Circles remain private: the public website does not read a roster, balance or ledger. An example is not a real invitation.
- Live area-based discovery, project contributions in kind, real celebration invites and birthday reminders need shared API support and product/privacy checks. This branch adds no migration, data synchronization, payments rail, notification jobs or live write endpoint.
- Atlas's native Clarion home and the existing `/clarion-demo/` are unchanged by this branch.
