-- Inspector Radar shared history. Paste all of this into Supabase > SQL Editor and press Run. Safe to run again.
-- Holds facts only (station, time, direction, train). There is nowhere to put a post's text or anyone's name.
create table if not exists public.sightings (
  id uuid primary key default gen_random_uuid(),
  seen_at timestamptz not null,
  station text not null check (station ~ '^[A-Za-z][A-Za-z '' -]{1,39}$'),
  toward text check (toward ~ '^[A-Za-z][A-Za-z '' -]{1,39}$'),
  on_train boolean not null default false,
  rough boolean not null default false,
  train_leaves timestamptz,
  train_to text check (train_to ~ '^[A-Za-z][A-Za-z '' -]{1,39}$'),
  train_line text check (train_line ~ '^[A-Za-z][A-Za-z '' -]{1,39}$'),
  reporters int not null default 1,
  removed boolean not null default false,
  updated_at timestamptz not null default clock_timestamp()
);
-- Trams: stops have names like "Chapel St/High St", and a route number.
alter table public.sightings add column if not exists mode text not null default 'train' check (mode in ('train', 'tram'));
alter table public.sightings add column if not exists route text check (route ~ '^[0-9]{1,3}[a-z]?$');
-- Older sightings may only have a date.
alter table public.sightings add column if not exists day_only boolean not null default false;
alter table public.sightings drop constraint if exists sightings_station_check;
alter table public.sightings drop constraint if exists sightings_toward_check;
alter table public.sightings drop constraint if exists sightings_place_check;
alter table public.sightings add constraint sightings_place_check check (
  (mode = 'train' and station ~ '^[A-Za-z][A-Za-z '' -]{1,39}$' and (toward is null or toward ~ '^[A-Za-z][A-Za-z '' -]{1,39}$'))
  or (mode = 'tram' and station ~ '^[A-Za-z0-9][A-Za-z0-9 ''/&().,-]{1,79}$' and (toward is null or toward ~ '^[A-Za-z0-9][A-Za-z0-9 ''/&().,-]{1,59}$')));
create index if not exists sightings_updated on public.sightings (updated_at, id);
create index if not exists sightings_place on public.sightings (station, seen_at);

-- Who reported what, as one-way codes. Only the functions below can see these two tables.
create table if not exists public.sighting_reports (
  sighting_id uuid not null references public.sightings on delete cascade,
  phone text not null,
  primary key (sighting_id, phone)
);
create table if not exists public.report_limits (
  who text not null, day date not null, n int not null default 1,
  primary key (who, day)
);

alter table public.sightings enable row level security;
alter table public.sighting_reports enable row level security;
alter table public.report_limits enable row level security;
revoke all on public.sightings, public.sighting_reports, public.report_limits from anon, authenticated;
grant select on public.sightings to anon, authenticated;
drop policy if exists "anyone can read" on public.sightings;
create policy "anyone can read" on public.sightings for select to anon, authenticated using (true);

drop function if exists public.report_sighting(uuid, timestamptz, text, text, boolean, boolean, timestamptz, text, text);
drop function if exists public.report_sighting(uuid, timestamptz, text, text, boolean, boolean, timestamptz, text, text, text, text);
create or replace function public.report_sighting(
  p_phone uuid, p_seen_at timestamptz, p_station text, p_toward text default null, p_on_train boolean default false, p_rough boolean default false,
  p_train_leaves timestamptz default null, p_train_to text default null, p_train_line text default null,
  p_mode text default 'train', p_route text default null, p_day_only boolean default false
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid; v_new int; v_n int;
  v_phone text := encode(sha256(convert_to(p_phone::text, 'UTF8')), 'hex');
  v_headers json := nullif(current_setting('request.headers', true), '')::json;
  v_net text := coalesce(v_headers ->> 'cf-connecting-ip', split_part(v_headers ->> 'x-forwarded-for', ',', 1), 'unknown');
  v_who text; v_max int; v_old boolean := p_seen_at < now() - interval '26 hours'; v_day boolean := coalesce(p_day_only, false);
begin
  if p_phone is null or p_seen_at is null or p_seen_at < now() - interval '5 years' or p_seen_at > now() + interval '1 hour' then
    raise exception 'Sightings must be from the last five years';
  end if;
  -- Daily limits, higher for older posts sent in one go: per phone, and per internet connection in case someone fakes many phones.
  delete from public.report_limits where day < current_date - 1;
  for v_who, v_max in select * from (values (case when v_old then 'o' else 'p' end || v_phone, case when v_old then 1500 else 60 end),
    (case when v_old then 'm' else 'n' end || encode(sha256(convert_to(current_date::text || v_net, 'UTF8')), 'hex'), case when v_old then 3000 else 300 end)) t loop
    insert into public.report_limits as l (who, day) values (v_who, current_date) on conflict (who, day) do update set n = l.n + 1 returning n into v_n;
    if v_n > v_max then raise exception 'Too many reports today'; end if;
  end loop;
  -- One at a time per station, so two phones can't both create the same sighting.
  perform pg_advisory_xact_lock(hashtext(p_station));
  select id into v_id from public.sightings
    where station = p_station and mode = p_mode and (route is null or p_route is null or route = p_route) and not removed and (seen_at between p_seen_at - interval '20 minutes' and p_seen_at + interval '20 minutes'
      -- When either only has a date, the same place on the same Melbourne day counts as one.
      or ((day_only or v_day) and (seen_at at time zone 'Australia/Melbourne')::date = (p_seen_at at time zone 'Australia/Melbourne')::date))
    order by day_only, abs(extract(epoch from seen_at - p_seen_at)) limit 1;
  if v_id is null then
    insert into public.sightings (seen_at, station, toward, on_train, rough, train_leaves, train_to, train_line, mode, route, day_only)
      values (p_seen_at, p_station, p_toward, coalesce(p_on_train, false), coalesce(p_rough, false), p_train_leaves, p_train_to, p_train_line, p_mode, p_route, v_day) returning id into v_id;
    insert into public.sighting_reports values (v_id, v_phone);
  else
    insert into public.sighting_reports values (v_id, v_phone) on conflict do nothing;
    get diagnostics v_new = row_count;
    -- A later report can fill in what an earlier one left out.
    update public.sightings s set reporters = s.reporters + v_new, on_train = s.on_train or coalesce(p_on_train, false), rough = s.rough and coalesce(p_rough, false), seen_at = case when s.day_only and not v_day then p_seen_at else s.seen_at end, day_only = s.day_only and v_day, toward = coalesce(s.toward, p_toward), route = coalesce(s.route, p_route),
      train_leaves = coalesce(s.train_leaves, p_train_leaves), train_to = case when s.train_leaves is null then p_train_to else s.train_to end,
      train_line = case when s.train_leaves is null then p_train_line else s.train_line end, updated_at = clock_timestamp() where s.id = v_id;
  end if;
  return v_id;
end $$;

-- Takes back this phone's own report. The sighting goes once nobody stands by it.
create or replace function public.withdraw_sighting(p_phone uuid, p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.sighting_reports where sighting_id = p_id and phone = encode(sha256(convert_to(p_phone::text, 'UTF8')), 'hex');
  if found then
    update public.sightings set reporters = greatest(reporters - 1, 0), removed = reporters <= 1, updated_at = clock_timestamp() where id = p_id;
  end if;
end $$;
revoke all on function public.report_sighting, public.withdraw_sighting from public;
grant execute on function public.report_sighting, public.withdraw_sighting to anon, authenticated;
notify pgrst, 'reload schema';
