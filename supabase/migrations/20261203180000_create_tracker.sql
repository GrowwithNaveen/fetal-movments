-- Public account storage only. No Google Sheets connection, sample records,
-- credentials, auth-provider changes or destructive table replacement.
-- Requires Supabase's existing auth.users, auth.uid(), anon and authenticated roles.
begin;

create schema movement_private;
revoke all on schema movement_private from public, anon, authenticated;

create table public.sessions (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  started_at timestamptz not null,
  completed_at timestamptz not null,
  intensity smallint not null check (intensity between 1 and 3),
  notes text not null default '' check (char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, user_id),
  check (isfinite(started_at) and isfinite(completed_at) and completed_at >= started_at),
  check (deleted_at is null or isfinite(deleted_at))
);

create table public.movements (
  id uuid primary key,
  session_id uuid not null,
  user_id uuid not null,
  type text not null check (type in ('kick', 'rotation')),
  quadrant text not null check (quadrant in ('upper_left', 'upper_right', 'lower_left', 'lower_right', 'center')),
  recorded_at timestamptz not null check (isfinite(recorded_at)),
  unique (id, session_id, user_id),
  foreign key (session_id, user_id) references public.sessions(id, user_id) on delete cascade
);

create table public.movement_undos (
  movement_id uuid primary key,
  session_id uuid not null,
  user_id uuid not null,
  undone_at timestamptz not null check (isfinite(undone_at)),
  foreign key (movement_id, session_id, user_id) references public.movements(id, session_id, user_id) on delete cascade
);

create index sessions_owner_history on public.sessions(user_id, started_at desc) where deleted_at is null;
create index movements_owner_session on public.movements(user_id, session_id, recorded_at);
create index movement_undos_owner_session on public.movement_undos(user_id, session_id);

alter table public.sessions enable row level security;
alter table public.movements enable row level security;
alter table public.movement_undos enable row level security;

-- Completed records are immutable through the Data API. Only the narrow RPCs
-- below may write, so callers cannot bypass atomic completion or undelete rows.
revoke all on public.sessions, public.movements, public.movement_undos from public, anon, authenticated;
grant select on public.sessions, public.movements, public.movement_undos to authenticated;

create policy sessions_read_own on public.sessions for select to authenticated
  using (user_id = (select auth.uid()) and deleted_at is null);
create policy movements_read_own on public.movements for select to authenticated
  using (user_id = (select auth.uid()) and exists (
    select 1 from public.sessions s where s.id = session_id and s.user_id = (select auth.uid()) and s.deleted_at is null
  ));
create policy movement_undos_read_own on public.movement_undos for select to authenticated
  using (user_id = (select auth.uid()) and exists (
    select 1 from public.sessions s where s.id = session_id and s.user_id = (select auth.uid()) and s.deleted_at is null
  ));

create function movement_private.iso_time(value timestamptz) returns text
language sql stable set search_path = '' as $$
  select pg_catalog.to_char(value at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
$$;

create function movement_private.read_time(value jsonb) returns timestamptz
language plpgsql stable set search_path = '' as $$
declare parsed timestamptz;
begin
  if pg_catalog.jsonb_typeof(value) is distinct from 'string'
    or (value #>> '{}') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$' then
    raise exception using errcode = '22023', message = 'INVALID_TIMESTAMP: use an ISO UTC timestamp with milliseconds.';
  end if;
  parsed := (value #>> '{}')::timestamptz;
  if not isfinite(parsed) or movement_private.iso_time(parsed) <> (value #>> '{}')
    or parsed > pg_catalog.statement_timestamp() + interval '5 minutes' then
    raise exception using errcode = '22023', message = 'INVALID_TIMESTAMP: check the device clock.';
  end if;
  return parsed;
exception when invalid_datetime_format or datetime_field_overflow then
  raise exception using errcode = '22023', message = 'INVALID_TIMESTAMP: the date could not be read.';
end;
$$;

create function movement_private.read_id(value jsonb) returns uuid
language plpgsql immutable set search_path = '' as $$
begin
  if pg_catalog.jsonb_typeof(value) is distinct from 'string'
    or (value #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    raise exception using errcode = '22023', message = 'INVALID_ID: a valid UUID is required.';
  end if;
  return (value #>> '{}')::uuid;
end;
$$;

-- Private helper: never granted to API callers. The owner is passed only by the
-- authenticated RPCs, not by a browser parameter.
create function movement_private.session_document(p_id uuid, p_owner uuid) returns jsonb
language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'id', s.id, 'startedAt', movement_private.iso_time(s.started_at),
    'completedAt', movement_private.iso_time(s.completed_at), 'intensity', s.intensity, 'notes', s.notes,
    'events', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', m.id, 'sessionId', m.session_id, 'type', m.type, 'quadrant', m.quadrant,
        'recordedAt', movement_private.iso_time(m.recorded_at)
      ) order by m.recorded_at, m.id)
      from public.movements m where m.session_id = s.id and m.user_id = p_owner
        and not exists (select 1 from public.movement_undos u where u.movement_id = m.id)
    ), '[]'::jsonb),
    'undoneEventIds', coalesce((
      select pg_catalog.jsonb_agg(u.movement_id order by u.movement_id)
      from public.movement_undos u where u.session_id = s.id and u.user_id = p_owner
    ), '[]'::jsonb)
  ) from public.sessions s where s.id = p_id and s.user_id = p_owner and s.deleted_at is null;
$$;

create function public.save_completed_session(p_recovery jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_session jsonb;
  v_id uuid;
  v_start timestamptz;
  v_end timestamptz;
  v_recorded timestamptz;
  v_undone timestamptz;
  v_notes text;
  v_intensity smallint;
  v_events jsonb;
  v_undos jsonb;
  v_removed jsonb;
  v_item jsonb;
  v_event jsonb;
  v_event_id uuid;
  v_ids uuid[] := '{}';
  v_undo_ids uuid[] := '{}';
  v_removed_ids uuid[] := '{}';
  v_records jsonb := '[]';
  v_saved_records jsonb;
  v_existing public.sessions%rowtype;
begin
  if v_owner is null then
    raise exception using errcode = '42501', message = 'AUTH_REQUIRED: sign in before saving.';
  end if;
  if pg_catalog.jsonb_typeof(p_recovery) is distinct from 'object'
    or p_recovery -> 'version' is distinct from '1'::jsonb
    or pg_catalog.jsonb_typeof(p_recovery -> 'sessionSaved') is distinct from 'boolean'
    or pg_catalog.jsonb_typeof(p_recovery -> 'savedEventIds') is distinct from 'array'
    or pg_catalog.octet_length(p_recovery::text) > 2000000 then
    raise exception using errcode = '22023', message = 'INVALID_RECOVERY: a complete recovery snapshot is required.';
  end if;
  v_session := p_recovery -> 'session';
  if pg_catalog.jsonb_typeof(v_session) is distinct from 'object' then
    raise exception using errcode = '22023', message = 'INVALID_SESSION: the session could not be read.';
  end if;
  v_id := movement_private.read_id(v_session -> 'id');
  v_start := movement_private.read_time(v_session -> 'startedAt');
  v_end := movement_private.read_time(p_recovery -> 'completionRequestedAt');
  if v_session ? 'completedAt' and v_session -> 'completedAt' <> 'null'::jsonb
    and movement_private.read_time(v_session -> 'completedAt') <> v_end then
    raise exception using errcode = '22023', message = 'INVALID_COMPLETION: completion timestamps differ.';
  end if;
  if v_end < v_start or v_session -> 'intensity' not in ('1'::jsonb, '2'::jsonb, '3'::jsonb)
    or not (v_session ? 'intensity') then
    raise exception using errcode = '22023', message = 'INVALID_COMPLETION: choose intensity 1, 2 or 3 and check timestamps.';
  end if;
  -- Reject JSON null as well as omitted/invalid intensity, without SQL NULL bypass.
  if pg_catalog.jsonb_typeof(v_session -> 'intensity') is distinct from 'number' then
    raise exception using errcode = '22023', message = 'INVALID_INTENSITY: choose 1, 2 or 3.';
  end if;
  v_intensity := (v_session ->> 'intensity')::smallint;
  if v_session ? 'notes' and pg_catalog.jsonb_typeof(v_session -> 'notes') is distinct from 'string' then
    raise exception using errcode = '22023', message = 'INVALID_NOTES: notes must be text.';
  end if;
  v_notes := coalesce(v_session ->> 'notes', '');
  if pg_catalog.char_length(v_notes) > 2000 then
    raise exception using errcode = '22023', message = 'INVALID_NOTES: keep notes to 2000 characters.';
  end if;
  v_events := v_session -> 'events';
  v_undos := coalesce(p_recovery -> 'pendingUndos', '[]'::jsonb);
  v_removed := coalesce(v_session -> 'undoneEventIds', '[]'::jsonb);
  if pg_catalog.jsonb_typeof(v_events) is distinct from 'array'
    or pg_catalog.jsonb_typeof(v_undos) is distinct from 'array'
    or pg_catalog.jsonb_typeof(v_removed) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'INVALID_MOVEMENTS: movement and undo lists must be arrays.';
  end if;
  if exists (select 1 from pg_catalog.jsonb_array_elements(v_undos) u
    where pg_catalog.jsonb_typeof(u -> 'undoneAt') is distinct from 'string') then
    raise exception using errcode = '22023', message = 'INVALID_UNDO: a correction needs its undo timestamp.';
  end if;

  for v_item in select value from pg_catalog.jsonb_array_elements(v_removed) loop
    v_event_id := movement_private.read_id(v_item);
    if v_event_id = any(v_removed_ids) then
      raise exception using errcode = '22023', message = 'INVALID_UNDO: duplicate undone movement.';
    end if;
    v_removed_ids := pg_catalog.array_append(v_removed_ids, v_event_id);
  end loop;

  -- Normalize accepted movements and original undone movements into one immutable
  -- record set, so ordering differences on retry cannot duplicate or alter data.
  for v_item in
    select pg_catalog.jsonb_build_object('event', value, 'undoneAt', null) from pg_catalog.jsonb_array_elements(v_events)
    union all select value from pg_catalog.jsonb_array_elements(v_undos)
  loop
    v_event := v_item -> 'event';
    if pg_catalog.jsonb_typeof(v_item) is distinct from 'object'
      or pg_catalog.jsonb_typeof(v_event) is distinct from 'object' then
      raise exception using errcode = '22023', message = 'INVALID_MOVEMENT: the movement could not be read.';
    end if;
    v_event_id := movement_private.read_id(v_event -> 'id');
    if movement_private.read_id(v_event -> 'sessionId') <> v_id or v_event_id = any(v_ids)
      or coalesce(v_event ->> 'type', '') not in ('kick', 'rotation')
      or coalesce(v_event ->> 'quadrant', '') not in ('upper_left', 'upper_right', 'lower_left', 'lower_right', 'center') then
      raise exception using errcode = '22023', message = 'INVALID_MOVEMENT: check session, ID, movement type and belly area.';
    end if;
    v_recorded := movement_private.read_time(v_event -> 'recordedAt');
    if v_recorded < v_start or v_recorded > v_end then
      raise exception using errcode = '22023', message = 'INVALID_TIMESTAMP: movement is outside the session.';
    end if;
    v_undone := null;
    if v_item -> 'undoneAt' is distinct from 'null'::jsonb then
      v_undone := movement_private.read_time(v_item -> 'undoneAt');
      if v_undone < v_recorded or v_undone > v_end or not (v_event_id = any(v_removed_ids)) then
        raise exception using errcode = '22023', message = 'INVALID_UNDO: check correction time and removed movement IDs.';
      end if;
      v_undo_ids := pg_catalog.array_append(v_undo_ids, v_event_id);
    elsif v_event_id = any(v_removed_ids) then
      raise exception using errcode = '22023', message = 'INVALID_UNDO: a movement cannot be both accepted and undone.';
    end if;
    v_ids := pg_catalog.array_append(v_ids, v_event_id);
    v_records := v_records || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
      'id', v_event_id, 'type', v_event ->> 'type', 'quadrant', v_event ->> 'quadrant',
      'recordedAt', movement_private.iso_time(v_recorded), 'undoneAt', movement_private.iso_time(v_undone)
    ));
  end loop;
  if not (v_undo_ids @> v_removed_ids and v_removed_ids @> v_undo_ids) then
    raise exception using errcode = '22023', message = 'INVALID_UNDO: every correction needs its original movement record.';
  end if;
  select coalesce(pg_catalog.jsonb_agg(value order by value ->> 'id'), '[]'::jsonb) into v_records
    from pg_catalog.jsonb_array_elements(v_records);

  -- Serialize save/retry/delete for this UUID across concurrent requests.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('movement-session:' || v_id::text, 0));
  select * into v_existing from public.sessions where id = v_id for update;
  if found then
    if v_existing.user_id <> v_owner then
      raise exception using errcode = '23505', message = 'SESSION_CONFLICT: this session identifier is unavailable.';
    end if;
    if v_existing.deleted_at is not null then
      raise exception using errcode = 'P0001', message = 'SESSION_DELETED: this session will not be uploaded again.';
    end if;
    select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', m.id, 'type', m.type, 'quadrant', m.quadrant,
      'recordedAt', movement_private.iso_time(m.recorded_at), 'undoneAt', movement_private.iso_time(u.undone_at)
    ) order by m.id::text), '[]'::jsonb) into v_saved_records
    from public.movements m left join public.movement_undos u on u.movement_id = m.id
    where m.session_id = v_id and m.user_id = v_owner;
    if v_existing.started_at <> v_start or v_existing.completed_at <> v_end
      or v_existing.intensity <> v_intensity or v_existing.notes <> v_notes or v_saved_records <> v_records then
      raise exception using errcode = '23505', message = 'SESSION_CONFLICT: the saved session differs; keep the local copy for review.';
    end if;
    return movement_private.session_document(v_id, v_owner);
  end if;

  insert into public.sessions(id, user_id, started_at, completed_at, intensity, notes)
    values (v_id, v_owner, v_start, v_end, v_intensity, v_notes);
  for v_item in select value from pg_catalog.jsonb_array_elements(v_records) loop
    insert into public.movements(id, session_id, user_id, type, quadrant, recorded_at)
      values ((v_item ->> 'id')::uuid, v_id, v_owner, v_item ->> 'type', v_item ->> 'quadrant', (v_item ->> 'recordedAt')::timestamptz);
    if v_item ->> 'undoneAt' is not null then
      insert into public.movement_undos(movement_id, session_id, user_id, undone_at)
        values ((v_item ->> 'id')::uuid, v_id, v_owner, (v_item ->> 'undoneAt')::timestamptz);
    end if;
  end loop;
  return movement_private.session_document(v_id, v_owner);
end;
$$;

create function public.get_tracker_session(p_session_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid := auth.uid(); v_result jsonb;
begin
  if v_owner is null then raise exception using errcode = '42501', message = 'AUTH_REQUIRED: sign in first.'; end if;
  v_result := movement_private.session_document(p_session_id, v_owner);
  if v_result is null then raise exception using errcode = 'P0002', message = 'SESSION_NOT_FOUND: this session is unavailable.'; end if;
  return v_result;
end;
$$;

create function public.list_tracker_sessions() returns setof jsonb
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception using errcode = '42501', message = 'AUTH_REQUIRED: sign in first.'; end if;
  return query select movement_private.session_document(s.id, v_owner) from public.sessions s
    where s.user_id = v_owner and s.deleted_at is null order by s.started_at desc, s.id;
end;
$$;

create function public.delete_tracker_session(p_session_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception using errcode = '42501', message = 'AUTH_REQUIRED: sign in first.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('movement-session:' || p_session_id::text, 0));
  update public.sessions set deleted_at = coalesce(deleted_at, pg_catalog.statement_timestamp())
    where id = p_session_id and user_id = v_owner;
  if not found then raise exception using errcode = 'P0002', message = 'SESSION_NOT_FOUND: this session is unavailable.'; end if;
end;
$$;

-- Supabase may grant default function privileges; revoke both PUBLIC and direct
-- API-role grants explicitly. Internal helpers cannot be called over the API.
revoke all on all functions in schema movement_private from public, anon, authenticated;
revoke all on function public.save_completed_session(jsonb), public.get_tracker_session(uuid),
  public.list_tracker_sessions(), public.delete_tracker_session(uuid) from public, anon, authenticated;
grant execute on function public.save_completed_session(jsonb), public.get_tracker_session(uuid),
  public.list_tracker_sessions(), public.delete_tracker_session(uuid) to authenticated;

comment on table public.sessions is 'Completed public-account sessions; Google Sheets and browser-only demo data are separate.';
comment on function public.save_completed_session(jsonb) is 'Atomic, owner-scoped, immutable completed Recovery upload. Same snapshot retries safely; conflicting retries are rejected.';
commit;
