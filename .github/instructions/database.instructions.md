---
applyTo: "supabase/**/*.sql"
---

# Supabase and database guidance

- Before proposing SQL changes, inspect the related migrations, tables,
  constraints, indexes, triggers, RPCs, grants, RLS policies, and pgTAP tests.
- Preserve owner-scoped access, `auth.uid()`-derived ownership, least
  privilege, and protected mutation paths. Do not bypass RLS or move
  authorization into trusted client input.
- Database schema, migration, RPC, RLS, and authorization changes require
  explicit user authorization. If a feature depends on one, stop before
  editing and explain the contract, integrity, compatibility, and security
  implications.
- Never access or modify hosted Supabase without explicit authorization.
  Destructive commands such as database reset require explicit authorization
  and confirmation that the target is an isolated local database.
- Preserve existing migration history and pgTAP coverage. Run database tests
  only against the authorized isolated local project; do not infer database
  verification from application tests.
- Keep timed and all-day deadline invariants, task ownership, history, archive
  lifecycle, and optimistic concurrency guarantees intact.
