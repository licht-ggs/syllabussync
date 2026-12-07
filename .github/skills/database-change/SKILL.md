---
name: database-change
description: Assess a proposed SyllabusSync database change and implement only explicitly authorized work.
disable-model-invocation: true
argument-hint: Describe the requested database behavior and the authorization boundary.
---
Treat database work as a security and data-integrity change.

1. Begin read-only. Inspect relevant migrations, table constraints, indexes,
   triggers, RPCs, grants, RLS policies, shared/API contracts, and pgTAP tests.
2. Describe the minimum required change, affected ownership and concurrency
   guarantees, migration compatibility, rollback considerations, and tests.
3. Do not edit schema, migrations, RPCs, RLS, authorization, or API contracts
   without explicit authorization for that scope. Stop and request approval
   if it is missing or ambiguous.
4. Never connect to or modify hosted Supabase without explicit authorization.
   Do not reset, seed, or otherwise alter a database unless explicitly
   authorized and the target is confirmed isolated and local.
5. When implementation is explicitly authorized, make the smallest additive
   change, preserve migration history and existing tests, and run only the
   authorized local verification.

Report what was inspected, the proposed or implemented change, risks,
verification results, and whether any live/hosted system was accessed.
