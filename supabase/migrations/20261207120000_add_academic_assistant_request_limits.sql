create table public.academic_assistant_request_limits (
  owner_id uuid primary key references auth.users (id) on delete cascade,
  minute_started_at timestamptz not null,
  minute_requests integer not null check (minute_requests between 1 and 6),
  day_utc date not null,
  daily_requests integer not null check (daily_requests between 1 and 51)
);

alter table public.academic_assistant_request_limits enable row level security;

revoke all on table public.academic_assistant_request_limits
  from public, anon, authenticated, service_role;

create or replace function public.consume_academic_assistant_request_limit()
returns table (allowed boolean, retry_after_seconds integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner_id uuid := auth.uid();
  v_now timestamptz := clock_timestamp();
  v_day_utc date := (v_now at time zone 'UTC')::date;
  v_minute_started_at timestamptz;
  v_minute_requests integer;
  v_day_utc_result date;
  v_daily_requests integer;
begin
  if v_owner_id is null then
    raise exception 'Authenticated user required';
  end if;

  insert into public.academic_assistant_request_limits as current_window (
    owner_id,
    minute_started_at,
    minute_requests,
    day_utc,
    daily_requests
  )
  values (v_owner_id, v_now, 1, v_day_utc, 1)
  on conflict (owner_id) do update
  set
    minute_started_at = case
      when current_window.minute_started_at <= v_now - interval '1 minute'
        then v_now
      else current_window.minute_started_at
    end,
    minute_requests = case
      when current_window.minute_started_at <= v_now - interval '1 minute'
        then 1
      else least(current_window.minute_requests + 1, 6)
    end,
    day_utc = v_day_utc,
    daily_requests = case
      when current_window.day_utc < v_day_utc then 1
      when current_window.minute_started_at > v_now - interval '1 minute'
        and current_window.minute_requests >= 5
        then current_window.daily_requests
      else least(current_window.daily_requests + 1, 51)
    end
  returning
    current_window.minute_started_at,
    current_window.minute_requests,
    current_window.day_utc,
    current_window.daily_requests
  into
    v_minute_started_at,
    v_minute_requests,
    v_day_utc_result,
    v_daily_requests;

  return query
  select
    v_minute_requests <= 5 and v_daily_requests <= 50,
    case
      when v_daily_requests > 50 then greatest(
        1,
        ceil(
          extract(
            epoch from (
              ((v_day_utc_result + 1)::timestamp at time zone 'UTC') - v_now
            )
          )
        )::integer
      )
      when v_minute_requests > 5 then greatest(
        1,
        ceil(
          extract(epoch from (v_minute_started_at + interval '1 minute' - v_now))
        )::integer
      )
      else 0
    end;
end;
$$;

revoke all on function public.consume_academic_assistant_request_limit()
  from public, anon, authenticated, service_role;
grant execute on function public.consume_academic_assistant_request_limit()
  to authenticated;
