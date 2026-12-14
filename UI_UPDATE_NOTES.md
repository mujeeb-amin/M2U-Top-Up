# M2U Top-Up UI updates — 14 Dec 2026

## Changes
- Rebuilt the dashboard business-date filter as a segmented All Time / Last Month / Custom control with a branch selector.
- Added API support for all-time, previous calendar month, and inclusive custom date ranges using Afghanistan's UTC+04:30 business-day boundaries.
- Combined KPI and summary cards into one responsive five-column desktop grid, with three columns on medium screens and two columns on mobile.
- Standardized card icon containers and sizing across the entire dashboard grid.
- Improved the mobile language picker layout and ensured its language menu is not clipped by the header.
- Applied the dashboard refresh icon-button style to the refresh action on other pages.
- Removed the Change Password shortcut from the global header. Password management remains in the profile area.

## Validation
- Backend JavaScript build/syntax checks: passed.
- ESLint on changed JavaScript files: passed.
- JSX parsing: passed.
- CSS parsing: passed.
- Full Vite frontend build could not be completed in the packaging environment because the uploaded Windows `node_modules` did not contain Rollup's Linux native optional dependency. Run `npm install` in the target Windows development environment, then `npm run build`, to perform the full frontend production build.

## Environment file
The ZIP intentionally excludes local `.env` files to avoid sharing credentials. Use `.env.example` to configure the local environment.

## Follow-up UI refinements (2026-12-14)

- Restored the original per-category icon colors on the unified dashboard metric cards.
- Reduced the dashboard date/branch filter height, icon size, button padding, and branch selector size slightly while keeping its responsive layout.
- Reworked the header avatar action to open the dedicated **My profile** page and clear stale overlays before navigation.
- Reorganized the profile page to show the account avatar/name/role, Personal information fields, role and active status, Save action, email-verification status, administrator email-OTP notice, and Change email address action.
- Added small `mail` and `check` icons for the profile verification and email actions.
- Kept the email field read-only; changing the address continues through the existing email-change verification flow.
