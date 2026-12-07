create table public.academic_ai_processing_consents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  purpose text not null,
  provider_category text not null,
  disclosure_version text not null,
  consent_status text not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  constraint academic_ai_processing_consents_purpose_check
    check (purpose = 'syllabus_requirement_extraction'),
  constraint academic_ai_processing_consents_provider_check
    check (provider_category = 'openai'),
  constraint academic_ai_processing_consents_status_check
    check (consent_status in ('granted', 'revoked')),
  constraint academic_ai_processing_consents_version_check
    check (char_length(public.trim_unicode_whitespace(disclosure_version)) between 1 and 120),
  constraint academic_ai_processing_consents_revocation_check
    check (
      (consent_status = 'granted' and revoked_at is null)
      or (consent_status = 'revoked' and revoked_at is not null)
    )
);

create index academic_ai_processing_consents_owner_latest_idx
  on public.academic_ai_processing_consents (owner_id, purpose, provider_category, created_at desc, id desc);

alter table public.academic_ai_processing_consents enable row level security;

revoke all on table public.academic_ai_processing_consents
  from public, anon, authenticated;
grant select on table public.academic_ai_processing_consents
  to authenticated;
grant all on table public.academic_ai_processing_consents
  to service_role;

create policy "AI processing consent records are readable by their owner"
  on public.academic_ai_processing_consents
  for select to authenticated
  using ((select auth.uid()) = owner_id);

create function public.record_academic_ai_processing_consent(
  p_disclosure_version text,
  p_provider_category text,
  p_consent_status text
)
returns public.academic_ai_processing_consents
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner_id uuid := auth.uid();
  result public.academic_ai_processing_consents;
begin
  if v_owner_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_provider_category <> 'openai' then
    raise exception 'Unsupported AI provider' using errcode = '22023';
  end if;
  if p_consent_status not in ('granted', 'revoked') then
    raise exception 'Invalid consent status' using errcode = '22023';
  end if;
  if char_length(public.trim_unicode_whitespace(coalesce(p_disclosure_version, ''))) not between 1 and 120 then
    raise exception 'Invalid disclosure version' using errcode = '22023';
  end if;

  insert into public.academic_ai_processing_consents (
    owner_id,
    purpose,
    provider_category,
    disclosure_version,
    consent_status,
    revoked_at
  ) values (
    v_owner_id,
    'syllabus_requirement_extraction',
    p_provider_category,
    public.trim_unicode_whitespace(p_disclosure_version),
    p_consent_status,
    case when p_consent_status = 'revoked' then now() else null end
  )
  returning * into result;

  return result;
end;
$$;

revoke all on function public.record_academic_ai_processing_consent(text, text, text)
  from public, anon, authenticated;
grant execute on function public.record_academic_ai_processing_consent(text, text, text)
  to authenticated;

alter table public.academic_document_processing_jobs
  drop constraint academic_document_processing_jobs_error_check;

alter table public.academic_document_processing_jobs
  add constraint academic_document_processing_jobs_error_check
    check (error_code is null or error_code in (
      'source_unavailable', 'invalid_pdf', 'page_limit_exceeded',
      'render_failed', 'ocr_failed', 'partial_page_failure',
      'provider_unavailable', 'provider_output_invalid', 'provider_timeout',
      'consent_required', 'worker_error'
    ));

alter table public.academic_document_processing_jobs
  drop constraint if exists academic_document_processing_jobs_status_check;

alter table public.academic_document_processing_jobs
  add constraint academic_document_processing_jobs_status_check
    check (status in ('queued', 'processing', 'completed', 'failed'));

create or replace function public.complete_academic_document_processing(
  p_job_id uuid,
  p_success boolean,
  p_error_code text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  job_row public.academic_document_processing_jobs;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Worker authorization required' using errcode = '42501';
  end if;
  if p_error_code is not null and p_error_code not in (
    'source_unavailable', 'invalid_pdf', 'page_limit_exceeded',
    'render_failed', 'ocr_failed', 'partial_page_failure',
    'provider_unavailable', 'provider_output_invalid', 'provider_timeout',
    'consent_required', 'worker_error'
  ) then
    raise exception 'Invalid processing error code' using errcode = '22023';
  end if;

  update public.academic_document_processing_jobs
    set status = case when p_success then 'completed' else 'failed' end,
        progress_percent = case when p_success then 100 else progress_percent end,
        error_code = p_error_code,
        completed_at = now(),
        updated_at = now()
    where id = p_job_id and status = 'processing'
    returning * into job_row;
  if not found then
    raise exception 'Processing job is unavailable' using errcode = 'P0002';
  end if;

  update public.academic_documents
    set processing_status = case when p_success then 'text_extracted' else 'processing_failed' end,
        updated_at = now()
    where id = job_row.document_id and owner_id = job_row.owner_id
      and processing_status = 'processing';
  if not found then
    raise exception 'Document is unavailable' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.complete_academic_document_processing(uuid, boolean, text)
  from public, anon, authenticated;
grant execute on function public.complete_academic_document_processing(uuid, boolean, text)
  to service_role;

create function public.save_academic_document_requirement_candidates(
  p_job_id uuid,
  p_provider text,
  p_model text,
  p_candidates jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  job_row public.academic_document_processing_jobs;
  candidate_count integer;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Worker authorization required' using errcode = '42501';
  end if;
  if jsonb_typeof(p_candidates) <> 'array' then
    raise exception 'Invalid candidate results' using errcode = '22023';
  end if;
  if char_length(public.trim_unicode_whitespace(coalesce(p_provider, ''))) not between 1 and 80
    or char_length(public.trim_unicode_whitespace(coalesce(p_model, ''))) not between 1 and 120 then
    raise exception 'Invalid provider metadata' using errcode = '22023';
  end if;

  select j.* into job_row
    from public.academic_document_processing_jobs as j
    join public.academic_documents as d
      on d.id = j.document_id
     and d.owner_id = j.owner_id
    where j.id = p_job_id
      and j.status = 'processing'
      and d.processing_status = 'processing'
    for update of j, d;
  if not found then
    raise exception 'Processing job is unavailable' using errcode = 'P0002';
  end if;

  select count(*) into candidate_count
  from jsonb_array_elements(p_candidates);
  if candidate_count > 100 then
    raise exception 'Too many candidate results' using errcode = '22023';
  end if;

  delete from public.academic_requirement_candidates
    where document_id = job_row.document_id
      and owner_id = job_row.owner_id
      and created_task_id is null
      and review_status in ('pending_review', 'edited', 'rejected');

  insert into public.academic_requirement_candidates (
    document_id, owner_id, subject_id, title, description, category,
    source_page, evidence_excerpt, original_date_expression,
    normalized_due_date, normalized_due_time, deadline_certainty,
    confidence, ambiguity_notes, review_status,
    extraction_provider, extraction_model
  )
  select
    job_row.document_id,
    job_row.owner_id,
    d.subject_id,
    candidate.title,
    candidate.description,
    candidate.category,
    candidate.source_page,
    candidate.evidence_excerpt,
    candidate.original_date_expression,
    candidate.normalized_due_date,
    candidate.normalized_due_time,
    candidate.deadline_certainty,
    candidate.confidence,
    coalesce(
      array(
        select public.trim_unicode_whitespace(note.value)
        from jsonb_array_elements_text(candidate.ambiguity_notes) as note(value)
      ),
      '{}'
    ),
    'pending_review',
    public.trim_unicode_whitespace(p_provider),
    public.trim_unicode_whitespace(p_model)
  from public.academic_documents as d
  cross join lateral jsonb_to_recordset(p_candidates) as candidate(
    title text,
    description text,
    category text,
    source_page integer,
    evidence_excerpt text,
    original_date_expression text,
    normalized_due_date date,
    normalized_due_time time,
    deadline_certainty text,
    confidence numeric,
    ambiguity_notes jsonb
  )
  where d.id = job_row.document_id
    and d.owner_id = job_row.owner_id;
end;
$$;

revoke all on function public.save_academic_document_requirement_candidates(uuid, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.save_academic_document_requirement_candidates(uuid, text, text, jsonb)
  to service_role;
