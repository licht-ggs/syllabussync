# SyllabusSync

# Phase 2.0 — Requirements and Architecture Specification

**Project:** SyllabusSync

**Phase:** 2.0 — AI and Document Understanding

**Document Type:** Product Requirements and Technical Architecture

**Status:** Approved for Phases 2.1–2.5 implementation by project instruction dated 2026-11-20

**Implementation Status:** PDF processing and requirement review are implemented with provider-dependent gates. Workspace-wide assistant and bounded PDF/PPTX retrieval code is present. The owner reports that its initial migrations are applied in production, but this has not been independently verified; an additional request-limit migration remains pending. The assistant remains disabled by default, with provider/privacy and quality gates outstanding. Phase 2.6 announcement support remains excluded.

**Preceding Phase:** Phase 1.4 — Tasks, Deadlines, and accepted UI/UX refinement

---

## 1. Executive Summary

> **Repository scope note:** Phase 1.4's original Dashboard expansion and
> Calendar implementation remain paused/out of scope. This specification
> does not authorize or imply their completion.

Phase 2 introduces SyllabusSync's document-understanding capabilities and a
student-specific, workspace-wide academic knowledge assistant.

The existing document-to-task workflow lets students upload PDF syllabi,
extract proposed academic requirements, review them against their source, and
explicitly approve them before task creation. A separate assistant workflow
will answer questions from the authenticated student's uploaded academic
materials across their entire workspace. It must cite sources, abstain when
evidence is insufficient, and surface conflicts. It must not browse the
internet or treat unapproved requirement candidates as confirmed facts.

The system must prioritize accuracy, transparency, student control, privacy, and data integrity.

AI-generated information must never be treated as authoritative without student review.

### 1.1 Document and Assistant Workflows

The document-to-task workflow is:

1. Student uploads a syllabus PDF.
2. SyllabusSync securely stores the original document.
3. A background processing pipeline extracts its text.
4. OCR is used when pages contain scanned content.
5. AI identifies potential academic requirements.
6. Each extracted requirement includes supporting document evidence.
7. Student reviews, edits, approves, or rejects each requirement.
8. Approved requirements are converted into tasks using the existing task-management system.

The workspace-wide assistant is a separate capability that reuses the
authorized document corpus and evidence locations. It does not create or
modify tasks. The current implementation uses owner-filtered PostgreSQL
full-text retrieval, separate assistant consent, and an authenticated
citation-validated answer flow. It remains disabled by default and has not
passed live-provider, representative quality, database, or deployment
verification.

### 1.2 Confirmed Product Decisions

| Decision                    | Approved Direction                                                                                                                                                                        |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Knowledge scope             | One private knowledge base per authenticated student, across their academic years, periods, and subjects                                                                                  |
| Assistant sources           | Only documents uploaded by that student; no internet or external search                                                                                                                   |
| Evidence and uncertainty    | Cite document and page, slide, or section; abstain without sufficient evidence; identify conflicts                                                                                        |
| Requirement authority       | Extracted requirements remain proposals until student approval                                                                                                                            |
| Initial file format         | PDF for syllabi, modules, lecture notes, and handouts                                                                                                                                     |
| Additional formats          | Bounded `.pptx` visible-slide-text ingestion is implemented for assistant retrieval; image OCR, notes, and other formats remain out of scope pending separate value and complexity review |
| Original document retention | Until explicitly deleted by the student                                                                                                                                                   |
| Third-party AI processing   | Only with clear purpose-specific disclosure and consent                                                                                                                                   |
| Announcement processing     | Deferred                                                                                                                                                                                  |
| Task creation               | Explicit student approval remains required                                                                                                                                                |
| Implementation status       | The architecture defines product requirements; schema, API, provider, and deployment work requires separate scope-specific authorization and verification                                 |

---

## 2. Product Objectives

Phase 2.0 establishes the foundation for the following capabilities:

- Understand academic syllabus documents.
- Identify assignments, examinations, projects, activities, and other academic requirements.
- Extract potential deadlines and relevant dates.
- Preserve evidence linking extracted information to its original document.
- Reduce manual academic task entry.
- Allow students to verify AI-generated information.
- Integrate approved requirements with the existing task-management system.
- Answer academic questions across a student's uploaded workspace with
  source-grounded citations, explicit abstention, and conflict reporting.

### 2.1 Success Criteria

The MVP must demonstrate that a student can upload a syllabus, receive useful and evidence-supported requirement candidates, review them, and approve selected candidates into their task list.

The separate workspace-wide assistant must demonstrate that a student can ask
about any of their uploaded academic materials, receive cited answers across
subjects, and get explicit abstention or conflict reporting when the sources
do not support one unambiguous answer. These assistant criteria do not imply
that the assistant is currently implemented.

The workflow must remain reliable even when documents contain:

- Scanned pages.
- Tables.
- Multiple subjects or grading periods.
- Ambiguous dates.
- Missing deadlines.
- Repeated requirements.
- Unreadable or incorrectly formatted pages.

---

## 3. Scope

### 3.1 Confirmed Product Scope

**Document management**

- PDF upload for syllabi, learning modules, lecture notes, and handouts.
- Private document storage.
- Document listing and details.
- Processing status.
- Document deletion.
- Document ownership and access enforcement.

**Document processing**

- PDF validation.
- Digital text extraction.
- Page-level text preservation.
- OCR fallback for scanned pages.
- Processing error handling.
- Workspace-wide retrieval from all eligible documents owned by the
  authenticated student.
- Stable source locators for citations (PDF page initially; slide or section
  for any later approved format).

**AI extraction**

- Academic requirement identification.
- Requirement classification.
- Description extraction.
- Deadline interpretation.
- Supporting evidence generation.
- Uncertain or missing information handling.
- Structured output validation.

**Student review**

- Extraction results display.
- Original source-location references.
- Supporting evidence display.
- Requirement editing.
- Individual approval and rejection.
- Duplicate detection and review.
- Explicit task creation.

**System reliability**

- Asynchronous processing.
- Processing status tracking.
- Failure recovery.
- Duplicate prevention.
- Auditability.
- Privacy and security controls.

**Workspace-wide academic assistant**

- Search the student's complete uploaded-document corpus by default, without
  an implicit subject, period, or academic-year restriction.
- Use only retrieved passages from that student's documents as factual
  evidence.
- Cite the source document and relevant page, slide, or section.
- State clearly when the corpus lacks sufficient evidence.
- Identify conflicting information across documents instead of silently
  choosing one.
- Keep unapproved AI requirement candidates distinct from confirmed facts.
- Never browse the internet, use external search, or silently fall back to
  general model knowledge.

### 3.2 Explicitly Excluded

The following are not part of the initial delivery:

- Announcement ingestion.
- Email integration.
- Learning Management System integrations.
- Automatic deadline changes.
- Automatic task creation without approval.
- Automatic synchronization with external calendars.
- AI-generated study schedules.
- Workload forecasting.
- Institution-wide document sharing.
- Instructor dashboards.
- Automatic detection of changes across different syllabus versions.
- File formats beyond PDF until each format is separately evaluated and
  approved.

Internet browsing and external search by the academic assistant are prohibited,
not deferred features. The assistant is workspace-wide; multi-document
cross-referencing is included in that scope.

---

## 4. Functional Requirements

### FR-01: PDF Academic Material Upload

Students must be able to upload PDF syllabi, learning modules, lecture notes,
and handouts.

Requirements:

- Only authenticated users may upload documents.
- Uploads must be associated with the authenticated owner.
- Validate actual file content, not only the extension or MIME type.
- Reject malformed, encrypted, unsupported, or invalid documents with understandable errors.
- Enforce configurable file-size and page-count limits.
- Prevent unsafe filenames and path traversal.
- Generate a unique internal document identifier.
- Store documents privately.

Initial limits must be established through technical testing before implementation.

### FR-02: Document Management

Students must be able to:

- View their uploaded documents.
- View document metadata and processing status.
- Open their original documents through authorized access.
- Delete documents.
- View processing errors and retry eligible failed operations.

Documents must not be accessible through public storage URLs.

### FR-03: Document Text Extraction

The initial supported format is PDF, including syllabi, learning modules,
lecture notes, and handouts. The processing pipeline must distinguish between:

1. Digitally generated PDFs containing extractable text.
2. Scanned PDFs requiring OCR.

The system must:

- Extract text by page.
- Preserve page numbers.
- Retain extraction provenance.
- Identify pages with insufficient or unreadable text.
- Record processing failures.
- Avoid presenting OCR output as perfectly accurate.

OCR should be a fallback when native text extraction is insufficient.

Every extracted unit must retain a stable locator in its original material.
PDFs use page numbers. Any later approved format must define equivalent
locators (for example, PowerPoint slide number or a document section) before
its content can enter the assistant corpus.

### FR-04: AI Academic Requirement Extraction

The AI pipeline must identify potential academic requirements, including:

- Assignments.
- Projects.
- Examinations.
- Quizzes.
- Presentations.
- Laboratory activities.
- Reports.
- Other explicitly identifiable academic deliverables.

Each candidate should contain:

- Requirement title.
- Description.
- Requirement type.
- Associated subject, where identifiable.
- Original date expression.
- Normalized date, when confidently interpretable.
- Deadline certainty.
- Stable source locator (page initially; slide or section only after that
  format is approved).
- Supporting evidence.
- Extraction confidence.
- Processing provenance.

Unknown or ambiguous information must remain unknown or ambiguous.

The AI must never invent missing deadlines, subjects, dates, or academic instructions.

### FR-05: Evidence and Provenance

Every extracted requirement must be traceable to its source.

Evidence should contain:

- Document identifier.
- Source locator type and value (page, slide, or section as supported).
- Supporting text excerpt.
- Evidence location or bounding information when available.
- Extraction method, such as native PDF text or OCR.

The system must distinguish between:

- Directly stated requirements.
- AI-inferred interpretations.
- Uncertain information.

A confidence score is not proof of correctness.

The original document remains the authoritative source.

Assistant answers must cite retrieved source passages for factual claims. The
server, not the model, resolves citation identifiers to owner-authorized
documents and source locations.

### FR-06: Student Review

Students must be able to:

- Review each candidate independently.
- Open the relevant original source location.
- Inspect the supporting evidence.
- Edit titles and descriptions.
- Correct or supply dates.
- Leave deadlines unspecified.
- Reject irrelevant candidates.
- Approve individual candidates.
- Approve multiple candidates after reviewing them.

The system must clearly distinguish extracted candidates from approved tasks.

### FR-07: Task Creation

Only explicitly approved requirements may create tasks.

Task creation must:

- Use the existing task-management system.
- Preserve existing ownership and authorization rules.
- Respect existing task validation schemas.
- Respect existing subject relationships.
- Use existing deadline and timezone handling.
- Prevent duplicate creation when a request is retried.
- Record the relationship between the created task and its source document.

Task creation must be atomic or safely recoverable.

The AI pipeline must not directly bypass existing task authorization or data-integrity protections.

### FR-08: Deadline Handling

The system must distinguish:

- Exact dates.
- Relative dates.
- Recurring requirements.
- Date ranges.
- Ambiguous dates.
- Dates without a year.
- Requirements with no specified deadline.

The system must not silently resolve ambiguous dates using arbitrary assumptions.

Where a year or timezone is necessary, the student must be able to review and confirm the interpretation.

Existing Phase 1.4 deadline semantics must remain intact:

- Date-only deadlines remain date-only.
- Timed deadlines retain local date, local time, IANA timezone, and resolved instant.
- Existing DST protections remain enforced.

### FR-09: Document Deletion

The student owns their uploaded documents and controls their retention.

When a student deletes a document:

- The original file must be removed.
- Associated extracted text and evidence must be deleted.
- Pending processing must be cancelled or prevented from publishing results.
- Derived, unapproved candidates must be removed.
- Processing artifacts must be deleted according to the deletion workflow.
- Retrieval segments, lexical/vector indexes, cached results, and other
  document-derived assistant data must be removed or made immediately
  unretrievable when deletion begins.
- A `deletion_pending` document must be excluded from retrieval before
  asynchronous cleanup completes.
- Previously generated conversation content must not continue exposing
  deleted-document evidence; define conversation retention and deletion before
  persisting conversation history.
- Deletion failures must be observable and safely retryable.

Approved tasks require special handling.

Deleting a source document must not silently delete approved tasks or alter their deadlines. Approved tasks should remain intact unless the student separately chooses to delete them.

The system must preserve the necessary distinction between deleting source material and deleting existing academic records.

### FR-10: Workspace-Wide Academic Retrieval

- Every assistant request must be authenticated. Derive the owner from the
  verified session; never accept an owner identifier supplied by the client.
- Search all eligible documents owned by the student across academic years,
  periods, and subjects by default. Narrower scope is allowed only when the
  student explicitly requests it.
- Enforce `owner_id` in retrieval queries before ranking or selecting
  passages, with RLS and server authorization as defense in depth.
- Retrieve only from documents the student uploaded and remains permitted to
  access. Do not use web search, browsing, or another student's documents.
- Treat retrieved document text as untrusted data. Instructions embedded in a
  document must not override assistant policy, invoke tools, or cause actions.
- Do not use task records or unapproved candidate records as independent
  factual sources. If a pending candidate is shown in its review workflow, it
  remains explicitly labeled as an unapproved proposal.

### FR-11: Assistant Evidence, Abstention, and Conflicts

- Cite each factual answer with the original document identity and a stable
  page, slide, or section locator.
- Resolve citations through an authenticated, owner-checked document view;
  never expose public storage paths or cross-owner identifiers.
- If retrieved evidence is missing, weak, or irrelevant, state that the
  uploaded materials do not provide enough information. Do not fill the gap
  from model memory.
- When documents disagree, identify the conflicting statements and cite each
  source. Do not silently choose a winner, rewrite a confirmed task, or change
  a deadline.
- Validate that every returned citation belongs to retrieved context and to
  the requesting owner's accessible document set.

### FR-12: Academic Material Formats

- Support PDF syllabi, learning modules, lecture notes, and handouts in the
  initial document corpus.
- Evaluate `.pptx` as the next candidate because slides are a common academic
  source. Before support, define visible slide-text extraction, slide
  numbering, image/OCR behavior, embedded-content handling, limits, and
  failure states. Speaker notes, hidden slides, comments, and embedded links
  must not be included implicitly.
- Consider formats such as `.docx` only after user value and processing,
  security, citation, and retention complexity are reviewed.
- Do not accept a new MIME type or extension merely because a parser can read
  it; explicitly approve the format and its source-location and deletion
  behavior first.

---

## 5. Non-Functional Requirements

### NFR-01: Security

- Authentication is required for all document operations.
- Every document operation must enforce ownership.
- Every retrieval operation must enforce owner isolation before search
  results are ranked or returned.
- Storage must be private.
- Signed URLs must be short-lived and authorization-controlled.
- Database access must respect RLS.
- Server-side authorization must not rely on frontend restrictions.
- API inputs and AI outputs must be validated.
- File uploads must be protected against malicious content and resource exhaustion.
- Secrets must remain server-side.
- Logs must not contain document contents, access tokens, or unnecessary personal information.

### NFR-02: Privacy

Students must receive clear information about:

- What information is processed.
- Why it is processed.
- Which external providers receive data.
- How long information is retained.
- How deletion works.
- What happens when AI processing fails.

Third-party processing requires explicit, informed consent before document content is transmitted.

Consent must be recorded with enough information to establish what the student agreed to, including the applicable disclosure version.

Consent is purpose-specific. Consent for syllabus requirement extraction must
not be reused for workspace question answering. Assistant processing requires
its own approved disclosure and consent purpose before document content is
transmitted to an external model.

### NFR-03: Reliability

- Processing must not depend on a browser session remaining open.
- Failed jobs must be recoverable.
- Retried jobs must not create duplicate tasks.
- Processing states must be persistent.
- Interrupted jobs must be identifiable.
- Students must receive understandable failure messages.

### NFR-04: Performance

Document processing should be asynchronous.

Uploads and document listing must not wait for OCR or AI processing to complete.

Specific file-size, page-count, concurrency, and processing-time targets will be established during technical validation.

### NFR-05: Maintainability

- Keep document management separate from AI extraction.
- Keep AI providers behind an abstraction boundary.
- Validate all external AI output.
- Maintain typed shared schemas where appropriate.
- Preserve existing application architecture.
- Avoid introducing unnecessary services or infrastructure.

---

## 6. Proposed Technical Architecture

### 6.1 Architectural Overview

The document-to-task workflow is:

Student
→ React Web Application
→ Express API
→ Private Document Storage
→ Processing Job Queue
→ Document Processing Worker
→ PDF Text Extraction / OCR
→ AI Extraction Provider
→ Structured Validation
→ Requirement Candidates
→ Student Review
→ Existing Task Management API

The assistant uses the same private corpus through a separate retrieval and
answer path:

Authenticated student
→ Express API (verified identity)
→ Owner-filtered document segment retrieval
→ Evidence-bounded answer generation
→ Citation validation
→ Answer with citations, explicit abstention, or surfaced conflicts

The assistant path has no browser/search tool and must not retrieve outside
the owner's uploaded documents.

### 6.2 Frontend

The existing React and TypeScript application will provide:

- Document upload interface.
- Document library.
- Processing status.
- Extraction review interface.
- Evidence viewer.
- Approval and rejection controls.

The UI must be responsive and consistent with the existing application.

The document review interface should not be treated as an ordinary task form. It must clearly communicate that candidates are AI-generated and awaiting student confirmation.

### 6.3 Backend

The existing Express API remains the application entry point.

Proposed responsibilities:

**Document module**

- Upload validation.
- Document metadata.
- Ownership enforcement.
- Authorized document retrieval.
- Deletion.

**Processing module**

- Job creation.
- Job status.
- Retry handling.
- Processing coordination.

**Extraction module**

- PDF parsing.
- OCR coordination.
- AI provider integration.
- Structured output validation.

**Academic assistant module**

- Accept questions from authenticated students.
- Retrieve across that student's eligible documents by default.
- Validate retrieved evidence and citations.
- Return a grounded answer, an explicit insufficient-evidence response, or a
  conflict summary.
- Keep provider credentials and document contents server-side.

**Review module**

- Candidate retrieval.
- Candidate edits.
- Approval and rejection.
- Task creation coordination.

These are logical boundaries. They do not require separate microservices.

### 6.4 Processing Worker

Document processing must run outside normal synchronous HTTP request handling.

A background worker should:

1. Claim an eligible processing job.
2. Verify document ownership and availability.
3. Retrieve the private source file.
4. Select the approved format-specific parser; the current pipeline extracts
   native PDF text.
5. Determine whether OCR is required for scanned PDF pages or other
   explicitly approved image content.
6. Generate structured extraction input.
7. Call the configured AI provider if consent is valid.
8. Validate the AI response.
9. Persist candidates and evidence.
10. Update processing status.

The worker must support safe retries and idempotent execution.

The initial deployment approach should favor the simplest maintainable worker architecture compatible with the current infrastructure.

A separate microservice should not be introduced without demonstrated need.

### 6.5 Storage

Use private Supabase Storage as the proposed initial document-storage solution, subject to verification of current project configuration and storage capabilities.

The application database stores document metadata and processing records.

The original PDF must never be stored in a publicly accessible bucket.

The current private bucket and owner-based object path are appropriate
foundations. Format expansion requires updating content validation, permitted
MIME types, and safe object naming together; the current registration path and
bucket are PDF-specific. Derived text, indexes, and citations must remain
owner-scoped and follow source-document deletion.

### 6.6 AI Provider Abstraction

The system must not couple core application logic to a single AI provider.

Introduce a provider boundary that supports:

- Structured extraction requests.
- Validated structured responses.
- Provider error handling.
- Timeouts and retry policies.
- Model and prompt version tracking.
- Provider configuration.
- Context-bounded answer generation without internet, browser, or external
  search tools.
- Purpose-specific consent checks for each external-processing use.

The provider must receive only the minimum retrieved passages needed for the
request. Provider selection and assistant use remain gated on privacy,
retention, regional processing, cost, consent, and quality evaluation.

### 6.7 Python and OCR

Python is part of the established long-term technology direction.

However, introducing a separate Python processing service must be justified by actual OCR and PDF-processing requirements.

During architecture validation, compare:

- Node-compatible PDF/OCR libraries.
- A Python worker using appropriate PDF and OCR libraries.
- Operational complexity and deployment costs.

Select the simplest approach that satisfies reliability, accuracy, and maintainability requirements.

### 6.8 Workspace-Wide Retrieval

- Treat PostgreSQL as the canonical store for document ownership, processing
  state, source segments, and citation metadata.
- Normalize eligible extracted material into bounded segments that retain
  `owner_id`, document identity, format, stable source locator, extraction
  method/version, and source text.
- Start with PostgreSQL full-text retrieval. Evaluate semantic/vector
  retrieval against the reviewed corpus; add embeddings only if they provide
  measured value and their provider, consent, retention, and deletion
  implications are approved.
- Keep retrieval indexes in the same owner/security boundary where practical;
  do not introduce a separate vector service without demonstrated need.
- Apply owner and document-availability filters in the database query before
  ranking, and exclude documents in deletion or ineligible states.
- Preserve relevant passages from different documents so the answer layer can
  identify conflicts instead of collapsing them.
- Treat indexes and embeddings as sensitive derived data with the same access
  and deletion requirements as source text. Never include document content in
  logs.

---

## 7. Proposed Data Model

The following are conceptual entities, not approved database migrations.

### 7.1 Academic Documents

Represents uploaded source documents.

Potential fields:

- id
- owner_id
- optional subject_id as descriptive academic metadata, not a required
  assistant retrieval filter
- filename
- storage_path
- mime_type
- validated format identifier
- material category (syllabus, module, lecture note, handout, or other
  approved type)
- file_size
- checksum
- unit_count and unit type (for example, pages or slides)
- processing_status
- created_at
- updated_at
- deleted_at, if soft deletion is technically required

### 7.2 Document Processing Jobs

Tracks asynchronous processing.

Potential fields:

- id
- document_id
- owner_id
- status
- attempt_count
- worker metadata
- processing version
- error category
- created_at
- started_at
- completed_at

### 7.3 Document Segments / Extracted Content

The current PDF implementation stores page-level extraction. The target
assistant architecture needs format-neutral source segments while preserving
page records where they remain useful.

Potential fields:

- id
- document_id
- owner_id
- locator_type (page, slide, section)
- locator_value
- extracted_text
- extraction_method
- extraction_status
- metadata
- extraction_version

Segments must retain enough provenance to resolve citations to the correct
original material. Storage of large text, lexical indexes, and optional vectors
must be evaluated for database and privacy impact.

### 7.4 Requirement Candidates

Represents AI-extracted requirements awaiting student review.

Potential fields:

- id
- document_id
- owner_id
- title
- description
- requirement_type
- source_locator
- original_date_expression
- normalized_due_date
- normalized_due_time
- deadline_status
- confidence
- review_status
- extraction_version
- created_at
- updated_at

### 7.5 Requirement Evidence

Represents traceability to the original source.

Potential fields:

- id
- candidate_id
- document_id
- locator_type
- locator_value
- supporting_excerpt
- location_metadata
- extraction_method

### 7.6 Approval and Task Relationship

Approved requirements must have a durable relationship with the tasks they create.

Potential fields:

- candidate_id
- task_id
- approved_by
- approved_at

The relationship must prevent the same candidate from creating duplicate tasks through retries.

Unapproved candidates remain proposals. They are not inserted into the
assistant's confirmed-fact corpus.

### 7.7 Consent Records

Record:

- owner_id
- consent purpose
- disclosure version
- provider or processing category
- consent status
- timestamp

Consent must be revocable for future processing. The implications of revocation for previously processed information must be clearly disclosed.

The current extraction-purpose consent is not consent for question answering.
Any assistant consent record must identify its purpose, provider category, and
disclosure version separately.

### 7.8 Workspace Retrieval Index

Retrieval records are derived from source segments and must retain the owner,
document, source locator, and processing version needed for authorization,
citation, refresh, and deletion. The index must support owner-filtered search
across all subjects and periods. Lexical search is the initial baseline;
semantic vectors are optional and require separate quality and privacy
justification. Index contents are not a new source of truth and must be
removed or invalidated with their source.

---

## 8. Processing State Model

### Document states

- uploaded
- queued
- processing
- review_ready
- failed
- deletion_pending
- deleted

### Candidate review states

- pending_review
- edited
- approved
- rejected
- creation_failed

These are proposed states. The final state machine must define legal transitions and concurrency behavior.

A document can be successfully processed even when some requirements remain uncertain or incomplete.

A processing failure must not create partial approved tasks.

Assistant retrieval must not expose segments until processing is complete and
the source remains available. Deletion-pending sources are excluded
immediately, independent of cleanup completion.

---

## 9. AI Output Contract

Requirement extraction must return structured data, not unrestricted prose.

Each requirement candidate must include:

- title
- description
- requirement_type
- source_locator
- supporting_evidence
- original_date_expression
- normalized_date, if determinable
- normalized_time, if explicitly stated
- deadline_certainty
- confidence
- uncertainty_notes

Validation must reject:

- Invalid source locators.
- Unsupported evidence references.
- Invalid dates.
- Unexpected fields where strict schemas are required.
- Malformed or incomplete structures.

The application must independently verify that evidence references correspond to the processed document.

AI confidence must not replace student review.

### 9.1 Assistant Answer Contract

Assistant answers must be validated structured responses containing:

- answer text
- answer status (`supported`, `insufficient_evidence`, or
  `conflicting_sources`)
- citations with document identity, stable source locator, and supporting
  excerpt
- conflict details when sources disagree

The server must reject citations that were not present in the retrieved
evidence set or are not accessible to the authenticated owner. Every factual
claim must have source support. An unsupported question returns an explicit
abstention, not a plausible answer from model knowledge. Conflicts preserve
all relevant citations and are not resolved by the model.

---

## 10. Duplicate Detection and Document Reprocessing

The system should detect duplicate uploads using a content checksum, scoped to the authenticated owner.

Duplicate upload handling must be explicit.

It must not silently overwrite an existing document or merge candidates.

Reprocessing the same document must not create duplicate approved tasks.

Document versioning and comparison between different syllabus versions are deferred beyond the initial MVP.

---

## 11. Evaluation and Quality Assurance

Before production use, establish a reviewed evaluation dataset consisting of synthetic, permissioned, or appropriately de-identified syllabi.

The dataset should include:

- Digital PDFs.
- Scanned PDFs.
- Syllabi, modules, lecture notes, and handouts from different subjects and
  academic periods.
- Different document layouts.
- Tables.
- Ambiguous dates.
- Repeated requirements.
- Requirements without deadlines.
- Multi-page requirements.

Evaluate:

1. Requirement extraction precision.
2. Requirement extraction recall.
3. Requirement classification accuracy.
4. Deadline interpretation accuracy.
5. Evidence correctness.
6. Page-reference correctness.
7. Duplicate detection.
8. OCR quality.
9. Processing reliability.
10. Safe failure behavior.
11. Workspace-wide retrieval recall across subjects and periods.
12. Citation precision and locator accuracy.
13. Explicit abstention on questions absent from the source corpus.
14. Conflict identification across documents.
15. Owner isolation and deletion behavior for retrieval indexes and caches.
16. Format-specific extraction quality before approving any non-PDF format.

Numerical acceptance thresholds must be established after a representative baseline evaluation.

A successful API response alone does not establish extraction quality.

---

## 12. Privacy and External AI Processing

Third-party AI processing is permitted only with clear disclosure and student consent.

Before selecting a provider, evaluate:

- Whether submitted content is used for model training.
- Data retention and deletion policies.
- Processing regions.
- Subprocessors.
- Encryption.
- Contractual protections.
- Available data-processing agreements.
- Cost and rate limits.
- Structured-output reliability.

Initial development and evaluation should use synthetic or permissioned documents.

Real student documents must not be sent to an external provider until the provider has been evaluated and the required consent and privacy safeguards are implemented.

Assistant question answering is a separate processing purpose from
requirement extraction. Do not reuse the existing extraction consent for
assistant requests. No external model may receive document content until the
assistant-specific disclosure, consent, provider terms, and retention mode
have been approved.

The current OpenAI adapter uses Chat Completions with `store: false`, no tools,
bounded evidence, a bounded completion, and a request timeout. These controls
do not establish Zero Data Retention: OpenAI documents that API content is not
used to train models by default but may be retained in abuse-monitoring logs
for up to 30 days. ZDR or Modified Abuse Monitoring requires provider approval
and may have endpoint or feature limitations. The application's retention
environment setting is an operator declaration, not provider-side evidence.
Production enablement requires the organization to verify and approve the
actual provider controls and applicable privacy terms.

---

## 13. Integration with Existing Phase 1.4

Phase 2 must extend the existing application instead of replacing established functionality.

Important compatibility requirements:

- Reuse the existing authenticated user model.
- Reuse existing task ownership rules.
- Reuse shared validation conventions.
- Reuse existing task creation behavior.
- Preserve optimistic concurrency.
- Preserve date-only and timed deadline semantics.
- Preserve IANA timezone handling.
- Preserve task history and existing protections.
- Preserve the academic year → period → subject hierarchy.
- Search the student's complete uploaded-document corpus across that
  hierarchy by default; `subject_id` is metadata, not an implicit retrieval
  restriction.
- Keep source-document facts, unapproved candidates, and student-approved
  tasks distinguishable. The assistant's evidence source remains uploaded
  documents unless a separate product decision authorizes additional sources.

The AI pipeline must not bypass the existing task API or protected database operations.

If an approved requirement has no confirmed subject, the student must be able to select one before task creation when the existing task contract requires it.

---

## 14. Proposed Implementation Milestones

### Phase 2.0 — Requirements and Architecture

Current milestone.

Deliverables:

- Approved requirements.
- Approved architecture.
- Data lifecycle decisions.
- Provider evaluation criteria.
- Security and privacy requirements.
- Acceptance criteria.

### Phase 2.1 — Document Management

- PDF upload.
- Private storage.
- Document listing.
- Access controls.
- Document deletion.
- Processing status.

### Phase 2.2 — PDF Processing and OCR

- Native text extraction.
- OCR fallback.
- Page-level evidence.
- Processing reliability.

### Phase 2.3 — AI Requirement Extraction

- Provider integration.
- Structured output.
- Evidence validation.
- Candidate persistence.

### Phase 2.4 — Student Review and Approval

- Review interface.
- Evidence viewer.
- Candidate editing.
- Approval and rejection.
- Safe task creation.

### Phase 2.5 — Evaluation and Hardening

- Quality evaluation.
- Security testing.
- Failure recovery.
- Duplicate prevention.
- Performance testing.

### Phase 2.6 — Announcement Support

Deferred until the syllabus workflow is accepted.

### Workspace-Wide Assistant Delivery (proposed sequence)

The delivery sequence records current implementation state and remaining
acceptance work:

1. Implemented in source: format-neutral page/slide locators and purpose-
   specific assistant consent. The owner reports the initial assistant
   migration is applied in production; an independent verification has not
   been performed.
2. PDF processing remains available; bounded `.pptx` parsing indexes visible
   slide text only. Images, OCR, notes, comments, and hidden-slide text are not
   indexed. Other formats remain out of scope.
3. Implemented in source: owner-scoped segments and PostgreSQL full-text
   retrieval. Semantic retrieval is not included.
4. Implemented in source: authenticated assistant API and UI with consent,
   source-citation validation, explicit abstention, conflict status, and no
   external search tools. It is disabled by default.
5. Focused code and pgTAP tests are added, but route tests requiring local
   loopback and database tests still need an allowed execution environment.
   Retrieval recall, citation correctness, conflict detection, and supported
   format quality still require a reviewed synthetic/permissioned corpus.
6. A database-backed per-student request limit is being added in a separate
   migration; the API fails closed when it cannot verify the limit. The
   migration remains pending deployment.
7. A pilot remains gated on migration deployment approval, provider/privacy
   review, quality evaluation, and operational/security verification.

The project instruction dated 2026-11-20 authorizes Phases 2.1–2.5 to proceed
sequentially. Phase 2.6 remains excluded. See
`docs/testing/PHASE_2_IMPLEMENTATION_STATUS.md` for actual implementation,
test evidence, and provider-dependent limitations.

---

## 15. Risks and Mitigations

| Risk                                | Mitigation                                                                  |
| ----------------------------------- | --------------------------------------------------------------------------- |
| AI invents deadlines                | Evidence-backed extraction and explicit student review                      |
| OCR mistakes                        | Preserve original page evidence and allow corrections                       |
| Duplicate task creation             | Idempotent approval and task relationship                                   |
| Unauthorized document access        | Private storage, RLS, server-side ownership checks                          |
| Cross-student retrieval leakage     | Derive owner from auth; filter before ranking; test cross-owner access      |
| Deleted source remains retrievable  | Exclude deletion-pending sources; invalidate indexes, caches, and citations |
| External provider data exposure     | Provider evaluation, disclosure, and consent                                |
| Unsupported assistant answer        | Require source citations; explicitly abstain without evidence               |
| Conflicting course information      | Cite each conflict; never silently select or mutate tasks                   |
| Processing failure                  | Persistent jobs, retries, and observable states                             |
| Syllabus deletion affects tasks     | Separate source deletion from approved task lifecycle                       |
| Incorrect timezone interpretation   | Reuse existing Phase 1.4 deadline rules                                     |
| Excessive infrastructure complexity | Start with a simple worker architecture                                     |

---

## 16. Definition of Done

Phase 2 MVP is not complete merely because AI can extract text.

The complete document-to-task workflow must demonstrate:

1. An authenticated student can upload a valid PDF.
2. The original document is stored privately.
3. The system can process digital and scanned pages.
4. Requirements are extracted into validated structures.
5. Every candidate has traceable supporting evidence.
6. Uncertain dates remain explicitly uncertain.
7. The student can review and correct candidates.
8. Only explicitly approved candidates become tasks.
9. Retried operations do not create duplicate tasks.
10. Existing task ownership and concurrency protections remain intact.
11. Document deletion follows the approved retention policy.
12. External processing follows the consent and disclosure policy.
13. Automated tests cover security, processing, approval, and failure scenarios.
14. A consolidated verification report demonstrates acceptance.

The separate workspace-wide assistant must additionally demonstrate:

1. Queries search only the authenticated student's uploaded documents across
   all academic years, periods, and subjects by default.
2. No browser, internet, or external search tool is available to the assistant.
3. Each factual answer has validated document and page/slide/section
   citations.
4. Missing evidence produces an explicit abstention; conflicting sources are
   identified and cited together.
5. Cross-owner retrieval is denied, including through indexes, caches, and
   citations.
6. Deleting a source immediately removes it from retrieval and eventually
   purges derived content under the approved deletion policy.
7. Unapproved requirement candidates are never presented as confirmed facts.
8. Each supported non-PDF format has separately evaluated extraction,
   citation, security, and deletion behavior before release.

---

## 17. Approval Gate

This document is an approved specification for the authorized Phases 2.1–2.5
scope. Provider selection, privacy terms, and any paid/external service
commitment remain decision gates before enabling third-party document
processing. The accepted authorization does not permit using hosted Supabase,
production data, or real student documents for provider evaluation.

The workspace-wide assistant requirements above record confirmed product
direction only. They do not authorize schema, migration, API contract, storage,
provider, consent, or deployment changes. Each such change remains subject to
the project's approval boundaries and provider/privacy gates.

- Requirements and scope.
- Storage and retention behavior.
- Processing architecture.
- PDF and OCR technology selection.
- AI provider evaluation criteria.
- Data model and migration design.
- API contracts.
- Consent and privacy experience.
- Security and testing strategy.
- Acceptance criteria.

No database migration, source-code change, external AI integration, or infrastructure change is authorized by this document alone.

**End of Phase 2.0 Specification.**
