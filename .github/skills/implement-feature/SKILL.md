---
name: implement-feature
description: Implement an authorized SyllabusSync feature within existing architecture and verification boundaries.
disable-model-invocation: true
argument-hint: Describe the feature, scope, and acceptance criteria.
---
Implement the user's requested SyllabusSync feature within the explicitly
authorized scope.

1. Read `AGENTS.md`, `.github/copilot-instructions.md`, and
   `docs/PROJECT_CONTEXT.md`; inspect the relevant architecture docs, source,
   tests, and current Git status.
2. Restate the acceptance criteria and identify affected components,
   contracts, data ownership, security boundaries, and existing behavior.
3. If the requirement needs an unauthorized schema, migration, RLS, RPC,
   authorization, API contract, hosted-service, or destructive-data change,
   stop before that change and explain why.
4. Implement the smallest complete change using existing patterns. Preserve
   unrelated user work and update directly related documentation.
5. Add focused tests, run the relevant existing checks, and report exact
   outcomes without claiming unrun checks passed.

Finish with a concise summary, changed files, decisions, verification,
security/database impact, and remaining limitations.
