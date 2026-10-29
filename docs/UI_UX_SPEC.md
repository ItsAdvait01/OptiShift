# UI/UX Specification

**The user-approved Forest & Sage concept in
`ui/optishift_redesign_demo.html` is the current visual reference for the live
React app, in both light and dark modes.** This explicitly approved redesign
supersedes the original Stitch styling; preserve the original Stitch assets in
`ui/` as historical references.

The concept's people, metrics, alerts, and activity are illustrative only. Live
pages must use the authenticated workspace's backend data and honest loading,
empty, stale, and error states rather than copying the concept's sample values.

## Main Navigation
- Overview
- Schedule
- Demo Mode
- My Team
- Time Off
- Tasks
- Rules
- Settings

## Key Views
- **Overview**: Schedule-health hero, backend metrics, weekly assignment pulse,
  live attention queue, saved staffing coverage, audit activity, and the existing
  backend baseline-comparison workflow.
- **Schedule**: Grid, calendar, and coverage views of the saved schedule; selected
  shift inspector; date-range generation; draft/published/stale distinctions;
  publication history and published CSV export. Demand and shift templates
  remain editable through the expandable management section after generation.
- **My Team**: Compact roster, skills, availability, saved schedule hours, and
  separate weekly limits; preserve employee CRUD and member/account controls.
- **Time Off**: Backend-risk request cards, approved/rejected history, manager
  recording, decisions, and re-optimization. Distinguish the affected employee
  from the authenticated submitter.
- **Tasks**: Existing operational task CRUD and employee assignment.
- **Rules**: Business rules configuration (e.g., max hours, minimum rest).
- **Settings**: Application preferences.
- **Custom Mode**: Advanced scenario generation.
- **Optimization Result**: Value comparison after PuLP execution.
- **Demo Mode**: Story-driven presentation.
- **Login / EmployeePortal**: Apply the same theme system while preserving strict
  role boundaries. Employee schedules show published metadata, never manager
  drafts or the full workspace roster.

## Theme and layout contract

- `frontend/src/index.css` owns semantic RGB-channel CSS variables for both
  palettes, shared operations-console components, and responsive shell layout.
- `frontend/tailwind.config.js` maps semantic and compatibility utilities to
  those variables. Do not add fixed light-only colors to live surfaces.
- `frontend/src/theme.ts` exposes the theme toggle. Store explicit preference in
  `optishift.theme`; otherwise use the operating-system preference. Initialize
  the root `data-theme` before paint through `frontend/index.html`. Theme changes
  must update foregrounds/surfaces atomically rather than interpolating through
  unreadable intermediate colors.
- Explicit Tailwind config resolution and the Vite config-change restart guard
  prevent mixing old generated palette utilities with new CSS variables. Test
  the actual user-facing server, not only a fresh isolated one.
- Use the concept's desktop sidebar, grouped navigation, workspace topbar,
  rounded cards, sage borders, forest hero, and compact schedule styling.
  On narrow screens, navigation becomes horizontally scrollable; wide schedule
  content scrolls inside its panel rather than overflowing the document.
- Dark assignment slots must use light foreground text and a visible border.
  The live active pulse slot measured **7.57:1** foreground/background contrast
  in Chrome. That measurement does not certify every UI color pair.
- The Time Off badge counts real pending requests and refreshes after mutations.
  The notification bell stays disabled with “Notifications coming soon” until
  a notification contract exists; do not show a fake unread dot.

## Verification and remaining visual gate

- Frontend: 102 tests across 17 files passed; TypeScript/Vite build passed;
  lint completed with 15 React reactivity warnings and no errors.
- Chrome/Playwright checked eight manager routes, theme switching/persistence,
  desktop and 390px mobile document overflow, build/publish/CSV, calendar,
  coverage/inspector, manager Time Off recording/approval with live badge,
  Settings header refresh, Login, and employee published-version display.
  Browser setup used an isolated temporary SQLite database, not the main data.
- After the user's main-app Login contrast report, reproduced stale styles on
  5173 and verified the fix there with `npm run test:theme`. Checked Login,
  owner setup, error text, input text, buttons, theme switching/persistence, and
  1440px/390px layouts: minimum measured contrast 5.29:1 light and 6.39:1 dark.
  Real local-owner sign-in also passed. This checks actual computed styles;
  jsdom theme-attribute assertions alone do not prove readability.
- Screenshots were inspected; no automated pixel-diff comparison against the
  static concept was run. Exact visual acceptance remains a side-by-side user
  review, with content differences expected for real workspace data.

## States
- **Loading states**: Required when running the optimizer.
- **Empty states**: Required for empty team or uninitialized schedule.
- **Error states**: Required for infeasible optimization results or API errors.
