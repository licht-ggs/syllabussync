begin;

create extension if not exists pgtap with schema extensions;
select plan(12);

select has_table(
  'public',
  'academic_assistant_request_limits',
  'creates the private assistant request-limit table'
);
select ok(
  not has_table_privilege(
    'authenticated',
    'public.academic_assistant_request_limits',
    'SELECT'
  ),
  'authenticated users cannot read request-limit rows directly'
);
select ok(
  not has_function_privilege(
    'anon',
    'public.consume_academic_assistant_request_limit()',
    'EXECUTE'
  ),
  'anonymous users cannot consume assistant request limits'
);
select ok(
  has_function_privilege(
    'authenticated',
    'public.consume_academic_assistant_request_limit()',
    'EXECUTE'
  ),
  'authenticated users can consume their own request limit'
);

insert into auth.users (
  id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data
)
values
  ('11111111-1111-4111-8111-111111111111', 'assistant-limit-owner@example.test', now(), '{}', '{}'),
  ('22222222-2222-4222-8222-222222222222', 'assistant-limit-other@example.test', now(), '{}', '{}')
on conflict (id) do nothing;

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  '11111111-1111-4111-8111-111111111111',
  true
);
select set_config('request.jwt.claim.role', 'authenticated', true);

select is(
  (
    select count(*)::integer
    from (
      select (public.consume_academic_assistant_request_limit()).allowed
      union all
      select (public.consume_academic_assistant_request_limit()).allowed
      union all
      select (public.consume_academic_assistant_request_limit()).allowed
      union all
      select (public.consume_academic_assistant_request_limit()).allowed
      union all
      select (public.consume_academic_assistant_request_limit()).allowed
    ) as attempts
    where allowed
  ),
  5,
  'allows five requests within a minute'
);
select ok(
  not (
    select allowed
    from public.consume_academic_assistant_request_limit()
  ),
  'blocks the sixth request in the same minute'
);
select ok(
  (
    select retry_after_seconds between 1 and 60
    from public.consume_academic_assistant_request_limit()
  ),
  'returns a bounded retry delay after the minute limit'
);

reset role;
select is(
  (
    select daily_requests
    from public.academic_assistant_request_limits
    where owner_id = '11111111-1111-4111-8111-111111111111'
  ),
  5,
  'does not consume daily quota for minute-blocked requests'
);
set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);

select set_config(
  'request.jwt.claim.sub',
  '22222222-2222-4222-8222-222222222222',
  true
);
select ok(
  (
    select allowed
    from public.consume_academic_assistant_request_limit()
  ),
  'keeps one student’s limit isolated from another student'
);

reset role;
update public.academic_assistant_request_limits
set
  minute_started_at = clock_timestamp() - interval '2 minutes',
  minute_requests = 1,
  daily_requests = 50,
  day_utc = (clock_timestamp() at time zone 'UTC')::date
where owner_id = '22222222-2222-4222-8222-222222222222';
set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  '22222222-2222-4222-8222-222222222222',
  true
);
select ok(
  not (
    select allowed
    from public.consume_academic_assistant_request_limit()
  ),
  'blocks requests after the daily limit'
);
select ok(
  (
    select retry_after_seconds between 1 and 86400
    from public.consume_academic_assistant_request_limit()
  ),
  'returns a bounded retry delay after the daily limit'
);

reset role;
update public.academic_assistant_request_limits
set
  minute_started_at = clock_timestamp() - interval '2 minutes',
  minute_requests = 1,
  day_utc = day_utc - 1,
  daily_requests = 50
where owner_id = '22222222-2222-4222-8222-222222222222';
set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  '22222222-2222-4222-8222-222222222222',
  true
);
select ok(
  (
    select allowed
    from public.consume_academic_assistant_request_limit()
  ),
  'resets the daily limit at the next UTC day'
);

reset role;
select * from finish();
rollback;
