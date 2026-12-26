-- ============================================================
--  저사양 키친 (Low-spec-cook) ALPHA v1.1.0
--  클라우드 저장(cook_saves) · 멀티 방(cook_rooms) 스키마
-- ------------------------------------------------------------
--  실행 방법: Supabase 대시보드(dnjgkkyntapevjbelfsz) → SQL Editor →
--             이 파일을 통째로 붙여넣고 Run. 여러 번 실행해도 안전합니다.
--  전제: 저사양 FPS 의 public.game_accounts(username, session_token) 가 이미 있음.
--  모든 테이블은 RLS 켜짐 + anon/authenticated 직접 권한 회수 → 아래 RPC 로만 접근.
--  SQL 을 실행하기 전에도 게임은 그대로 동작합니다(localStorage 폴백,
--  멀티플레이는 Supabase Realtime Broadcast/Presence 로 테이블 없이 동작).
-- ============================================================
create extension if not exists pgcrypto;

-- ------------------------------------------------------------
-- 1) 계정별 가게 저장
-- ------------------------------------------------------------
create table if not exists public.cook_saves (
  username   text primary key references public.game_accounts(username) on delete cascade,
  save_json  jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.cook_saves enable row level security;
revoke all on table public.cook_saves from anon, authenticated;

-- ------------------------------------------------------------
-- 2) 멀티 방 (4자리 코드 · 방 상태 스냅샷 · 0명이어도 상태 보존)
-- ------------------------------------------------------------
create table if not exists public.cook_rooms (
  code          text primary key,
  host          text not null default '',
  host_username text,
  players       int  not null default 1,
  public_room   boolean not null default true,
  day           int  not null default 1,
  state_json    jsonb not null default '{}'::jsonb,
  updated_at    timestamptz not null default now()
);
alter table public.cook_rooms enable row level security;
revoke all on table public.cook_rooms from anon, authenticated;

-- ------------------------------------------------------------
-- helper: fps_sync 와 같은 규칙으로 session_token 확인
-- ------------------------------------------------------------
create or replace function public.cook_auth_ok(p_username text, p_token text)
returns boolean language sql security definer set search_path = public, pg_temp as $fn$
  select exists (
    select 1 from public.game_accounts g
    where g.username = lower(btrim(coalesce(p_username, '')))
      and g.session_token is not null
      and g.session_token = coalesce(p_token, '')
  );
$fn$;
revoke all on function public.cook_auth_ok(text, text) from anon, authenticated;

-- ------------------------------------------------------------
-- RPC: 가게 저장 (로그인 토큰 필요)
-- ------------------------------------------------------------
create or replace function public.cook_save(p_username text, p_token text, p_save jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_user text := lower(btrim(coalesce(p_username, '')));
  v_save jsonb := coalesce(p_save, '{}'::jsonb);
begin
  if not public.cook_auth_ok(v_user, p_token) then
    return jsonb_build_object('ok', false, 'error', '로그인이 만료됐어. 다시 로그인해줘', 'needLogin', true);
  end if;
  if jsonb_typeof(v_save) <> 'object' then
    return jsonb_build_object('ok', false, 'error', '저장 데이터 형식이 올바르지 않아');
  end if;
  if length(v_save::text) > 60000 then
    return jsonb_build_object('ok', false, 'error', '저장 데이터가 너무 커');
  end if;
  insert into public.cook_saves (username, save_json, updated_at)
  values (v_user, v_save, now())
  on conflict (username) do update
    set save_json = excluded.save_json, updated_at = now();
  return jsonb_build_object('ok', true, 'updated_at', now());
end $fn$;

-- ------------------------------------------------------------
-- RPC: 가게 불러오기
-- ------------------------------------------------------------
create or replace function public.cook_load(p_username text, p_token text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_user text := lower(btrim(coalesce(p_username, '')));
  v_row  public.cook_saves;
begin
  if not public.cook_auth_ok(v_user, p_token) then
    return jsonb_build_object('ok', false, 'error', '로그인이 만료됐어. 다시 로그인해줘', 'needLogin', true);
  end if;
  select * into v_row from public.cook_saves where username = v_user;
  if not found then
    return jsonb_build_object('ok', true, 'save', null);
  end if;
  return jsonb_build_object('ok', true, 'save', v_row.save_json, 'updated_at', v_row.updated_at);
end $fn$;

-- ------------------------------------------------------------
-- RPC: 방 상태 저장 + 하트비트 (방장이 주기적으로 호출)
--      p_public = false → 방 행 삭제
-- ------------------------------------------------------------
create or replace function public.cook_room_sync(
  p_code text,
  p_host text default '',
  p_players int default 1,
  p_public boolean default true,
  p_state jsonb default '{}'::jsonb,
  p_username text default null
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_code  text := regexp_replace(coalesce(p_code, ''), '[^0-9]', '', 'g');
  v_state jsonb := coalesce(p_state, '{}'::jsonb);
  v_day   int := 1;
begin
  if length(v_code) < 4 or length(v_code) > 6 then
    return jsonb_build_object('ok', false, 'error', '방 코드는 4자리 숫자야');
  end if;
  if jsonb_typeof(v_state) <> 'object' then v_state := '{}'::jsonb; end if;
  if length(v_state::text) > 60000 then
    return jsonb_build_object('ok', false, 'error', '방 상태가 너무 커');
  end if;
  begin
    v_day := greatest(1, coalesce((v_state -> 'S' ->> 'day')::int, 1));
  exception when others then
    v_day := 1;
  end;
  if coalesce(p_public, true) is false then
    delete from public.cook_rooms where code = v_code;
    return jsonb_build_object('ok', true, 'deleted', true);
  end if;
  insert into public.cook_rooms (code, host, host_username, players, public_room, day, state_json, updated_at)
  values (
    v_code,
    left(coalesce(nullif(btrim(coalesce(p_host, '')), ''), '방장'), 24),
    nullif(lower(btrim(coalesce(p_username, ''))), ''),
    greatest(1, least(6, coalesce(p_players, 1))),
    true, v_day, v_state, now()
  )
  on conflict (code) do update set
    host = excluded.host,
    host_username = excluded.host_username,
    players = excluded.players,
    public_room = true,
    day = excluded.day,
    state_json = excluded.state_json,
    updated_at = now();
  return jsonb_build_object('ok', true);
end $fn$;

-- ------------------------------------------------------------
-- RPC: 방 하트비트만 짧게 (상태는 그대로, 살아 있음만 갱신)
-- ------------------------------------------------------------
create or replace function public.cook_room_touch(
  p_code text,
  p_host text default '',
  p_players int default 1,
  p_username text default null
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_code text := regexp_replace(coalesce(p_code, ''), '[^0-9]', '', 'g');
begin
  update public.cook_rooms set
    host = left(coalesce(nullif(btrim(coalesce(p_host, '')), ''), host), 24),
    host_username = coalesce(nullif(lower(btrim(coalesce(p_username, ''))), ''), host_username),
    players = greatest(1, least(6, coalesce(p_players, 1))),
    updated_at = now()
  where code = v_code;
  return jsonb_build_object('ok', true);
end $fn$;

-- ------------------------------------------------------------
-- RPC: 코드로 방 상태 가져오기 (0명이어도 보관된 상태를 복원)
-- ------------------------------------------------------------
create or replace function public.cook_room_get(p_code text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_code text := regexp_replace(coalesce(p_code, ''), '[^0-9]', '', 'g');
  v_row  public.cook_rooms;
begin
  select * into v_row from public.cook_rooms where code = v_code;
  if not found then
    return jsonb_build_object('ok', false, 'error', '없는 방이에요');
  end if;
  return jsonb_build_object('ok', true, 'room', jsonb_build_object(
    'code', v_row.code,
    'host', v_row.host,
    'players', v_row.players,
    'day', v_row.day,
    'state', v_row.state_json,
    'updated_at_ms', floor(extract(epoch from v_row.updated_at) * 1000),
    'live', v_row.updated_at > now() - interval '40 seconds'
  ));
end $fn$;

-- ------------------------------------------------------------
-- RPC: 공개 방 목록 (최근 40초 안에 갱신된 살아 있는 방, 40개까지)
-- ------------------------------------------------------------
create or replace function public.cook_rooms_list()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_list jsonb;
begin
  select coalesce(jsonb_agg(x), '[]'::jsonb) into v_list
  from (
    select jsonb_build_object(
      'code', r.code,
      'host', r.host,
      'players', r.players,
      'day', r.day,
      'updated_at_ms', floor(extract(epoch from r.updated_at) * 1000)
    ) as x
    from public.cook_rooms r
    where r.public_room = true
      and r.updated_at > now() - interval '40 seconds'
    order by r.updated_at desc
    limit 40
  ) t;
  return jsonb_build_object('ok', true, 'rooms', v_list);
end $fn$;

-- ------------------------------------------------------------
-- 실행 권한 (anon = 게임의 publishable 키)
-- ------------------------------------------------------------
grant execute on function public.cook_save(text, text, jsonb) to anon, authenticated;
grant execute on function public.cook_load(text, text) to anon, authenticated;
grant execute on function public.cook_room_sync(text, text, int, boolean, jsonb, text) to anon, authenticated;
grant execute on function public.cook_room_touch(text, text, int, text) to anon, authenticated;
grant execute on function public.cook_room_get(text) to anon, authenticated;
grant execute on function public.cook_rooms_list() to anon, authenticated;

-- 확인용 (선택): select * from public.cook_rooms;
