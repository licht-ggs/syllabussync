---
name: code-review
description: "Review SyllabusSync changes for correctness, security, architecture, and regression risks without editing files."
disable-model-invocation: true
argument-hint: Specify the diff, files, or behavior to review.
---
Perform a read-only review of the requested SyllabusSync changes.

Read the relevant repository instructions and architecture docs, then inspect
the complete changed code and directly related call sites/tests. Prioritize
actionable findings involving correctness, authorization and ownership, RLS,
privacy, concurrency, data integrity, API contracts, accessibility, and
regressions. Do not modify files.

Report findings first, ordered by severity. For each finding include the
repository-relative file and line, the failure scenario, and impact. Verify
claims against code; do not report speculative concerns as confirmed bugs. If
there are no findings, state what was reviewed and any verification limits.
