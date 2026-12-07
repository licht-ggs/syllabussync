---
applyTo: "apps/api/src/**/*.{ts,tsx}"
---

# API and worker guidance

- Keep HTTP routes, middleware, services, and worker responsibilities aligned
  with the existing Express architecture. Validate inputs and outputs using
  shared Zod contracts where they cross package boundaries.
- Authenticate bearer tokens with Supabase Auth. Derive the owner from the
  verified identity; never trust a user ID supplied by the browser.
- Forward the authenticated user's token for RLS-scoped database access. Do
  not use service-role credentials for ordinary student requests.
- Preserve established error contracts, ownership filtering, optimistic
  version checks, and transaction/RPC behavior. Do not leak provider,
  database, token, or document details in API errors or logs.
- Keep the health route's process-only meaning; do not describe it as a
  Supabase/database health check.
- Treat API contract, authorization, or database function changes as approval
  boundaries. Stop and report the required change before implementing it
  unless the user explicitly authorized that scope.
- Test route behavior and security boundaries with existing Vitest patterns;
  identify environment-blocked network tests honestly.
