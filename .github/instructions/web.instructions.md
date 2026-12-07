---
applyTo: "apps/web/src/**/*.{ts,tsx}"
---

# Web application guidance

- Follow the existing React, TypeScript, Vite, Tailwind, and React Router
  patterns. Read the relevant feature architecture before changing a workflow.
- The web app owns browser rendering and the Supabase Auth session. Use public
  configuration only; never put service-role keys, secrets, or private
  provider credentials in browser code.
- Browser route guards are not authorization. Keep protected data access
  behind authenticated API requests and preserve server-side ownership checks.
- Preserve established routes, URL state, loading/error/empty states, and
  responsive behavior unless the request explicitly changes them. The current
  router is declarative `BrowserRouter`; do not assume data-router APIs.
- Keep interactions keyboard accessible, label controls, preserve visible
  focus, and honor mobile touch-target and safe-area requirements.
- Use shared schemas and existing date/timezone helpers. Do not implement
  deadline conversion or conflict rules independently in components.
- Add focused component/workflow tests using existing Vitest and Testing
  Library conventions; do not weaken existing assertions.
