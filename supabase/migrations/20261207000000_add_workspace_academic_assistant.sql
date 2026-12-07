alter table public.academic_documents
  add column unit_type text not null default 'page',
  add column unit_count integer;

update public.academic_documents
  set unit_count = page_count;

alter table public.academic_documents
  alter column unit_count set not null,
  add constraint academic_documents_unit_type_check
    check (unit_type in ('page', 'slide')),
  add constraint academic_documents_unit_count_check
    check (unit_count between 1 and 200),
  add constraint academic_documents_unit_consistency_check
    check (
      page_count = unit_count
      and (
        (content_type = 'application/pdf' and unit_type = 'page')
        or (
          content_type =
            'application/vnd.openxmlformats-officedocument.presentationml.presentation'
          and unit_type = 'slide'
        )
      )
    );

alter table public.academic_documents
  drop constraint academic_documents_content_type_check,
  add constraint academic_documents_content_type_check
    check (content_type in (
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    ));

update storage.buckets
  set allowed_mime_types = array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ]
  where id = 'academic-documents';

create or replace function public.register_academic_document(
  p_id uuid,
  p_subject_id uuid,
  p_filename text,
  p_file_size bigint,
  p_sha256 text,
  p_page_count integer,
  p_storage_path text
)
returns public.academic_documents
language plpgsql
security definer
set search_path = ''
as $$
declare
  result public.academic_documents;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_storage_path <> auth.uid()::text || '/' || p_id::text || '.pdf' then
    raise exception 'Invalid document storage path' using errcode = '22023';
  end if;

  insert into public.academic_documents (
    id, owner_id, subject_id, filename, content_type, file_size, sha256,
    page_count, unit_type, unit_count, storage_path
  ) values (
    p_id, auth.uid(), p_subject_id, p_filename, 'application/pdf', p_file_size,
    p_sha256, p_page_count, 'page', p_page_count, p_storage_path
  ) returning * into result;

  return result;
end;
$$;

create function public.register_academic_document_v2(
  p_id uuid,
  p_subject_id uuid,
  p_filename text,
  p_content_type text,
  p_file_size bigint,
  p_sha256 text,
  p_unit_count integer,
  p_storage_path text
)
returns public.academic_documents
language plpgsql
security definer
set search_path = ''
as $$
declare
  result public.academic_documents;
  expected_extension text;
  expected_unit_type text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_content_type = 'application/pdf' then
    expected_extension := '.pdf';
    expected_unit_type := 'page';
  elsif p_content_type =
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  then
    expected_extension := '.pptx';
    expected_unit_type := 'slide';
  else
    raise exception 'Unsupported document format' using errcode = '22023';
  end if;
  if p_storage_path <> auth.uid()::text || '/' || p_id::text || expected_extension then
    raise exception 'Invalid document storage path' using errcode = '22023';
  end if;

  insert into public.academic_documents (
    id, owner_id, subject_id, filename, content_type, file_size, sha256,
    page_count, unit_type, unit_count, storage_path
  ) values (
    p_id, auth.uid(), p_subject_id, p_filename, p_content_type, p_file_size,
    p_sha256, p_unit_count, expected_unit_type, p_unit_count, p_storage_path
  ) returning * into result;

  return result;
end;
$$;

revoke all on function public.register_academic_document_v2(
  uuid, uuid, text, text, bigint, text, integer, text
) from public, anon, authenticated;
grant execute on function public.register_academic_document_v2(
  uuid, uuid, text, text, bigint, text, integer, text
) to authenticated;

create table public.academic_document_segments (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null,
  owner_id uuid not null references auth.users (id) on delete cascade,
  segment_index integer not null check (segment_index between 1 and 2000),
  locator_type text not null,
  locator_value text not null,
  extracted_text text not null,
  search_vector tsvector generated always as (
    to_tsvector('simple'::regconfig, extracted_text)
  ) stored,
  created_at timestamptz not null default now(),
  constraint academic_document_segments_document_owner_fkey
    foreign key (document_id, owner_id)
    references public.academic_documents (id, owner_id)
    on delete cascade,
  constraint academic_document_segments_document_index_key
    unique (document_id, segment_index),
  constraint academic_document_segments_locator_type_check
    check (locator_type in ('page', 'slide', 'section')),
  constraint academic_document_segments_locator_value_check
    check (char_length(locator_value) between 1 and 200),
  constraint academic_document_segments_text_check
    check (char_length(extracted_text) between 1 and 5000)
);

create index academic_document_segments_search_idx
  on public.academic_document_segments using gin (search_vector);

create index academic_document_segments_owner_document_idx
  on public.academic_document_segments (owner_id, document_id, segment_index);

alter table public.academic_document_segments enable row level security;
revoke all on table public.academic_document_segments from public, anon, authenticated;
grant select on table public.academic_document_segments to authenticated;
grant all on table public.academic_document_segments to service_role;

create policy "Document owners can read their searchable segments"
  on public.academic_document_segments
  for select to authenticated
  using ((select auth.uid()) = owner_id);

create function public.save_academic_document_segments(
  p_job_id uuid,
  p_segments jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  job_row public.academic_document_processing_jobs;
  document_row public.academic_documents;
  locked_rows record;
  segment_count integer;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Worker authorization required' using errcode = '42501';
  end if;
  if jsonb_typeof(p_segments) <> 'array' then
    raise exception 'Invalid document segments' using errcode = '22023';
  end if;

  select j as processing_job, d as academic_document
    into locked_rows
    from public.academic_document_processing_jobs as j
    join public.academic_documents as d
      on d.id = j.document_id and d.owner_id = j.owner_id
    where j.id = p_job_id and j.status = 'processing'
      and d.processing_status = 'processing'
    for update of j, d;
  if not found then
    raise exception 'Processing job is unavailable' using errcode = 'P0002';
  end if;
  job_row := locked_rows.processing_job;
  document_row := locked_rows.academic_document;

  segment_count := jsonb_array_length(p_segments);
  if segment_count > 2000 then
    raise exception 'Too many document segments' using errcode = '22023';
  end if;
  if exists (
    select 1
      from jsonb_to_recordset(p_segments) as segment(
        segment_index integer,
        locator_type text,
        locator_value text,
        extracted_text text
      )
      where segment.segment_index is null
        or segment.locator_type is null
        or segment.locator_value is null
        or segment.extracted_text is null
        or segment.locator_type <> document_row.unit_type
        or char_length(segment.extracted_text) not between 1 and 5000
        or char_length(segment.locator_value) not between 1 and 200
        or (
          segment.locator_type in ('page', 'slide')
          and (
            case
              when segment.locator_value ~ '^[1-9][0-9]{0,2}$'
                then segment.locator_value::integer > document_row.unit_count
              else true
            end
          )
        )
  ) then
    raise exception 'Invalid document segment data' using errcode = '22023';
  end if;
  if segment_count > 0 and (
    (select count(distinct segment.segment_index)
      from jsonb_to_recordset(p_segments) as segment(segment_index integer))
      <> segment_count
    or (select min(segment.segment_index)
      from jsonb_to_recordset(p_segments) as segment(segment_index integer)) <> 1
    or (select max(segment.segment_index)
      from jsonb_to_recordset(p_segments) as segment(segment_index integer)) <> segment_count
  ) then
    raise exception 'Document segment indexes must be contiguous' using errcode = '22023';
  end if;
  if coalesce((
    select sum(octet_length(segment.extracted_text))
      from jsonb_to_recordset(p_segments) as segment(extracted_text text)
  ), 0) > 2097152 then
    raise exception 'Document text exceeds the indexing limit' using errcode = '22023';
  end if;

  delete from public.academic_document_segments
    where document_id = job_row.document_id and owner_id = job_row.owner_id;
  insert into public.academic_document_segments (
    document_id, owner_id, segment_index, locator_type, locator_value,
    extracted_text
  )
  select job_row.document_id, job_row.owner_id, segment.segment_index,
    segment.locator_type, segment.locator_value, segment.extracted_text
  from jsonb_to_recordset(p_segments) as segment(
    segment_index integer,
    locator_type text,
    locator_value text,
    extracted_text text
  );
end;
$$;

revoke all on function public.save_academic_document_segments(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.save_academic_document_segments(uuid, jsonb)
  to service_role;

create function public.search_academic_document_segments(
  p_query text,
  p_limit integer default 8
)
returns table (
  id uuid,
  document_id uuid,
  filename text,
  content_type text,
  unit_type text,
  unit_count integer,
  locator_type text,
  locator_value text,
  extracted_text text
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  exact_query tsquery;
  broad_query tsquery;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if char_length(public.trim_unicode_whitespace(coalesce(p_query, ''))) not between 1 and 1000 then
    raise exception 'Invalid search query' using errcode = '22023';
  end if;
  if p_limit not between 1 and 12 then
    raise exception 'Invalid result limit' using errcode = '22023';
  end if;

  exact_query := websearch_to_tsquery('simple', p_query);
  broad_query := replace(
    plainto_tsquery('simple', p_query)::text,
    ' & ',
    ' | '
  )::tsquery;

  return query
    select segment.id, document.id, document.filename, document.content_type,
      document.unit_type, document.unit_count, segment.locator_type,
      segment.locator_value, segment.extracted_text
    from public.academic_document_segments as segment
    join public.academic_documents as document
      on document.id = segment.document_id
      and document.owner_id = segment.owner_id
    where segment.owner_id = auth.uid()
      and document.owner_id = auth.uid()
      and document.processing_status = 'text_extracted'
      and (
        segment.search_vector @@ exact_query
        or segment.search_vector @@ broad_query
      )
    order by
      (segment.search_vector @@ exact_query) desc,
      ts_rank_cd(segment.search_vector, exact_query) desc,
      ts_rank_cd(segment.search_vector, broad_query) desc,
      segment.id
    limit p_limit;
end;
$$;

revoke all on function public.search_academic_document_segments(text, integer)
  from public, anon;
grant execute on function public.search_academic_document_segments(text, integer)
  to authenticated;

alter table public.academic_ai_processing_consents
  drop constraint academic_ai_processing_consents_purpose_check,
  add constraint academic_ai_processing_consents_purpose_check
    check (purpose in (
      'syllabus_requirement_extraction',
      'workspace_academic_question_answering'
    ));

create function public.record_academic_workspace_assistant_consent(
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
    owner_id, purpose, provider_category, disclosure_version,
    consent_status, revoked_at
  ) values (
    v_owner_id, 'workspace_academic_question_answering', p_provider_category,
    public.trim_unicode_whitespace(p_disclosure_version), p_consent_status,
    case when p_consent_status = 'revoked' then now() else null end
  )
  returning * into result;

  return result;
end;
$$;

revoke all on function public.record_academic_workspace_assistant_consent(
  text, text, text
) from public, anon, authenticated;
grant execute on function public.record_academic_workspace_assistant_consent(
  text, text, text
) to authenticated;

alter table public.academic_document_processing_jobs
  drop constraint academic_document_processing_jobs_error_check,
  add constraint academic_document_processing_jobs_error_check
    check (error_code is null or error_code in (
      'source_unavailable', 'invalid_pdf', 'page_limit_exceeded',
      'render_failed', 'ocr_failed', 'partial_page_failure',
      'provider_unavailable', 'provider_output_invalid', 'provider_timeout',
      'consent_required', 'invalid_pptx', 'unit_limit_exceeded',
      'text_limit_exceeded', 'worker_error'
    ));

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
    'consent_required', 'invalid_pptx', 'unit_limit_exceeded',
    'text_limit_exceeded', 'worker_error'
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
