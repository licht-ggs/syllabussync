# SyllabusSync — Copilot Instructions

Use this file as the repository-wide development baseline. Follow `AGENTS.md`
and read `docs/PROJECT_CONTEXT.md` plus the relevant architecture, decision,
and verification documents before substantial work. Detailed documentation is
the source of truth for behavior; verify current code rather than treating
roadmap items or historical reports as proof of implementation.

## Product

SyllabusSync's vision is to help university students understand their workload
and own their semester. It organizes academic years, periods, subjects, tasks,
and deadlines, with a product direction that includes syllabus understanding,
academic calendars, workload insights, and an academic assistant. The vision
is not a claim that every capability is implemented. Prioritize student
control, clarity, reliability, accessibility, privacy, and maintainability.

AI-extracted academic requirements are suggestions, not confirmed work.
Students must review and approve candidates before task creation. Keep
evidence traceable to the source document, do not fabricate extracted facts,
and never silently change a confirmed deadline.

## Verified repository architecture

- This is a pnpm TypeScript monorepo: `apps/web` (React/Vite browser app),
  `apps/api` (Express API and worker), `packages/shared` (shared Zod schemas
  and types), and `supabase` (PostgreSQL migrations, configuration, and tests).
- Root tooling targets Node `>=26` and pnpm `12.21.0`. Use package scripts and
  the lockfile; do not add dependencies without a clear need.
- The web app owns rendering, routes, and the Supabase Auth session. Browser
  code uses only public configuration and the publishable key.
- The API verifies bearer tokens with Supabase Auth, derives ownership from
  the verified user, and forwards that user's token for RLS-scoped database
  access. Do not use a service-role key for student requests.
- A server-only service-role client exists for document-worker operations;
  keep it confined to that trusted worker path and never expose it to browsers
  or use it for ordinary student requests.
- `packages/shared` owns schemas and types shared across application
  boundaries. Validate request and response data with the established Zod
  patterns.
- The app currently uses declarative React Router `BrowserRouter`. Browser
  route guards improve UX; they do not replace server-side authorization.
- The health endpoint reports process availability, not database or Supabase
  availability.

## Product and data invariants

- Academic organization is Academic Year → Period → Subject. A task belongs to
  exactly one subject under the required-subject model.
- Preserve archive/restore rules and existing task history behavior. Do not
  weaken ownership checks, validation, RLS, or optimistic concurrency.
- Timed deadlines preserve local date, time, IANA timezone, and resolved
  instant. All-day deadlines remain date-only. The default preferred timezone
  is `Asia/Manila`; do not reinterpret or silently alter stored deadlines.
- Stale task mutations require review; never overwrite newer data silently.
- Keep authentication, authorization, privacy, and user-owned data boundaries
  intact. Never log or expose credentials, access tokens, secrets, or private
  academic document contents.
- Uploaded academic documents must remain private and owner-scoped. Third-party
  AI processing requires explicit consent and resolved provider/privacy
  safeguards. Use synthetic or permissioned documents for tests.
- Deleting a source document must follow the established candidate/job cleanup
  policy; already-approved tasks must not be silently removed.

## Change boundaries

- Inspect relevant implementation, schemas, migrations, RLS policies, RPCs,
  tests, and docs before proposing a change. Reuse existing patterns and keep
  changes focused.
- Treat database schema, migration, RLS, RPC, authorization, and API contract
  changes as approval boundaries. If the requested behavior requires one,
  explain the dependency and risks and stop before making that change unless
  explicitly authorized.
- Never modify hosted Supabase, apply production migrations, or perform
  destructive data operations without explicit authorization. A local database
  is not automatically disposable; confirm it is isolated and authorized
  before destructive verification.
- Preserve the user's uncommitted changes. Never reset, clean, stash, discard,
  or overwrite unrelated work. Do not commit or push unless explicitly asked.
- Do not add product features merely because they appear in the roadmap. Keep
  paused or deferred work out of scope unless the user authorizes it.

## UI, testing, and delivery

- Build mobile-first, responsive, accessible interfaces with clear loading,
  empty, success, and error states. Preserve existing UX; inspect the current
  PWA implementation before changing installability or offline behavior.
- Add focused tests for new behavior without duplicating accepted coverage.
  Run the narrowest relevant tests first, then appropriate regression checks,
  typecheck, lint, and build. Run database tests only against the authorized
  isolated local database.
- Report checks as passed, failed, blocked, or not run. Never imply that a
  mocked test proves a live provider, database, or deployment workflow works.
- Update directly related documentation. Keep technical decisions concise and
  explain meaningful security, data, API, or architecture impacts.
- Report the summary, files changed, key decisions, actual verification
  results, security/database impact, and remaining limitations.
