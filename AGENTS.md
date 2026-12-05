# Repository collaboration rules

Read `COLLABORATION.md` before changing or deploying this repository.

- Fetch `origin` before starting work.
- Work on a `codex/<task>` or `claude/<task>` branch created from current `origin/main`; do not develop directly on `main`.
- Use a separate Git worktree when another assistant or developer has an active worktree.
- Preserve unrelated uncommitted changes. Never reset, overwrite, or include them in a feature commit.
- Commit and push completed work. A local deployment is not a durable handoff.
- Merge through a pull request, then deploy only from a clean `main` that exactly matches `origin/main`.
- Do not bypass `scripts/preflight-deploy.mjs`.

## UI rules

- **Fields are one solid colour, edge to edge** — except tabs. An input and its box must be the same shade — never nest an input of one tone inside a box of another, and never put a tinted chip or button inside a field. Tabs (selectable tabs/cards/rows such as saved places, recent places, segmented switches) are not fields and may use their own tinted or selected-state colours. Single-element inputs already get the app's field fill. For a field made of several parts (icon + input + button), put `field-box` on the wrapper: it owns the single fill and makes the inputs inside transparent. (A bare `bg-transparent` on an input does not work — the global input rule outranks Tailwind utilities.)
- Keep to the existing colour tokens (cream, ink, gold, `surface-*`); don't introduce new colours.
- Category, status, period and content-tab bars use the shared `packages/shared/filter-bar.css` standard: `.filter-bar` on the row, existing selection state exposed with `aria-selected`, `aria-pressed`, `aria-checked` or `data-active`. Keep the muted track, inset selected surface and horizontal scrolling. Carousel indicators and bottom navigation retain their own styles.
- **Customer app page headers are title-only.** Every page and screen header in `apps/customer` must show only the page title (`<h1 className="page-title">`) — no subtitles, no eyebrows, no breadcrumbs, and no in-page back arrows. All page titles must use the same font style, size (`30px`, `28px` under `375px`, weight `750`, Roboto via `.page-title`), and left alignment.

## Database migrations

- Migrations (`apps/api/src/db/migrations/*.sql`) are **applied by hand** to the live D1 database; the deploy does not run them. Code can therefore reach production before its migration.
- New code that touches a new column must keep working until the migration lands: use `hasColumn()` (`apps/api/src/lib/schema.ts`) to fall back to the old behaviour, or keep the feature behind a flag that defaults off. Never ship an endpoint on an existing hot path that fails when a column is missing.
- Every PR with a migration must say so in its description and list the file to apply.

## Product rules

- Public profile pages must never display or reveal phone numbers. Do not add phone fields, telephone links or contact-unlock actions to profiles; profile API responses must keep phone numbers private in live, sandbox and practice mode.
- **Behaviour is admin-controlled.** Anything that defines how the app works — switches, work modes, limits, thresholds, percentages, time windows, profit shares, penalties — is a setting in the Admin app (stored in `settings`, validated in `settings/routes.ts`, shown on an admin page, recorded in the activity log, safe default), not a constant in code. Code may keep only structural safety rails (e.g. "a fee is always under 100% of the fare"), and even those expose the value to admin where it makes sense.
