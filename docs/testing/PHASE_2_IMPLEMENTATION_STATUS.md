# Phase 2 Implementation Status

**Authorization:** Phases 2.1–2.5, dated 2026-11-20

**Phase 2.6:** Excluded

**Verification environment:** Windows local development checkout plus the
task-created isolated local Supabase database. No hosted Supabase project was
accessed. No commit or push was made.

## Milestone status

### Phase 2.1 — Document management

Implemented authenticated PDF upload, private storage, document listing,
owner-scoped retrieval and deletion, checksum duplicate detection, and upload
retry. The configured limits are 20 MiB and 200 pages. The migration and
Storage policies were verified in the isolated local Supabase database with
14/14 pgTAP assertions. Storage object deletion is performed through the
Storage API; the SQL test verifies the owner policy and the API test verifies
the deletion sequence.

### Phase 2.2 — PDF processing and OCR

Implemented a separately runnable API worker, persistent queue and page
records, idempotent retries, progress, native PDF.js text extraction, and
fallback OCR using Tesseract.js with a locally bundled English model and
`@napi-rs/canvas` for page rendering. The source PDF is retained until the
student deletes the document. Worker and processing SQL tests passed. OCR
testing currently uses generated synthetic English content; it is not a
representative accuracy or load benchmark.

The processing migration passed 19/19 pgTAP assertions in the isolated local
database. The existing Supabase CLI loopback test runner remains unusable in
this environment; SQL tests were run directly inside the isolated PostgreSQL
container using `psql`. The temporary database's Supabase migration ledger
still lists the six migrations applied during the earlier isolated setup;
the candidate migrations were applied directly for SQL verification and were
not recorded in that ledger.

### Phase 2.3 — Requirement extraction

Implemented strict shared candidate schemas, evidence/page validation,
deadline certainty validation, and a provider-independent extraction
interface. Synthetic-provider tests confirm malformed data, uncertain
normalized dates, wrong page numbers, and unsupported evidence are rejected.
Candidate records and owner-scoped storage are present in migrations.

**Not production-enabled:** The 2026-12-06 update below adds an OpenAI
provider adapter, environment configuration, versioned consent grant/revoke,
and worker integration. AI extraction remains disabled by default and consent
cannot be granted unless the API key and a non-default approved retention
mode are configured. The worker also requires active consent matching the
current disclosure version before sending extracted page text to the provider.
No live provider call or real student document was used. Provider terms,
retention eligibility, processing region, subprocessors, disclosure approval,
cost/latency, and extraction quality remain unverified, so production use is
still gated.

### Phase 2.4 — Review and approval

Implemented an authenticated review screen, evidence excerpt and cited-page
PDF access, candidate editing, rejection, and an approval operation that calls
the existing `create_task` database function and records the source-task
relationship in the same transaction. Approval requires a saved exact date
and subject; timed deadlines use the existing local timezone/DST resolver.
Retries cannot create a second task. Deleting the source removes its
candidate, while the created task remains. The isolated candidate pgTAP suite
passed 14/14 assertions, including owner isolation, database-controlled
review timestamps, approval, duplicate prevention, and source deletion
behavior.

Review and approval work for persisted candidates. Candidate generation is
not production-enabled until the provider, privacy, consent, and quality gates
are resolved.

**Implementation update — 2026-12-06:** Added an OpenAI adapter behind the
existing provider abstraction. It uses extracted page text rather than the raw
PDF, disables provider storage for chat completions, supports structured
JSON output, and remains disabled by default. The API requires an explicit
approved retention mode and API key before the provider is available. Added
owner-scoped consent status and grant/revoke RPC/UI behavior plus a worker
integration that performs extraction only after matching active consent.

No real syllabus or provider call was made during implementation. The adapter
and fail-closed consent behavior are covered by synthetic unit tests; live
OpenAI eligibility, data-retention approval, provider quality, and production
cost/latency remain unverified.

### Phase 2.5 — Evaluation and hardening

Security, shared validation, PDF size/page boundaries, worker failure paths,
OCR smoke behavior, candidate evidence validation, database ownership,
atomic task creation, and regression suites have automated coverage.

**Not complete:** The required representative synthetic/permissioned syllabus
corpus and measured extraction precision/recall, classification accuracy,
deadline interpretation accuracy, and evidence correctness do not exist yet.
The current OCR fixtures prove a narrow synthetic text-recognition path only;
they do not establish representative OCR accuracy. Those measurements depend
on having a configured extraction provider and a reviewed corpus. No
production-readiness or AI quality claim is made.

## Workspace-wide assistant and PPTX ingestion

The source implementation now includes an authenticated workspace assistant
and PPTX ingestion. This is not a production-readiness claim: the owner reports
that the initial assistant migration is applied in production, but this was
not independently verified. The provider remains disabled by default, and a
new request-limit migration is pending.

- PDF page text and PPTX visible slide text are stored as owner-scoped,
  format-neutral searchable segments. PPTX parsing uses a bounded ZIP/XML
  reader and does not index slide images, notes, comments, or hidden-slide
  text. DOCX and other formats are not supported.
- PostgreSQL full-text retrieval is owner-filtered before ranking and excludes
  documents unless processing is complete. Retrieval spans the student's
  workspace rather than filtering to a subject or academic period. Semantic
  retrieval is not implemented.
- The assistant has a separate `workspace_academic_question_answering`
  consent purpose; requirement-extraction consent does not authorize Q&A.
  Requests send only the question and retrieved excerpts, disable provider
  storage, expose no web/search tools, and are gated by server-side provider
  configuration and active versioned consent.
- API validation checks that cited evidence IDs came from the retrieved
  results. The UI displays document names and page/slide locators, reports
  explicit abstention, and labels conflicting answers. Conflict status
  requires evidence from at least two documents.
- Deleting a document cascades its segments. Search excludes documents whose
  processing state is not `text_extracted`; deletion-pending documents are
  therefore not eligible for new retrieval.
- This is a lexical retrieval baseline, not a guarantee of answer correctness.
  Synonym-only queries can miss evidence; model answers, conflict detection,
  recall, and citation quality need evaluation on a reviewed corpus.
- The assistant requires `20261206000000_add_ai_processing_consent.sql`
  followed by `20261207000000_add_workspace_academic_assistant.sql`, after
  the document-processing migrations. The owner reports these migrations are
  applied in production; this report did not access hosted Supabase to verify
  the claim.

## Current assistant/PPTX verification

The code-level checks below were run after implementation. Database
migration/pgTAP execution and live provider calls were not performed; no real
student documents were used.

## Verification actually run

- Shared schemas: **26/26 tests passed**, 6 test files.
- API: **54/54 tests passed**, 10 test files; the final suite was run
  independently of the web suite (19.33 seconds). The error-handler test
  passed in 0.41 seconds in that run.
- Web: **64/64 tests passed**, 10 test files.
- Repository typecheck: **passed** for shared, API, and web packages.
- Repository lint: **passed**. ESLint emitted the existing
  `MODULE_TYPELESS_PACKAGE_JSON` warning for `eslint.config.js`.
- Production build: **passed**. Vite emitted the existing Zod annotation
  notices and a chunk-size warning; the main JavaScript bundle is 996.05 kB
  minified (264.16 kB gzip) on the first build, and 996.45 kB minified
  (264.34 kB gzip) after the final navigation guard update.
- Prettier check for all touched TypeScript and Phase 2 documentation files:
  **passed**.
- Isolated local pgTAP: Phase 2.1 **14/14**, Phase 2.2 **19/19**, candidate
  persistence/approval **14/14**.
- Synthetic extraction-boundary tests: **4/4 passed**.
- Focused document UI tests: **4/4 passed**.

### Workspace assistant and PPTX implementation verification

- Shared schemas: **28/28 tests passed**.
- Web: **74/74 tests passed**, including assistant consent/query display,
  document-library PPTX support, and navigation.
- API unit tests: **19/19 passed** across six selected processing, provider,
  and environment test files.
- API assistant route tests: **blocked** before route assertions because
  Supertest could not bind/connect to loopback (`connect EACCES
127.0.0.1:<ephemeral-port>`) in the sandbox. The new route test file's five
  endpoint cases therefore remain unverified here.
- Repository typecheck: **passed** for shared, API, and web.
- Repository lint: **passed** with the existing
  `MODULE_TYPELESS_PACKAGE_JSON` warning.
- Production build: **passed**. Vite emitted existing Zod annotation notices
  and a chunk-size warning; the generated main JavaScript bundle is
  1,035.96 kB minified (270.91 kB gzip).
- `git diff --check`: **passed**.
- Formatting: **Prettier check passed** for touched TypeScript and Markdown
  files after formatting.
- `supabase/tests/workspace_academic_assistant.test.sql`: added but **not
  run**. No database was accessed for this implementation.
- Hosted Supabase migration, real OpenAI request, production deployment,
  real-document processing, and retrieval/answer quality remain **untested**.

### Provider and consent implementation update — 2026-12-06

- Shared package: **26/26 tests passed**.
- Web package: **64/64 tests passed**.
- Focused API provider/environment/worker tests: **10/10 passed**.
- Repository typecheck: **passed** for shared, API, and web packages.
- API build: **passed**.
- Web production build: **passed**; the existing large-chunk warning remains.
- Repository lint: **passed**; the existing module-type warning remains.
- `git diff --check`: **passed**.
- Document route tests: **blocked** by sandbox loopback `EACCES` before route
  assertions.
- Supabase migration/pgTAP execution: **blocked** because the Supabase CLI
  downloaded through `pnpm dlx` crashed with a native stack overflow before
  it could connect to Docker or a database.
- Live OpenAI API, hosted Supabase migration, real-document processing,
  extraction quality, and deployment verification were not performed.

These results do not include live provider tests, a complete candidate
generation workflow, browser/device usability evaluation, penetration testing,
or deployment verification. `git diff --check` is reported after the final
working-tree review.

### Academic Assistant production-hardening update

The following checks cover the hardening changes in this working tree:

- Shared schema tests: **28/28 passed**.
- API provider and environment unit tests: **15/15 passed**.
- Web suite: **80/80 passed**, including standard, disabled, ZDR, and Modified
  Abuse Monitoring disclosure states plus consent revocation.
- Repository typecheck: **passed** for shared, API, and web.
- Repository lint: **passed** with the existing module-type warning.
- Production build: **passed**; existing Zod annotation and bundle-size
  warnings remain; the web bundle is 1,039.86 kB minified (271.61 kB gzip).
- Prettier check for the touched assistant component, its test, and the two
  updated assistant status/deployment documents: **passed**.
- `git diff --check`: **passed**.
- Assistant route tests (**13 cases**): **blocked before route assertions** because
  Supertest could not bind/connect to loopback
  (`connect EACCES 127.0.0.1:<ephemeral-port>`) under the active sandbox.
- The new request-limit migration's 11 pgTAP assertions were added but **not
  run**. The workspace assistant pgTAP test was extended to cover retrieval
  across subjects in separate years/periods and deletion isolation, but was
  also **not run**. Local Docker/database access was already denied by the
  sandbox; no database was contacted for this update.
- No OpenAI request, production database access, migration deployment, or
  feature-flag enablement occurred.

## Migrations

- `20261120140000_add_document_processing.sql`
- `20261120160000_add_requirement_candidates.sql`
- `20261120170000_require_exact_candidate_dates.sql`
- `20261206000000_add_ai_processing_consent.sql`
- `20261207000000_add_workspace_academic_assistant.sql` (owner reports
  applied in production; not independently verified)
- `20261207120000_add_academic_assistant_request_limits.sql` (new; pending
  deployment and database verification)

The new request-limit migration depends on `auth.users` and the authenticated
Supabase role; it does not change task, document, or workspace records. Do not
deploy it until an isolated preview contains exactly its authorized version.
No hosted schema, secrets, or production data were touched while preparing the
current hardening changes.

## Remaining steps before Phase 2 acceptance or deployment

1. The owner approved OpenAI subject to accurate disclosure and explicit
   student consent. Verify the actual provider terms, project controls,
   processing region, subprocessors, and any legal/privacy requirements.
   `store: false` is not proof of Zero Data Retention; the environment value
   is an operator declaration and cannot verify provider-side controls. The
   v2 interface varies disclosure by the deployment-declared retention mode:
   standard mode states content may appear in abuse-monitoring logs for up
   to 30 days, while ZDR/MAM modes state that provider approval and
   eligibility cannot be verified by the application. With no mode configured,
   the disabled assistant describes standard-mode handling only as a
   conditional future configuration.
2. Verify grant/revoke and fail-closed behavior in staging. Keep real documents
   and both AI flags disabled until safeguards are verified.
3. Apply the pending request-limit migration only after a read-only history
   check, backup/PITR confirmation, and an isolated preview listing exactly
   `20261207120000`. Obtain explicit deployment authorization before applying.
4. Assemble a reviewed synthetic/permissioned corpus; measure PDF/OCR/PPTX
   retrieval, citation, abstention, conflict, injection, and operational
   cost/latency behavior; agree on launch thresholds.
5. Complete production hosting, secrets, Auth/email, security, usability,
   backup/recovery, monitoring, rollback, and end-to-end verification.

See
[Academic Assistant production readiness](../deployment/ACADEMIC_ASSISTANT_PRODUCTION_READINESS.md)
for the configuration reference, owner gates, migration sequence, smoke tests,
and rollback approach.
