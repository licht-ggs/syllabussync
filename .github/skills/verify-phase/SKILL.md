---
name: verify-phase
description: Verify an authorized SyllabusSync phase against its acceptance criteria and report evidence.
disable-model-invocation: true
argument-hint: Name the phase or milestone and provide its acceptance criteria.
---
Verify the named phase against explicit acceptance criteria; do not infer
completion from the presence of files or historical reports.

1. Read repository instructions, `docs/PROJECT_CONTEXT.md`, relevant
   architecture docs, acceptance requirements, and current Git status.
2. Map each criterion to current implementation and existing tests. Identify
   unsupported behavior, contract boundaries, and regressions.
3. Run focused existing tests first, then appropriate package/root tests,
   typecheck, lint, build, and authorized database checks. Do not install
   dependencies or run destructive database operations unless separately
   authorized.
4. Record exact commands, test counts when available, and passed, failed,
   blocked, and not-run checks. Distinguish code-level evidence from live
   service, database, provider, or deployment verification.
5. Do not modify implementation unless the user explicitly authorized that
   work as part of this verification request.

Conclude with criterion-by-criterion status, evidence, remaining gaps, and
whether the phase can be considered verified.
