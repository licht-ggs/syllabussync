---
name: debug-issue
description: Trace a SyllabusSync issue to its root cause and verify a focused correction.
disable-model-invocation: true
argument-hint: Describe the observed behavior, expected behavior, and reproduction steps.
---
Investigate the reported issue before changing code.

1. Read the repository instructions and relevant architecture/testing docs.
   Inspect current Git status and preserve all existing user changes.
2. Reproduce the issue where practical, then trace the actual data/control
   flow across the relevant UI, API, shared contract, and database boundary.
3. Separate confirmed evidence from hypotheses. Do not expose credentials,
   tokens, personal information, or private academic document contents.
4. Make a minimal root-cause correction only within the authorized scope. Stop
   if the correction requires an unauthorized API, database, RLS, RPC,
   authorization, hosted-service, or destructive-data change.
5. Add or update focused regression coverage and run relevant existing checks.

Report the evidence, root cause or remaining uncertainty, files changed,
verification results, and any blocker. Do not present an unverified hypothesis
as the cause.
