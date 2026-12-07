begin;

create extension if not exists pgtap with schema extensions;
select no_plan();

insert into auth.users (
  id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data
) values
  ('13131313-1313-4131-8131-131313131313', 'assistant-owner@example.test', now(), '{}', '{}'),
  ('14141414-1414-4141-8141-141414141414', 'assistant-other@example.test', now(), '{}', '{}');

select has_table(
  'public',
  'academic_document_segments',
  'searchable document segments are persisted'
);
select ok(
  not has_table_privilege(
    'authenticated',
    'public.academic_document_segments',
    'INSERT'
  ),
  'authenticated users cannot write searchable segments directly'
);
select ok(
  not has_function_privilege(
    'authenticated',
    'public.save_academic_document_segments(uuid, jsonb)',
    'EXECUTE'
  ),
  'authenticated users cannot execute the worker persistence function'
);
select ok(
  not has_function_privilege(
    'anon',
    'public.search_academic_document_segments(text, integer)',
    'EXECUTE'
  ),
  'anonymous users cannot search academic segments'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '13131313-1313-4131-8131-131313131313', true);
select set_config(
  'assistant.year_one_id',
  (public.create_academic_year('2026–2027')).id::text,
  true
);
select set_config(
  'assistant.period_one_id',
  (
    public.create_academic_period(
      current_setting('assistant.year_one_id')::uuid,
      'Fall'
    )
  ).id::text,
  true
);
select set_config(
  'assistant.subject_one_id',
  (
    public.create_subject(
      current_setting('assistant.period_one_id')::uuid,
      'Biology'
    )
  ).id::text,
  true
);
select set_config(
  'assistant.year_two_id',
  (public.create_academic_year('2027–2028')).id::text,
  true
);
select set_config(
  'assistant.period_two_id',
  (
    public.create_academic_period(
      current_setting('assistant.year_two_id')::uuid,
      'Spring'
    )
  ).id::text,
  true
);
select set_config(
  'assistant.subject_two_id',
  (
    public.create_subject(
      current_setting('assistant.period_two_id')::uuid,
      'Physics'
    )
  ).id::text,
  true
);
select lives_ok(
  $$select public.register_academic_document(
    '21212121-2121-4121-8121-212121212121',
    current_setting('assistant.subject_one_id')::uuid,
    'Biology.pdf',
    2048,
    repeat('a', 64),
    1,
    '13131313-1313-4131-8131-131313131313/21212121-2121-4121-8121-212121212121.pdf'
  )$$,
  'the owner can register a PDF source'
);
select lives_ok(
  $$select public.register_academic_document(
    '23232323-2323-4323-8323-232323232323',
    current_setting('assistant.subject_two_id')::uuid,
    'Physics.pdf',
    2048,
    repeat('b', 64),
    1,
    '13131313-1313-4131-8131-131313131313/23232323-2323-4323-8323-232323232323.pdf'
  )$$,
  'the owner can register material in another year and subject'
);
select lives_ok(
  $$select public.set_academic_document_upload_status(
    '21212121-2121-4121-8121-212121212121', 'uploaded'
  )$$,
  'the owner can finalize the source upload'
);
select lives_ok(
  $$select public.queue_academic_document_processing(
    '21212121-2121-4121-8121-212121212121'
  )$$,
  'the owner can queue source processing'
);
select lives_ok(
  $$select public.set_academic_document_upload_status(
    '23232323-2323-4323-8323-232323232323', 'uploaded'
  )$$,
  'the owner can finalize the second source upload'
);
select lives_ok(
  $$select public.queue_academic_document_processing(
    '23232323-2323-4323-8323-232323232323'
  )$$,
  'the owner can queue the second source for processing'
);
reset role;

set local role service_role;
select set_config('request.jwt.claim.role', 'service_role', true);
select lives_ok(
  $$select * from public.claim_academic_document_processing_job()$$,
  'the worker can claim the source processing job'
);
select lives_ok(
  $$select * from public.claim_academic_document_processing_job()$$,
  'the worker can claim the second source processing job'
);
select lives_ok(
  $$select public.save_academic_document_segments(
    (
      select id
      from public.academic_document_processing_jobs
      where document_id = '21212121-2121-4121-8121-212121212121'
    ),
    '[{
      "segment_index": 1,
      "locator_type": "page",
      "locator_value": "1",
      "extracted_text": "The biology midterm covers cells and genetics."
    }]'::jsonb
  )$$,
  'the worker can save source-located segments for a processing document'
);
select lives_ok(
  $$select public.complete_academic_document_processing(
    (
      select id
      from public.academic_document_processing_jobs
      where document_id = '21212121-2121-4121-8121-212121212121'
    ),
    true,
    null
  )$$,
  'the worker can complete processing after saving segments'
);
select lives_ok(
  $$select public.save_academic_document_segments(
    (
      select id
      from public.academic_document_processing_jobs
      where document_id = '23232323-2323-4323-8323-232323232323'
    ),
    '[{
      "segment_index": 1,
      "locator_type": "page",
      "locator_value": "1",
      "extracted_text": "The physics midterm covers forces and motion."
    }]'::jsonb
  )$$,
  'the worker can save source-located segments for the second document'
);
select lives_ok(
  $$select public.complete_academic_document_processing(
    (
      select id
      from public.academic_document_processing_jobs
      where document_id = '23232323-2323-4323-8323-232323232323'
    ),
    true,
    null
  )$$,
  'the worker can complete processing for the second document'
);
reset role;

set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', '13131313-1313-4131-8131-131313131313', true);
select is(
  (
    select count(*)::integer
    from public.search_academic_document_segments('midterm', 8)
  ),
  2,
  'workspace search spans subjects in separate academic years and periods'
);
select is(
  (
    select count(*)::integer
    from public.search_academic_document_segments('biology midterm', 8)
  ),
  1,
  'the owner can search their processed academic material'
);
select is(
  (
    select locator_value
    from public.search_academic_document_segments('biology midterm', 8)
    limit 1
  ),
  '1',
  'retrieval preserves the original page locator'
);
select lives_ok(
  $$select public.record_academic_workspace_assistant_consent(
    'assistant-test-v1',
    'openai',
    'granted'
  )$$,
  'the owner can record separate assistant consent'
);
select is(
  (
    select purpose
    from public.academic_ai_processing_consents
    where owner_id = auth.uid()
      and purpose = 'workspace_academic_question_answering'
    order by created_at desc
    limit 1
  ),
  'workspace_academic_question_answering',
  'assistant consent is stored under its own processing purpose'
);

select set_config('request.jwt.claim.sub', '14141414-1414-4141-8141-141414141414', true);
select is(
  (
    select count(*)::integer
    from public.search_academic_document_segments('biology midterm', 8)
  ),
  0,
  'another user cannot retrieve the owner''s document segments'
);
select is(
  (
    select count(*)::integer
    from public.academic_document_segments
  ),
  0,
  'row-level security hides both owners’ segments'
);
reset role;

set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', '13131313-1313-4131-8131-131313131313', true);
select lives_ok(
  $$select public.mark_academic_document_deletion_pending(
    '21212121-2121-4121-8121-212121212121'
  )$$,
  'the owner can begin source deletion'
);
select lives_ok(
  $$select public.complete_academic_document_deletion(
    '21212121-2121-4121-8121-212121212121'
  )$$,
  'the owner can complete source deletion'
);
select is(
  (
    select count(*)::integer
    from public.academic_document_segments
    where document_id = '21212121-2121-4121-8121-212121212121'
  ),
  0,
  'deleting a source cascades its searchable segments'
);
select is(
  (
    select count(*)::integer
    from public.search_academic_document_segments('physics midterm', 8)
  ),
  1,
  'deleting one source leaves another workspace source searchable'
);

reset role;
select * from finish();
rollback;
