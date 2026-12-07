# Academic Assistant Production Readiness

## Status and scope

**Verdict: BLOCKED BY CONFIGURATION, A PENDING MIGRATION, AND QUALITY VERIFICATION.**

This guide documents the implementation and a future deployment sequence. No
hosted database, production secret, provider project, or production feature flag
was accessed or changed while preparing it. No provider request was made.

The owner reports that production has these migrations applied:

- `20261120100000`
- `20261120140000`
- `20261120160000`
- `20261120170000`
- `20261206000000`
- `20261207000000`

This history was not independently verified. Do not edit or recreate those
migrations. The new
[`20261207120000_add_academic_assistant_request_limits.sql`](../../supabase/migrations/20261207120000_add_academic_assistant_request_limits.sql)
is pending and must be applied before deploying the API code that requires its
RPC. Do not deploy until the migration preview contains exactly the authorized
pending migration(s).

## Implemented safeguards

- **Workspace retrieval:** PostgreSQL full-text search is owner-scoped using
  the authenticated user's token and searches across the user's years,
  periods, and subjects. It does not use internet or external search.
- **Evidence:** PDF page and visible PPTX slide segments can be retrieved.
  The API limits provider input to at most eight excerpts of 1,200 Unicode
  characters each. Citations are accepted only for excerpts actually sent to
  the provider and resolve to the original document and page/slide location.
- **Grounding:** The provider receives no tools. Its developer instructions
  treat uploaded content as untrusted data, require evidence-backed claims,
  and direct it to abstain or report conflicts. The API validates the response
  shape, citation IDs, and cross-document citations for conflict responses.
  These controls reduce prompt-injection and unsupported-answer risk; they do
  not replace quality evaluation.
- **Consent:** Assistant consent is distinct from extraction consent and
  records purpose, provider, disclosure version, grant/revocation state, and
  timestamps. The default disclosure is now
  `syllabussync-assistant-v2`; older consent does not satisfy it. The API
  checks active consent before retrieval and checks it again immediately
  before a provider request. Revocation blocks subsequent requests; a request
  already sent cannot be recalled.
- **Provider controls:** The OpenAI adapter uses HTTPS, Chat Completions,
  `store: false`, strict structured output, no tools, a 1,000-token completion
  limit, and a 45-second timeout. It retries at most once for a transient
  `429` or `5xx` response when the retry delay is bounded. It does not retry
  authentication errors or timeouts. API responses and logs do not include
  the provider key or raw provider response.
- **Abuse/cost limit:** The new migration provides a database-backed limit of
  five queries per authenticated user per minute and 50 per UTC day. It stores
  only one rolling counter row per user, not question text or document content.
  The API fails closed if it cannot verify the limit. The limit is shared
  across API instances; it is not a substitute for provider project budgets.
- **Deletion:** The existing document-segment foreign key cascade removes
  searchable segments when the source document is deleted. This does not delete
  already-approved tasks created from that document.

## Supported materials and known gaps

- PDF: text extraction and page locators are supported; scanned-PDF OCR is
  available in the existing worker. OCR and retrieval quality still need
  representative evaluation.
- PPTX: visible slide text and slide locators are supported. Images, OCR of
  slide images, notes, comments, and hidden-slide text are not indexed.
- DOCX and other formats are not supported. Do not expand formats without
  evaluating extraction value, security, citations, and deletion behavior.
- Retrieval is lexical PostgreSQL full-text search, not semantic/vector
  retrieval. Synonyms and weakly matching wording may produce misses.
- Conflict status is produced by the model and validated for citations from at
  least two documents; correctness is not guaranteed without evaluation.
- No real OpenAI request or production quality assessment has been performed.

## Approval and remaining release gates

The owner approved OpenAI for the Academic Assistant subject to accurate
privacy disclosure and explicit student consent. The interface implements the
v2 disclosure and requires per-student consent. The disclosure follows the
deployment-declared retention mode: `standard` explains that content may be
retained in abuse-monitoring logs for up to 30 days; `zdr` and
`modified_abuse_monitoring` identify the declared mode and warn that provider
approval, eligibility, and feature-specific limitations or exceptions cannot
be verified by the application. If no mode is configured, the assistant is
disabled and the disclosure explains the standard-mode retention that would
apply if later enabled with that mode. This does not claim provider-side ZDR
or Modified Abuse Monitoring approval. OpenAI states API data is not used for
model training by default; `store: false` does not itself remove
abuse-monitoring retention.

1. **Provider/privacy verification:** Confirm the actual OpenAI organization/
   project settings, terms/DPA, processing region, subprocessors, and any
   applicable legal/privacy requirements. ZDR and Modified Abuse Monitoring
   require provider approval and may have endpoint/feature limitations.
   `store: false` is not proof of ZDR. The application's
   `OPENAI_DATA_RETENTION_MODE` is an operator declaration only; it cannot
   verify provider settings. See OpenAI's [API data controls](https://platform.openai.com/docs/guides/your-data)
   and [Chat Completions API](https://platform.openai.com/docs/api-reference/chat/create).
2. **Quality approval:** Evaluate representative synthetic or permissioned
   PDF and PPTX materials for retrieval recall, citation correctness,
   abstention, conflicting information, prompt injection, and OCR quality.
   Define launch thresholds and review the results.
3. **Operations approval:** Set provider project budgets/limits, monitoring,
   alerting, backup/PITR, and incident/rollback owners. The per-user limits
   above do not bound aggregate spend.

Until these approvals are complete, keep both `AI_ASSISTANT_ENABLED=false` and
`AI_EXTRACTION_ENABLED=false`. The API key may be provisioned as a server
secret without enabling either feature, but it is not required for a disabled
assistant.

## Environment configuration

Set secrets only in the API/worker secret manager, never in the browser or a
`VITE_` variable.

| Variable                          | Purpose                                   | Safe initial value / rule                                                                                                              |
| --------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `AI_ASSISTANT_ENABLED`            | Enables question processing               | `false`; enable only after all gates below                                                                                             |
| `AI_ASSISTANT_DISCLOSURE_VERSION` | Consent version checked on every request  | `syllabussync-assistant-v2`; change when disclosure changes                                                                            |
| `OPENAI_API_KEY`                  | Server-side OpenAI credential             | Secret; never log or expose                                                                                                            |
| `OPENAI_MODEL`                    | Chat Completions model                    | `gpt-4.1-mini` default; confirm structured-output support                                                                              |
| `OPENAI_BASE_URL`                 | OpenAI API base URL                       | `https://api.openai.com/v1`; must use HTTPS and contain no credentials/query/fragment                                                  |
| `OPENAI_DATA_RETENTION_MODE`      | Operator declaration of provider handling | `none` disables processing; `standard` uses disclosed defaults; `zdr`/`modified_abuse_monitoring` only when actually enabled by OpenAI |
| `AI_EXTRACTION_ENABLED`           | Enables external requirement extraction   | `false`; separate consent and approval gate                                                                                            |
| `SUPABASE_SERVICE_ROLE_KEY`       | Trusted document worker only              | Server-only secret; never use for student API requests or in the browser                                                               |

`SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` remain the API's public
configuration for user-token/RLS-scoped requests. The retention-mode setting
does not enable a provider control by itself. The API configuration accepts
only OpenAI's HTTPS API base URL; do not point this adapter at an
OpenAI-compatible or other third-party endpoint.

## Deployment sequence (not executed)

Do not run these steps until the owner has approved the production deployment
and exact migration list.

1. **Check the remote ledger read-only** with the approved Supabase CLI and
   confirm the reported migrations and all prerequisite document/workspace
   migrations. Confirm backup/PITR is available and record the deployment
   point. Do not infer migration state from repository files alone.
2. **Prepare an isolated work directory** containing only the reviewed,
   unapplied `20261207120000_add_academic_assistant_request_limits.sql`.
   Do not use the repository's full pending migration directory: the CLI does
   not provide an individual-version selector, and other pending migrations
   must remain excluded.
3. **Preview from that same isolated directory** using the approved CLI's
   remote dry-run (for example, `supabase db push --dry-run` with the isolated
   project configuration). Proceed only if the preview lists exactly
   `20261207120000` and no other version. If credentials, connection, or
   migration history differ, stop. Do not use manual SQL, migration repair,
   or a broader push as a fallback.
4. **After separate explicit deployment authorization**, apply from the same
   isolated directory and immediately read back migration history. Confirm
   exactly that version was recorded and no excluded migration was applied.
   This guide does not authorize or perform that action.
5. **Deploy application/API code with flags still false.** Verify health,
   assistant status, owner-scoped consent status, and that no provider call
   can occur while disabled. Run the synthetic/staging checks below.
6. **After provider/privacy verification, quality, and operations sign-off,**
   configure the server secrets and actual approved retention mode. Keep
   extraction disabled unless its separate gates are also approved. Enable
   assistant processing only as a distinct owner-approved release step; each
   student must then grant the current assistant consent.

### Isolated migration commands (run only after owner approval)

From a clean temporary directory containing only `supabase/config.toml` and `supabase/migrations/20261207120000_add_academic_assistant_request_limits.sql`:

```sh
# 1. Inspect remote ledger read-only
supabase migration list --linked

# 2. Preview pending migrations from the isolated directory (must list ONLY 20261207120000)
supabase db push --dry-run

# 3. After explicit owner approval, apply and verify
supabase db push
supabase migration list --linked
```

### Secure OpenAI configuration (Academic Assistant only)

- Create a dedicated OpenAI project for SyllabusSync Academic Assistant with a strict monthly hard spend limit and usage alerts.
- Store `OPENAI_API_KEY` only in the API server secret manager (never in `apps/web`, `.env*` committed files, or `VITE_*` variables).
- Set `OPENAI_BASE_URL=https://api.openai.com/v1`, `OPENAI_MODEL=gpt-4.1-mini`, and `AI_ASSISTANT_DISCLOSURE_VERSION=syllabussync-assistant-v2`.
- Set `OPENAI_DATA_RETENTION_MODE` to `standard` (or `zdr` / `modified_abuse_monitoring` only if formally approved on the OpenAI organization/project).
- Keep `AI_EXTRACTION_ENABLED=false` (out of scope; do not enable).
- Deploy first with `AI_ASSISTANT_ENABLED=false`, verify `/api/health` and `/api/academic-assistant/status`, then flip `AI_ASSISTANT_ENABLED=true` as a separate owner-approved step.

## Verification checklist

Run first in an isolated staging environment using synthetic/permissioned
documents and a test student:

- [ ] `GET /api/health` returns process health; do not treat it as a database check.
- [ ] Assistant status does not return keys or provider secrets.
- [ ] Without current v2 consent, a query is rejected before retrieval/provider call.
- [ ] Grant and revoke are recorded for
      `workspace_academic_question_answering`; extraction consent alone is
      insufficient.
- [ ] Retrieval spans multiple years, periods, and subjects for one owner and
      cannot return another owner's document.
- [ ] PDF pages and PPTX slides produce citations that match stored segment
      locators and excerpts.
- [ ] Unsupported questions abstain; conflicting sources cite at least two
      distinct documents.
- [ ] Prompt-injection text in an uploaded excerpt is treated as data and
      cannot enable external search or override grounding instructions.
- [ ] Provider timeout, 401, 429, 5xx, malformed output, and invalid citations
      fail without exposing secrets or unverified answers.
- [ ] The database-backed limits allow five requests/minute and 50/day per
      user, return a retry delay, and fail closed if the RPC is unavailable.
- [ ] Deleting a source removes its segments from search; already-approved
      tasks remain.
- [ ] Existing profile, workspace, task, and document records remain intact.

Only after explicit production approval, perform a low-volume production
smoke test with a dedicated test account and a permissioned document. Confirm
Mail/SMTP is not relevant to assistant processing; do not use a real student's
private academic document for tests. Verify the same limits, consent,
citations, and deletion behavior, then remove the test document and verify its
derived segments are gone.

```sh
# Replace <API_ORIGIN> and <TEST_USER_JWT> with the production API origin and a dedicated test student's access token.

# 1. Process health & assistant status (confirm no secrets, enabled=true, extraction untouched)
curl -fsS "<API_ORIGIN>/api/health"
curl -fsS -H "Authorization: Bearer <TEST_USER_JWT>" "<API_ORIGIN>/api/academic-assistant/status"

# 2. Verify query is blocked (409) before granting v2 consent
curl -i -sS -X POST "<API_ORIGIN>/api/academic-assistant/query" \
  -H "Authorization: Bearer <TEST_USER_JWT>" -H "Content-Type: application/json" \
  -d '{"question":"When is the midterm?"}'

# 3. Grant v2 consent, query against an uploaded permissioned synthetic PDF/PPTX, and verify citations
curl -fsS -X POST "<API_ORIGIN>/api/academic-assistant/consent" \
  -H "Authorization: Bearer <TEST_USER_JWT>" -H "Content-Type: application/json" \
  -d '{"consent_status":"granted"}'
curl -fsS -X POST "<API_ORIGIN>/api/academic-assistant/query" \
  -H "Authorization: Bearer <TEST_USER_JWT>" -H "Content-Type: application/json" \
  -d '{"question":"When is the midterm?"}'

# 4. Verify rate limit (6th request within 1 minute returns 429 with Retry-After)
# 5. Revoke consent and confirm subsequent queries return 409
curl -fsS -X POST "<API_ORIGIN>/api/academic-assistant/consent" \
  -H "Authorization: Bearer <TEST_USER_JWT>" -H "Content-Type: application/json" \
  -d '{"consent_status":"revoked"}'
curl -i -sS -X POST "<API_ORIGIN>/api/academic-assistant/query" \
  -H "Authorization: Bearer <TEST_USER_JWT>" -H "Content-Type: application/json" \
  -d '{"question":"When is the midterm?"}'
```

After the smoke test, delete the synthetic test document via `DELETE /api/documents/<DOC_ID>` (or the Documents UI) and confirm it no longer appears in assistant answers.

## Rollback and impact

- **Application rollback:** Set `AI_ASSISTANT_ENABLED=false` first, then roll
  back the API deployment. This stops new provider requests without touching
  academic documents, tasks, or database records.
- **Migration rollback:** The migration adds only a per-user counter table and
  a restricted RPC; it does not change academic records. Prefer leaving these
  unused objects in place during an application rollback. If the schema itself
  must be removed, use a separately reviewed forward migration after confirming
  no deployed code uses it. Do not use migration repair or ad hoc production
  SQL.
- **Data:** The table holds at most one row per account with counters and
  window timestamps; account deletion cascades that row. It contains no
  question text, source excerpt, or document content. No existing student
  academic data is changed by this migration.
