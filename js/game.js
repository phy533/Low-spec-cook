/* =====================================================
   저사양 키친 — 게임 로직 (ALPHA v1.1.1)
   1인칭 이동 · 조리 상태 기계 · 손님 AI · 가게 확장 · 저장 · 개발자 모드
   + 튜토리얼 모드(저장과 분리된 7단계 연습) · 레시피북
   + 공용 계정(@아이디) · 클라우드 저장 · 드롭인/아웃 멀티플레이(호스트 승계)
   + v1.1.1: 접시 더미(4/6/8) · 카운터 임시 자리 · 떨어뜨림/파손/얼룩/대걸레/청결 · 아르바이트(서빙·설거지) · 가게 이름
   ===================================================== */
(function () {
  'use strict';
  const D = window.LSK_DATA;
  const A = window.LSKAudio;
  const AUTH = window.LSKAuth;
  const NET_FACTORY = window.LSKNET;

  const SAVE_KEY = 'lsk_save_v1';
  const ROOM_KEY_PREFIX = 'lsk_room_v1_';
  const PR = 0.27; // 플레이어 충돌 반지름
  const DAY_START_MIN = 540;   // 09:00 — 새 게임 시작 시각
  const CLOCK_MIN_PER_SEC = 2.4; // v1.1.1: 1게임 시간 = 25초 → 하루 24시간 = 10분 (느긋한 24시간 사이클)

  /* ---------- 저장/설정 상태 ---------- */
  const S = {
    money: 0, stage: 1, up: { speed: 0, interior: 0 }, served: 0, sat: 70,
    day: 1, clock: DAY_START_MIN, dailyServed: 0, dailyRevenue: 0, dailyTips: 0, dailyWages: 0,
    shopName: '저사양 키친',
    plates: 4, plateTotal: 4, clean: 100,
    staff: { server: false, washer: false },
    settings: { sound: true, sens: 1, dev: false }
  };
  let hasSave = false;

  /* ---------- 런타임 상태 ---------- */
  const R = {
    mode: 'title', modal: null, modalArg: null, shopTab: 'stage', confirmReset: false, celebrate: false,
    player: { x: 1.15, z: 3.45, yaw: 0.32, pitch: -0.05, vx: 0, vz: 0, bob: 0, stepAcc: 0, bobAmt: 0 },
    held: null,
    burners: [], board: { item: null, chops: 0 }, tables: [], custs: [],
    spawnT: 4.5, time: 0, action: null, station: null, washT: 0, washBackup: null, firstOrder: true,
    fps: 60, calls: 0, tris: 0, orderDirty: true,
    messes: [], slots: [null, null, null, null, null, null], sinkDirty: 0, staffRt: null, floorDrop: false
  };

  /* ---------- 튜토리얼 모드 상태 (진짜 저장은 건드리지 않는 연습 샌드박스) ---------- */
  const TUT_RING = { x: 0.6, z: 1.72 };
  const TUT_STEPS = [
    { ic: '🚶', title: '이동하기', sub: '조이스틱·WASD로 빛나는 원까지 걸어가요 (드래그=둘러보기)' },
    { ic: '🥚', title: '냉장고에서 계란 꺼내기', sub: '냉장고 앞에서 [냉장고 열기] → 🥚 계란 고르기' },
    { ic: '🔥', title: '화구 1에 올리기', sub: '화구 1 앞에서 [🍳 프라이팬에 올리기]' },
    { ic: '🍽️', title: '깨끗한 접시 집기', sub: '접시 선반 앞에서 [🍽️ 깨끗한 접시 집기]' },
    { ic: '🍳', title: '딱 좋음! 타이밍에 접시에 담기', sub: '' },
    { ic: '🙋', title: '손님에게 서빙하기', sub: '테이블 1 앞에서 [🙋 서빙하기]' },
    { ic: '🧽', title: '빈 접시 치우기 → 개수대 설거지', sub: '' }
  ];
  const TUT_DONE_LIST = [
    '🚶 이동하기', '🥚 냉장고에서 계란 꺼내기', '🔥 화구 1에 올리기', '🍽️ 깨끗한 접시 집기',
    '🍳 딱 좋음! 타이밍에 접시에 담기', '🙋 손님에게 서빙하기', '🧽 빈 접시 치우기 · 🚰 개수대 설거지'
  ];
  const TUT = { active: false, done: false, step: 0, snap: null, sawDirty: false, washed: false, expect: null };

  let THREE, scene, camera, renderer, world;
  let canvas, boot, hud, modalEl, panelTitle, panelBody, titleEl;
  const $ = function (id) { return document.getElementById(id); };

  /* ---------- 계정 / 클라우드 / 멀티 상태 ---------- */
  const ACCT = { signedIn: false, username: '', tab: 'login', msg: '', msgKind: '', busy: false, cloudTxt: '' };
  const MULTI = {
    active: false, code: null, net: null, host: false, hostId: null, rev: 0,
    peers: [], chefs: {}, poses: {}, helds: {}, lastSnap: null, lastSnapAt: 0,
    stateT: 0, poseT: 0, cloudT: 0, cloudBusy: false, cloudOff: false,
    heldGuardUntil: 0, awaitAckId: 0, intentSeq: 0, lastAck: null,
    msg: '', connecting: false, soloBackupLoaded: false
  };
  let localSavedAt = 0;

  /* ---------- 유틸 ---------- */
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function fmt(n) { return Math.round(n).toLocaleString('ko-KR'); }
  function money(n) { return '₩' + fmt(n); }
  function fmtClock(mins) {
    const t = ((Math.floor(mins) % 1440) + 1440) % 1440;
    const h = Math.floor(t / 60), m = t % 60;
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }
  function clockIcon(mins) {
    const t = ((mins % 1440) + 1440) % 1440;
    if (t >= 1170 || t < 300) return '🌙';      // 19:30–05:00 밤
    if (t >= 1020) return '🌇';                 // 17:00–19:30 노을
    if (t < 420) return '🌅';                   // 05:00–07:00 새벽
    return '☀';                                 // 07:00–17:00 낮
  }
  function lerpAngle(a, b, t) {
    let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
    return a + d * t;
  }
  function itemName(item) {
    if (!item) return '';
    const def = D.ITEMS[item.id];
    if (item.quality) return def.name + ' · ' + D.QUALITY[item.quality].icon + ' ' + D.QUALITY[item.quality].name;
    return def.name;
  }
  function stageDef() { return D.STAGES[S.stage]; }

  /* =====================================================
     저장 / 불러오기
     - 게스트: lsk_save_v1 (이 기기)
     - 로그인(@아이디): lsk_save_v1_u_<id> + Supabase cook_saves (있으면)
     - 멀티 방 안에서는 방 상태(lsk_room_v1_<코드>)로 따로 저장한다
     ===================================================== */
  function currentSaveKey() {
    return ACCT.signedIn ? (SAVE_KEY + '_u_' + ACCT.username) : SAVE_KEY;
  }
  function readSaveRaw(key) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      const o = JSON.parse(raw);
      return (o && typeof o === 'object') ? o : null;
    } catch (e) { return null; }
  }
  function normalizeShopName(v) {
    let nm = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    if (!nm) nm = D.SHOP_NAME_DEFAULT || '저사양 키친';
    const max = D.SHOP_NAME_MAX || 16;
    if (nm.length > max) nm = nm.slice(0, max);
    return nm;
  }
  function staffWages() {
    let w = 0;
    if (S.staff.server && D.STAFF.server) w += D.STAFF.server.wage;
    if (S.staff.washer && D.STAFF.washer) w += D.STAFF.washer.wage;
    return w;
  }
  function wageDetail() {
    const arr = [];
    if (S.staff.server) arr.push(D.STAFF.server.name + ' ₩' + fmt(D.STAFF.server.wage));
    if (S.staff.washer) arr.push(D.STAFF.washer.name + ' ₩' + fmt(D.STAFF.washer.wage));
    return arr.join(' + ');
  }
  function applySaveObject(o) {
    if (!o || typeof o !== 'object') return false;
    S.money = Math.max(0, Math.floor(+o.money || 0));
    S.stage = (o.stage === 2 || o.stage === 3) ? o.stage : 1;
    S.up.speed = clamp(Math.floor(+((o.up || {}).speed) || 0), 0, D.UPGRADES.speed.max);
    S.up.interior = clamp(Math.floor(+((o.up || {}).interior) || 0), 0, D.UPGRADES.interior.max);
    S.served = Math.max(0, Math.floor(+o.served || 0));
    S.sat = clamp(+o.sat == null ? 70 : +o.sat, 0, 100);
    S.day = Math.max(1, Math.floor(+o.day || 1));
    S.clock = clamp(o.clock == null ? DAY_START_MIN : +o.clock, 0, 1440);
    S.dailyServed = Math.max(0, Math.floor(+o.dailyServed || 0));
    S.dailyRevenue = Math.max(0, Math.floor(+o.dailyRevenue || 0));
    S.dailyTips = Math.max(0, Math.floor(+o.dailyTips || 0));
    S.dailyWages = Math.max(0, Math.floor(+o.dailyWages || 0));
    S.shopName = normalizeShopName(o.shopName);
    const baseP = (D.STAGES[S.stage] && D.STAGES[S.stage].plates) || 4;
    S.plateTotal = clamp(Math.floor(o.plateTotal == null ? baseP : +o.plateTotal), 0, 10);
    S.plates = clamp(Math.floor(o.plates == null ? S.plateTotal : +o.plates), 0, S.plateTotal);
    S.clean = clamp(o.clean == null ? 100 : +o.clean, 0, 100);
    const ost = o.staff || {};
    S.staff.server = !!ost.server && S.stage >= 2;
    S.staff.washer = !!ost.washer && S.stage >= 2;
    const st = o.settings || {};
    S.settings.sound = st.sound !== false;
    S.settings.sens = clamp(+st.sens || 1, 0.5, 2);
    S.settings.dev = !!st.dev;
    localSavedAt = +o.savedAt || 0;
    return true;
  }
  function loadSave() {
    const o = readSaveRaw(currentSaveKey());
    if (!o) return false;
    return applySaveObject(o);
  }
  function buildSaveObject() {
    return {
      v: 3, money: S.money, stage: S.stage, up: S.up, served: S.served, sat: S.sat,
      day: S.day, clock: Math.round(S.clock), dailyServed: S.dailyServed, dailyRevenue: S.dailyRevenue, dailyTips: S.dailyTips,
      dailyWages: S.dailyWages | 0, shopName: S.shopName,
      plates: S.plates | 0, plateTotal: S.plateTotal | 0, clean: Math.round(S.clean),
      staff: { server: !!S.staff.server, washer: !!S.staff.washer },
      settings: S.settings, savedAt: Date.now()
    };
  }
  function saveNow() {
    if (TUT.active) return; // 튜토리얼 연습 중에는 실제 저장(localStorage)을 절대 건드리지 않는다
    if (MULTI.active) return; // 멀티 방 안에서는 방 상태로 저장 (내 1인 저장은 그대로 보존)
    const o = buildSaveObject();
    localSavedAt = o.savedAt;
    try { localStorage.setItem(currentSaveKey(), JSON.stringify(o)); } catch (e) {}
    cloudDirty = true;
  }
  let cloudDirty = false;
  let cloudT = 0;
  function cloudTick(dt) {
    if (MULTI.active || TUT.active) return;
    if (!ACCT.signedIn) return;
    if (!cloudDirty) return;
    cloudT += dt;
    if (cloudT < 4) return;
    cloudT = 0;
    if (AUTH.cloudState() === 'unavailable') return;
    cloudDirty = false;
    AUTH.cloudSave(buildSaveObject()).then(function (res) {
      if (res && res.ok) { ACCT.cloudTxt = '동기화됨'; }
      else if (AUTH.cloudState() === 'unavailable') { ACCT.cloudTxt = 'SQL 설정 전 · 이 기기에만 저장'; }
      else { cloudDirty = true; }
      if (R.modal === 'account') renderAccount();
    });
  }

  /* =====================================================
     런타임 초기화 (스테이지 변경 · 새 게임 · 초기화)
     ===================================================== */
  function clearCustomers() {
    for (let i = 0; i < R.custs.length; i++) { try { R.custs[i].dispose(); } catch (e) {} }
    R.custs.length = 0;
  }
  function makeStaffRt(role) {
    const home = role === 'server' ? { x: 0.45, z: 0.42 } : { x: 0.15, z: -2.48 };
    return { role: role, x: home.x, z: home.z, yaw: role === 'server' ? Math.PI : 0, home: home, path: [], task: 'idle', timer: 0, carry: null, thinkT: 0, tIdx: -1, bIdx: -1, sIdx: -1, obj: null, moving: false };
  }
  function initRuntime() {
    clearCustomers();
    R.burners = [0, 1, 2].map(function () { return { contents: [], phase: 'empty', recipeId: null, progress: 0, cookware: 'pan', missing: '', warnT: 0 }; });
    R.board = { item: null, chops: 0 };
    R.tables = [0, 1, 2, 3, 4, 5].map(function (i) {
      return { idx: i, state: 'idle', order: null, patience: 1, eatT: 0, cust: null, dirtyOnTable: false, pay: 0, tip: 0, bubbleT: 0, lastDrawn: -1, dish: null, _dishKey: '', lastMessCry: -99, messCryUntil: 0 };
    });
    for (let t = 0; t < 6; t++) world.setTableDish(t, null);
    R.spawnT = 4.0;
    R.action = null; R.station = null;
    R.floorDrop = false;
    // v1.1.1: 얼룩·카운터 자리·개수대 더러운 접시·접시 더미·직원 초기화
    R.messes = [];
    R.slots = [null, null, null, null, null, null];
    R.sinkDirty = 0;
    if (world.clearMesses) world.clearMesses();
    for (let i = 0; i < 6; i++) world.setCounterSlot(i, null);
    world.setSinkDirty(0);
    world.setPlateStack(S.plates);
    R.staffRt = { server: makeStaffRt('server'), washer: makeStaffRt('washer') };
    staffSpawnAll();
    R.orderDirty = true;
  }
  function staffObj(role) {
    const r = R.staffRt && R.staffRt[role];
    if (!r) return null;
    if (!r.obj && world.createStaff) { r.obj = world.createStaff(role); r.obj.setPose(r.x, r.z, r.yaw, false, r.carry); }
    return r.obj;
  }
  function staffSpawnAll() {
    if (!world || !R.staffRt) return;
    ['server', 'washer'].forEach(function (role) {
      const r = R.staffRt[role]; if (!r) return;
      const on = !TUT.active && S.stage >= 2 && S.staff && S.staff[role];
      if (on) staffObj(role);
      else if (r.obj) { try { r.obj.dispose(); } catch (e) {} r.obj = null; }
    });
  }
  function staffRebuildAfterStageChange() {
    if (!R.staffRt) return;
    ['server', 'washer'].forEach(function (role) { if (R.staffRt[role]) R.staffRt[role].obj = null; });
    staffSpawnAll();
  }

  /* =====================================================
     사운드 도우미
     ===================================================== */
  function sfx(name, a, b) {
    if (!S.settings.sound) return;
    if (typeof A[name] === 'function') { try { A[name](a, b); } catch (e) {} }
  }

  /* =====================================================
     돈 · 돈 표시
     ===================================================== */
  function addMoney(n, x, y, z, label) {
    S.money += n;
    pulseMoney();
    if (x != null && world) world.floatText((label || '') + '+₩' + fmt(n), x, y, z, '#ffe27a');
    saveSoon();
  }
  /* 내가 드는 물건 바꾸기 — 멀티 클라이언트에선 방장 스냅샷이 덮어쓰지 않게 잠깐 보호 */
  function setHeld(h) {
    R.held = h || null;
    if (MULTI.active && !MULTI.host) MULTI.heldGuardUntil = performance.now() + 700;
  }
  let saveT = 0;
  function saveSoon() { saveT = 0.6; }
  function pulseMoney() {
    const el = $('moneyPill'); if (!el) return;
    el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse');
  }

  /* =====================================================
     상호작용 액션 계산
     ===================================================== */
  function isSubset(next, ings) {
    const need = {};
    ings.forEach(function (i) { need[i] = (need[i] || 0) + 1; });
    const have = {};
    for (let i = 0; i < next.length; i++) have[next[i]] = (have[next[i]] || 0) + 1;
    for (const k in have) { if ((need[k] || 0) < have[k]) return false; }
    return true;
  }
  function sameSet(next, ings) {
    if (next.length !== ings.length) return false;
    const a = next.slice().sort(), b = ings.slice().sort();
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }
  function candidateRecipes(contents) {
    return D.RECIPES.filter(function (r) { return r.unlockStage <= S.stage && isSubset(contents, r.ingredients); });
  }
  function missingNames(rec, contents) {
    const have = {}; contents.forEach(function (c) { have[c] = (have[c] || 0) + 1; });
    const out = [];
    rec.ingredients.forEach(function (i) { if (have[i]) { have[i]--; } else { out.push(D.ITEMS[i].icon + ' ' + D.ITEMS[i].name); } });
    return out;
  }
  function missingText(cands, contents) {
    return cands.map(function (r) { return missingNames(r, contents).join(' · '); }).join(' / ');
  }
  function pickCookware(cands, contents) {
    if (contents.indexOf('ramen') >= 0) return 'pot';
    if (cands.every(function (c) { return c.cookware === 'pot'; })) return 'pot';
    return 'pan';
  }

  function tryAddIngredient(idx, id, dry) {
    const B = R.burners[idx];
    if (B.phase === 'cook') return { ok: false, reason: '이미 조리 중이에요' };
    const next = B.contents.concat([id]);
    const cands = candidateRecipes(next);
    if (!cands.length) {
      let reason = '이 재료는 화구에 못 올려요';
      if (id === 'green_onion') reason = '대파는 도마에서 먼저 썰어야 해요';
      else if (id === 'rice' && S.stage < 2) reason = '밥은 2단계 확장 후에 쓸 수 있어요';
      else reason = '지금 조합과 맞지 않아요';
      return { ok: false, reason: reason };
    }
    let exact = null;
    for (let i = 0; i < cands.length; i++) if (sameSet(next, cands[i].ingredients)) { exact = cands[i]; break; }
    const cookware = exact ? exact.cookware : pickCookware(cands, next);
    if (dry) return { ok: true, cookware: cookware, exact: exact };
    B.contents = next; B.cookware = cookware;
    if (exact) { B.phase = 'cook'; B.recipeId = exact.id; B.progress = 0; B.missing = ''; }
    else { B.phase = 'prep'; B.missing = missingText(cands, next); }
    R.held = null;
    if (exact) sfx('sizzleHit'); else sfx('plop');
    R.orderDirty = true;
    return { ok: true, cookware: cookware, exact: exact };
  }

  function plateDish(idx) {
    const B = R.burners[idx];
    const rec = D.recipeById(B.recipeId);
    const q = D.qualityFromProgress(B.progress);
    const qm = D.QUALITY[q];
    R.held = { id: 'dish_' + B.recipeId, recipe: B.recipeId, quality: q };
    const pos = world.burnerPos(idx);
    world.floatText(qm.icon + ' ' + qm.name + '!', pos.x, 1.62, pos.z + 0.25, q === 'perfect' ? '#8ff0b0' : (q === 'burnt' ? '#ff9a8a' : '#ffd27a'));
    B.contents = []; B.phase = 'empty'; B.recipeId = null; B.progress = 0; B.missing = '';
    sfx('plate');
    saveSoon();
  }

  function stoveAction(idx) {
    const B = R.burners[idx];
    const held = R.held, hid = held ? held.id : null;
    if (B.phase === 'cook') {
      const rec = D.recipeById(B.recipeId);
      const dishWord = rec.cookware === 'pot' ? '그릇' : '접시';
      if (hid === 'plate') {
        const minPlate = (TUT.active && B.recipeId === 'fried_egg') ? D.THRESH.RAW_END : 0.3;
        if (B.progress >= minPlate) return { ok: true, icon: '🍽️', text: dishWord + '에 담기', hint: rec.icon + ' ' + rec.name + ' · ' + D.cookStatus(B.progress).text, run: function () { plateDish(idx); } };
        return { ok: false, icon: '🍽️', text: dishWord + '에 담기', hint: '아직 덜 익었어요 — 조금 더!', passive: true };
      }
      return { ok: false, icon: '🔥', text: '조리 중…', hint: rec.icon + ' ' + rec.name + ' · ' + D.cookStatus(B.progress).text, passive: true };
    }
    if (held && D.ITEMS[hid].kind === 'raw') {
      const res = tryAddIngredient(idx, hid, true);
      if (res.ok) {
        const isPot = res.cookware === 'pot';
        return {
          ok: true, icon: isPot ? '🍜' : '🍳', text: isPot ? '냄비에 넣기' : '프라이팬에 올리기',
          hint: res.exact ? (res.exact.icon + ' ' + res.exact.name + ' 조리 시작!') : '재료를 더 넣어요',
          run: function () { tryAddIngredient(idx, hid, false); }
        };
      }
      return { ok: false, icon: '🔥', text: '재료를 올릴 수 없어요', hint: res.reason, passive: true };
    }
    if (B.phase === 'prep') return { ok: false, icon: '🔥', text: '재료가 더 필요해요', hint: B.missing, passive: true };
    if (held) return { ok: false, icon: '🔥', text: '화구가 비어 있어요', hint: D.ITEMS[hid].name + '은(는) 여기에 못 올려요', passive: true };
    return { ok: false, icon: '🔥', text: '빈 화구', hint: '재료를 들고 오세요', passive: true };
  }

  function chopOnce() {
    const B = R.board;
    B.chops++;
    world.playChop();
    sfx('chop');
    if (B.chops >= 4) {
      B.item = 'chopped_onion'; B.chops = 0;
      world.floatText('송송 썰기 완료!', 1.75, 1.3, -2.95, '#b6f0a0');
      sfx('clink');
    }
  }
  function boardAction() {
    const B = R.board, held = R.held;
    if (B.item === 'green_onion') {
      if (held) return { ok: false, icon: '🔪', text: '대파 썰기', hint: '손이 가득 찼어요', passive: true };
      return { ok: true, icon: '🔪', text: '대파 썰기 (' + Math.min(4, B.chops + 1) + '/4)', hint: '톡톡톡 — 네 번 썰면 완성', run: chopOnce };
    }
    if (B.item === 'chopped_onion') {
      if (!held) return { ok: true, icon: '🌿', text: '썬 대파 집기', run: function () { R.held = { id: 'chopped_onion' }; R.board.item = null; R.board.chops = 0; sfx('pick'); } };
      return { ok: false, icon: '🌿', text: '썬 대파 집기', hint: '손이 가득 찼어요', passive: true };
    }
    if (held && held.id === 'green_onion') return { ok: true, icon: '🌿', text: '대파 올리기', run: function () { R.board.item = 'green_onion'; R.board.chops = 0; R.held = null; sfx('put'); } };
    if (held) return { ok: false, icon: '🔪', text: '도마', hint: '대파만 썰 수 있어요', passive: true };
    return { ok: false, icon: '🔪', text: '도마가 비어 있어요', hint: '🌿 대파를 올려 보세요', passive: true };
  }

  function doWash() {
    if (!R.held || R.held.id !== 'dirty_plate' || R.washT > 0) return;
    R.washT = 0.75;
    R.washBackup = R.held;
    R.held = null;
    sfx('wash');
    const sp = world.sinkPos;
    world.floatText('💧 설거지 중…', sp.x, 1.45, sp.z + 0.42, '#bfe8ff');
  }

  function tableAction(t) {
    const T = R.tables[t], held = R.held;
    if (T.state === 'ordering') {
      if (!T.cust || T.cust.phase !== 'seated') return { ok: false, icon: '🚶', text: '손님이 들어오는 중…', hint: '자리에 앉으면 주문을 받아요', passive: true };
      const rec = D.recipeById(T.order);
      return { ok: true, icon: '📝', text: '주문 받기', hint: rec.icon + ' ' + rec.name + ' 부탁해요!', run: function () { takeOrder(t); } };
    }
    if (T.state === 'waiting') {
      const rec = D.recipeById(T.order);
      if (held && D.ITEMS[held.id].kind === 'dish') {
        return { ok: true, icon: '🙋', text: '서빙하기', hint: '주문: ' + rec.icon + ' ' + rec.name + ' ← ' + itemName(held), run: function () { serve(t); } };
      }
      if (held) return { ok: false, icon: '🙋', text: '서빙할 수 없어요', hint: '주문은 ' + rec.icon + ' ' + rec.name, passive: true };
      return { ok: false, icon: rec.icon, text: rec.name + ' 조리 중', hint: '주문을 기다리는 중이에요', passive: true };
    }
    if (T.state === 'eating') return { ok: false, icon: '🍽️', text: '손님이 먹는 중…', hint: '', passive: true };
    if (T.state === 'dirty') {
      if (!held) return { ok: true, icon: '🧽', text: '빈 접시 치우기', run: function () { clearTable(t); } };
      return { ok: false, icon: '🧽', text: '빈 접시 치우기', hint: '손이 가득 찼어요', passive: true };
    }
    if (T.state === 'leaving') return { ok: false, icon: '🚶', text: '손님이 나가는 중…', hint: '', passive: true };
    return { ok: false, icon: '🪑', text: '빈 테이블', hint: '손님이 곧 옵니다', passive: true };
  }

  /* ---------- v1.1.1: 접시 더미 · 카운터 자리 · 쓰레기통 · 대걸레 · 파손 ---------- */
  function isBreakable(h) {
    return !!h && (h.id === 'plate' || h.id === 'dirty_plate' || !!(D.ITEMS[h.id] && D.ITEMS[h.id].kind === 'dish'));
  }
  function platesAction() {
    const held = R.held;
    if (!held) {
      if (S.plates > 0) return { ok: true, icon: '🍽️', text: '깨끗한 접시 집기', hint: '접시 더미 ' + S.plates + '장 남음 (총 ' + S.plateTotal + '장)', run: function () { S.plates = Math.max(0, S.plates - 1); setHeld({ id: 'plate' }); world.setPlateStack(S.plates); sfx('clink'); saveSoon(); } };
      return { ok: false, icon: '🍽️', text: '접시가 없어요', hint: '🏪 가게 관리 → 새 접시 구매(₩' + D.PLATE_BUY_PRICE + ') 또는 개수대로 설거지하세요', passive: true };
    }
    if (held.id === 'plate') {
      return { ok: true, icon: '🍽️', text: '접시 내려놓기', hint: '접시 더미 ' + S.plates + ' → ' + Math.min(S.plateTotal, S.plates + 1) + '장', run: function () { S.plates = Math.min(S.plateTotal, S.plates + 1); setHeld(null); world.setPlateStack(S.plates); sfx('clink'); saveSoon(); } };
    }
    return { ok: false, icon: '🍽️', text: '접시 더미', hint: '손이 가득 찼어요 — 깨끗한 접시는 여기에 내려놓을 수 있어요', passive: true };
  }
  function slotAction(si) {
    const held = R.held, item = R.slots[si];
    if (!item) {
      if (!held) return { ok: false, icon: '🍽️', text: '카운터 자리', hint: '완성 요리나 깨끗한 접시를 들고 내려놓으세요', passive: true };
      const def = D.ITEMS[held.id];
      if ((def && def.kind === 'dish') || held.id === 'plate') return { ok: true, icon: '⬇️', text: '여기에 내려놓기', hint: def.icon + ' ' + itemName(held) + ' — 나중에 다시 집을 수 있어요', run: function () { placeSlot(si); } };
      return { ok: false, icon: '🍽️', text: '카운터 자리', hint: '완성 요리나 깨끗한 접시만 올릴 수 있어요', passive: true };
    }
    if (held) return { ok: false, icon: '🍽️', text: '카운터 자리', hint: '이미 ' + itemName(item) + ' 이(가) 놓여 있어요', passive: true };
    return { ok: true, icon: '✋', text: '내려놓은 것 집기', hint: itemName(item), run: function () { takeSlot(si); } };
  }
  function placeSlot(si) {
    if (si < 0 || si > 5 || R.slots[si] || !R.held) return;
    const it = Object.assign({}, R.held);
    R.slots[si] = it; setHeld(null);
    world.setCounterSlot(si, it); sfx('put'); saveSoon(); R.orderDirty = true;
  }
  function takeSlot(si) {
    if (si < 0 || si > 5 || !R.slots[si] || R.held) return;
    const it = R.slots[si]; R.slots[si] = null;
    world.setCounterSlot(si, null); setHeld(Object.assign({}, it)); sfx('pick'); saveSoon(); R.orderDirty = true;
  }
  function trashAction() {
    const held = R.held, hid = held ? held.id : null;
    if (!held) return { ok: false, icon: '🗑', text: '쓰레기통', hint: '버릴 재료나 탄 요리를 들고 오세요', passive: true };
    if (hid === 'plate' || hid === 'dirty_plate' || hid === 'mop') return { ok: false, icon: '🚫', text: '접시는 버릴 수 없어요', hint: '깨끗한 접시·빈 접시는 쓰레기가 아니에요 — 접시 더미에 두거나 개수대에서 씻으세요', passive: true };
    const def = D.ITEMS[hid];
    if (def && def.kind === 'raw') return { ok: true, icon: '🗑', text: '쓰레기통에 버리기', hint: def.icon + ' ' + def.name + ' 버리기', run: trashHeld };
    if (def && def.kind === 'dish') {
      if (held.quality === 'burnt' || held.quality === 'raw') return { ok: true, icon: '🗑', text: '탄 요리 버리기', hint: '🗑 ' + itemName(held) + ' 버리기', run: trashHeld };
      return { ok: false, icon: '🚫', text: '멀쩡한 요리는 못 버려요', hint: '카운터에 내려놓거나 손님에게 서빙하세요', passive: true };
    }
    return { ok: false, icon: '🗑', text: '쓰레기통', hint: '이건 버릴 수 없어요', passive: true };
  }
  function trashHeld() {
    if (!R.held) return;
    const zp = (world.zonesInfo && world.zonesInfo()) || null;
    const pos = zp && zp.trash ? zp.trash : { x: R.player.x, z: R.player.z };
    setHeld(null);
    if (world.popTrash) world.popTrash();
    sfx('trash'); sfx('put');
    world.floatText('🗑 버림', pos.x, 1.0, pos.z, '#ffd9b0');
    saveSoon(); R.orderDirty = true;
  }
  function mopAction() {
    const held = R.held;
    if (held && held.id === 'mop') return { ok: true, icon: '🧹', text: '대걸레 내려놓기', run: function () { setHeld(null); sfx('put'); } };
    if (held) return { ok: false, icon: '🧹', text: '대걸레', hint: '손이 가득 찼어요', passive: true };
    return { ok: true, icon: '🧹', text: '대걸레 들기', hint: '바닥 얼룩을 닦아 청결을 회복해요', run: function () { setHeld({ id: 'mop' }); sfx('pick'); } };
  }
  function cleanMess(mi) {
    const m = R.messes[mi]; if (!m) return;
    R.messes.splice(mi, 1);
    if (world.removeMess) world.removeMess(m.id);
    if (R.messes.length === 0) S.clean = 100; else S.clean = Math.min(100, S.clean + 35);
    sfx('mop');
    world.floatText('✨ 깨끗!', m.x, 0.85, m.z, '#bfe8ff');
    saveSoon(); R.orderDirty = true;
  }
  function doFloorDrop(remote, fx, fz) {
    const held = R.held;
    if (!isBreakable(held)) return;
    let x, z;
    if (remote && fx != null) { x = +fx; z = +fz; }
    else {
      const P = R.player;
      x = P.x - Math.sin(P.yaw) * 0.5; z = P.z - Math.cos(P.yaw) * 0.5;
      const b = world.walk || world.bounds;
      x = clamp(x, b.x0 + 0.5, b.x1 - 0.5); z = clamp(z, b.z0 + 0.5, b.z1 - 0.5);
    }
    breakHeldAt(x, z);
  }
  function breakHeldAt(x, z) {
    const held = R.held;
    if (!isBreakable(held)) return;
    const def = D.ITEMS[held.id];
    const isDish = def.kind === 'dish';
    R.held = null;
    if (world.spawnShards) world.spawnShards(x, z);
    const id = world.addMess(x, z, isDish ? 'shards_food' : 'shards_only', isDish ? held.recipe : null);
    if (id != null) R.messes.push({ id: id, x: x, z: z, kind: isDish ? 'food' : 'shards', recipe: isDish ? held.recipe : null });
    S.plateTotal = Math.max(0, S.plateTotal - 1);
    if (S.plates > S.plateTotal) { S.plates = S.plateTotal; world.setPlateStack(S.plates); }
    S.clean = Math.max(0, S.clean - 12);
    sfx('shatter');
    world.floatText('쨍그랑!', x, 0.95, z, '#fff0d0');
    saveSoon(); R.orderDirty = true;
  }

  function getAction(st) {
    const held = R.held;
    const hid = held ? held.id : null;
    switch (st.kind) {
      case 'fridge':
      case 'shelf': {
        const label = st.kind === 'fridge' ? '냉장고 열기' : '식재료 꺼내기';
        if (held) return { ok: false, icon: '✋', text: label, hint: '손이 가득 찼어요 — 먼저 내려놓으세요', passive: true };
        return { ok: true, icon: st.kind === 'fridge' ? '🧊' : '🧺', text: label, hint: '재료 고르기', run: function () { openPicker(st.kind); } };
      }
      case 'stove': return stoveAction(st.idx);
      case 'board': return boardAction();
      case 'plates': return platesAction();
      case 'slot': return slotAction(st.idx);
      case 'trash': return trashAction();
      case 'mop': return mopAction();
      case 'sink':
        if (hid === 'dirty_plate') return { ok: true, icon: '🚰', text: '설거지하기', hint: '빈 접시 → 깨끗한 접시', run: doWash };
        return { ok: false, icon: '🚰', text: '개수대', hint: '더러운 접시를 들고 오세요', passive: true };
      case 'table': return tableAction(st.idx);
    }
    return null;
  }

  function updateFocus() {
    if (R.mode !== 'play' || R.modal) { R.station = null; R.action = null; R.floorDrop = false; return; }
    const px = R.player.x, pz = R.player.z, yaw = R.player.yaw;
    let best = null, bestScore = 1e9;
    const list = world.stations;
    for (let i = 0; i < list.length; i++) {
      const st = list[i];
      const dx = st.x - px, dz = st.z - pz;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d > st.range) continue;
      const need = Math.atan2(-dx, -dz);
      let diff = need - yaw; while (diff > Math.PI) diff -= Math.PI * 2; while (diff < -Math.PI) diff += Math.PI * 2;
      const ad = Math.abs(diff);
      if (ad > 0.62) continue;
      const score = ad * 2.2 + d * 0.22;
      if (score < bestScore) { bestScore = score; best = st; }
    }
    // v1.1.1: 대걸레를 들었거나 빈손이면 근처 바닥 얼룩 닦기 (시선각 무관 — 가깝기만 하면)
    let messIdx = -1, messScore = 1e9;
    if ((!R.held || R.held.id === 'mop') && R.messes && R.messes.length) {
      for (let i = 0; i < R.messes.length; i++) {
        const m = R.messes[i];
        const d = Math.hypot(m.x - px, m.z - pz);
        if (d > 1.55) continue;
        const sc = d * 0.3;
        if (sc < messScore) { messScore = sc; messIdx = i; }
      }
    }
    if (messIdx >= 0 && (!best || messScore < bestScore)) {
      best = { id: 'mess' + messIdx, kind: 'mess', idx: messIdx, x: R.messes[messIdx].x, y: 0.2, z: R.messes[messIdx].z, range: 1.6, name: '바닥 얼룩', icon: '🧹' };
      R.station = best;
      R.action = { ok: true, icon: '🧹', text: '바닥 닦기', hint: '대걸레로 닦아 청결을 회복해요', run: (function (mi) { return function () { cleanMess(mi); }; })(messIdx) };
    } else {
      R.station = best;
      R.action = best ? getAction(best) : null;
    }
    // v1.1.1: 들고 있는 접시류를 바닥에 떨어뜨리기 — 보고 있는 곳에 상호작용이 없거나 아래를 내려다볼 때
    R.floorDrop = !!(R.held && isBreakable(R.held) && (!best || R.player.pitch < -0.30));
  }

  function tryInteract() {
    if (R.mode !== 'play' || R.modal) return;
    updateFocus();
    const a = R.action, st = R.station;
    if (!a) return;
    if (!a.ok) {
      sfx('error');
      const btn = $('btnAct'); if (btn) { btn.classList.remove('nope'); void btn.offsetWidth; btn.classList.add('nope'); }
      return;
    }
    // 멀티 클라이언트: 공유 상태(화구·도마·테이블)를 바꾸는 행동은 방장에게 의도를 보낸다
    if (MULTI.active && !MULTI.host && st) {
      if (st.kind === 'stove') { sendIntent('stove', st.idx, { text: a.text }); return; }
      if (st.kind === 'board') { sendIntent('board', 0, { text: a.text }); return; }
      if (st.kind === 'table') { sendIntent('table', st.idx, { text: a.text }); return; }
      if (st.kind === 'slot') { sendIntent('slot', st.idx); return; }
      if (st.kind === 'plates') { sendIntent('plates', 0); return; }
      if (st.kind === 'trash') { sendIntent('trash', 0); return; }
      if (st.kind === 'mess') { return; } // 얼룩 닦기는 이 기기에서만 (호스트 스냅샷이 정리)
    }
    a.run();
    updateFocus();
    updateActionUI();
  }

  /* =====================================================
     주문 · 서빙 · 손님
     ===================================================== */
  function clearTable(t) {
    const T = R.tables[t];
    if (T.state !== 'dirty' || !T.dirtyOnTable) return;
    T.dirtyOnTable = false; T.state = 'idle'; T.dish = null; T._dishKey = '';
    world.setTableDish(t, null);
    R.held = { id: 'dirty_plate' };
    sfx('clink'); sfx('pick');
    R.orderDirty = true;
  }

  function takeOrder(t) {
    const T = R.tables[t];
    if (T.state !== 'ordering' || !T.cust || T.cust.phase !== 'seated') return;
    T.state = 'waiting';
    sfx('order');
    T.lastDrawn = -1;
    R.orderDirty = true;
  }

  function serve(t, staffDish) {
    const T = R.tables[t];
    const dish = staffDish || R.held;
    if (!dish || T.state !== 'waiting') return;
    const rec = D.recipeById(T.order);
    const q = dish.quality, qm = D.QUALITY[q];
    const match = dish.recipe === T.order;
    let pay = 0, tip = 0, satDelta = 0, reaction, tone = 'gray';
    const tipBoost = stageDef().tipBonus + S.up.interior * 0.06;
    if (match) {
      pay = Math.round(rec.price * qm.pay);
      if (qm.tip && T.patience >= 0.45) tip = Math.round(rec.price * 0.15 * (1 + tipBoost)); // v1.0.1: 인내심 70~78초 기준 45% 남으면 팁
      satDelta = qm.sat + (tip > 0 ? 1 : 0);
      if (q === 'perfect') { reaction = tip > 0 ? { icon: '😋', text: '최고! 팁이에요' } : { icon: '😋', text: '맛있어요!' }; tone = 'gold'; }
      else if (q === 'good') { reaction = { icon: '🙂', text: '괜찮네요' }; }
      else if (q === 'raw') { reaction = { icon: '😖', text: '덜 익었어요…' }; tone = 'coral'; }
      else { reaction = { icon: '😵', text: '탔어요…' }; tone = 'coral'; }
    } else {
      pay = Math.round(rec.price * 0.2); satDelta = -3;
      reaction = { icon: '😕', text: '이게 아니에요…' };
    }
    S.sat = clamp(S.sat + satDelta, 0, 100);
    T.state = 'eating'; T.eatT = (TUT.active && T.tut) ? 2.0 : 2.7; T.pay = pay; T.tip = tip; T.lastDrawn = -1;
    if (!staffDish) R.held = null;
    const T2 = R.tables[t];
    if (T2.cust) T2.cust.setBubble({ mode: 'reaction', icon: reaction.icon, text: reaction.text, tone: tone });
    if (T2.cust && T2.cust.setMood) T2.cust.setMood(match && (q === 'perfect' || q === 'good') ? 'happy' : 'impatient');
    T.dish = { id: 'dish_' + dish.recipe, recipe: dish.recipe, quality: dish.quality };
    T._dishKey = JSON.stringify(T.dish);
    world.setTableDish(t, T.dish);
    sfx('bell');
    if (!match || q !== 'perfect') sfx('error');
    R.orderDirty = true;
    updateFocus();
  }

  function finishEating(t) {
    const T = R.tables[t];
    const pos = world.tablePos(t);
    const total = T.pay + T.tip;
    if (total > 0) {
      addMoney(total, pos.x, 1.55, pos.z + 0.1, T.tip > 0 ? '팁 포함 ' : '');
      S.served++;
      if (!TUT.active) { S.dailyServed++; S.dailyRevenue += T.pay; S.dailyTips += T.tip; } // 오늘의 정산용 (튜토리얼 샌드박스 제외)
      if (T.tip > 0) world.floatText('팁 +₩' + fmt(T.tip), pos.x, 1.95, pos.z - 0.2, '#a8f0c0');
      sfx('cash');
    }
    world.setTableDish(t, null);
    T.dirtyOnTable = true; T.dish = null; T._dishKey = 'dirty';
    world.setTableDish(t, { id: 'dirty_plate' });
    if (T.cust && T.cust.setMood) T.cust.setMood('happy');
    // 손님 퇴장
    startLeaving(t, true);
    T.state = 'leaving';
    R.orderDirty = true;
    saveSoon();
  }

  function expireOrder(t) {
    const T = R.tables[t];
    S.sat = clamp(S.sat - 2, 0, 100);
    world.floatText('😠 시간 초과…', world.tablePos(t).x, 1.6, world.tablePos(t).z, '#ff9a8a');
    if (T.cust) T.cust.setBubble({ mode: 'reaction', icon: '😠', text: '너무 늦었어요!', tone: 'coral' });
    if (T.cust && T.cust.setMood) T.cust.setMood('impatient');
    T.order = null; T.state = 'leaving';
    startLeaving(t, false);
    sfx('error');
    R.orderDirty = true;
  }

  function startLeaving(t, ate) {
    const T = R.tables[t], c = T.cust;
    if (!c) return;
    const tb = world.tablePos(t);
    const side = tb.x >= 0 ? 1 : -1;
    const z1 = world.doorZ();
    c.phase = 'out';
    c.legs.forEach(function (l) { l.visible = true; });
    c.g.position.y = 0; c.g.rotation.y = 0;
    if (c.bubble.visible && ate) { /* 반응 말풍선은 나가는 동안 잠시 유지 */ }
    c.wps = [
      { x: tb.x + side * 1.05, z: tb.z + 0.82 },
      { x: tb.x + side * 1.05, z: tb.z - 0.72 },
      { x: 0, z: tb.z - 0.72 },
      { x: 0, z: z1 - 1.0 },
      { x: 0, z: z1 + 2.2 }
    ];
    c.wp = 0;
    if (!ate && c.bubble) { /* 유지 */ }
  }

  function spawnCustomer() {
    const nt = stageDef().tables;
    const idle = [];
    for (let t = 0; t < nt; t++) { const T = R.tables[t]; if (T.state === 'idle' && !T.dirtyOnTable && !T.cust) idle.push(t); }
    if (!idle.length) return false;
    const t = idle[Math.floor(Math.random() * idle.length)];
    const T = R.tables[t];
    const recs = stageDef().recipes;
    // 첫 손님은 항상 계란후라이(가장 쉬운 요리)로 주문 — 이후는 무작위
    let orderId = recs[Math.floor(Math.random() * recs.length)];
    if (R.firstOrder && recs.indexOf('fried_egg') >= 0) { orderId = 'fried_egg'; }
    R.firstOrder = false;
    const tb = world.tablePos(t), side = tb.x >= 0 ? 1 : -1, z1 = world.doorZ();
    const c = world.createCustomer();
    c.phase = 'in';
    c.g.position.set(0, 0, z1 + 1.7);
    c.wps = [
      { x: 0, z: z1 - 1.0 },
      { x: 0, z: tb.z - 0.72 },
      { x: tb.x + side * 1.05, z: tb.z - 0.72 },
      { x: tb.x + side * 1.05, z: tb.z + 0.82 },
      { x: tb.x, z: tb.z + 0.82 }
    ];
    c.wp = 0;
    R.custs.push(c);
    T.cust = c; T.state = 'ordering'; T.order = orderId; T.patience = 1; T.dirtyOnTable = !!T.dirtyOnTable;
    T.lastDrawn = -1;
    sfx('door');
    R.orderDirty = true;
    return true;
  }

  function onCustomerArrived(t) {
    const T = R.tables[t], c = T.cust;
    if (!c) return;
    if (c.phase === 'in') {
      c.phase = 'seated';
      const seat = world.seatPos(t);
      c.g.position.set(seat.x, -0.1, seat.z);
      c.g.rotation.y = Math.PI;
      c.legs.forEach(function (l) { l.visible = false; });
      T.state = 'ordering'; T.patience = 1; T.lastDrawn = -1;
      sfx('pick');
    } else if (c.phase === 'out') {
      const i = R.custs.indexOf(c);
      if (i >= 0) R.custs.splice(i, 1);
      c.dispose();
      T.cust = null;
      T.state = T.dirtyOnTable ? 'dirty' : 'idle';
      T.order = null;
      R.orderDirty = true;
    }
  }

  function updateCustomers(dt) {
    for (let t = 0; t < 6; t++) {
      const T = R.tables[t], c = T.cust;
      if (!c) continue;
      c.t += dt;
      if (c.wp < c.wps.length) {
        const w = c.wps[c.wp];
        const dx = w.x - c.g.position.x, dz = w.z - c.g.position.z;
        const d = Math.sqrt(dx * dx + dz * dz);
        const step = (c.tut ? 3.3 : 1.95) * dt;
        if (d <= step) {
          c.g.position.x = w.x; c.g.position.z = w.z; c.wp++;
          if (c.wp >= c.wps.length) onCustomerArrived(t);
        } else {
          c.g.position.x += dx / d * step; c.g.position.z += dz / d * step;
          if (c.phase !== 'seated') c.g.position.y = Math.abs(Math.sin(c.t * 9)) * 0.035;
          const ty = Math.atan2(dx, dz);
          c.g.rotation.y = lerpAngle(c.g.rotation.y, ty, Math.min(1, dt * 9));
        }
      }
      if (c.animate) c.animate(dt, c.wp < c.wps.length);
    }
  }

  /* 손님 말풍선 갱신 (주문 아이콘 + 인내심 바) */
  function updateBubbles() {
    for (let t = 0; t < 6; t++) {
      const T = R.tables[t], c = T.cust;
      if (!c || c.phase !== 'seated') continue;
      if (T.state === 'ordering' || T.state === 'waiting') {
        // v1.1.1: 근처에 바닥 얼룩이 있으면 잠깐 짜증 반응 (7초 쿨다운, 1.7초 표시)
        if (R.messes.length && R.time - (T.lastMessCry == null ? -99 : T.lastMessCry) > 7) {
          let nearMess = false;
          for (let mi = 0; mi < R.messes.length; mi++) { if (Math.hypot(R.messes[mi].x - c.g.position.x, R.messes[mi].z - c.g.position.z) < 2.4) { nearMess = true; break; } }
          if (nearMess) { T.lastMessCry = R.time; T.messCryUntil = R.time + 1.7; T.lastDrawn = -1; }
        }
        if (T.messCryUntil && R.time < T.messCryUntil) {
          c.setBubble({ mode: 'reaction', icon: '😒', text: '바닥이 지저분해…', tone: 'coral' });
          if (c.setMood) c.setMood('impatient');
          continue;
        }
        const p = Math.round(T.patience * 40) / 40;
        if (T.lastDrawn !== p) {
          T.lastDrawn = p;
          const rec = D.recipeById(T.order);
          if (!rec) continue;
          c.setBubble({
            mode: 'order', icon: rec.icon, text: rec.name,
            sub: T.state === 'ordering' ? '주문 받아 주세요' : '조리 중…',
            patience: T.patience, tone: T.state === 'ordering' ? 'coral' : 'teal'
          });
        }
        if (c.setMood) c.setMood(T.patience < 0.3 ? 'impatient' : 'normal'); // 기다리다 지치면 짜증난 표정
      }
    }
  }

  /* =====================================================
     플레이어 이동 · 시점
     ===================================================== */
  const keys = {};
  let joyX = 0, joyY = 0, joyId = null;

  function collide(x, z) {
    const b = world.walk || world.bounds;
    x = clamp(x, b.x0 + 0.36, b.x1 - 0.36);
    z = clamp(z, b.z0 + 0.36, b.z1 - 0.36);
    const cols = world.colliders;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      const ex0 = c.x0 - PR, ex1 = c.x1 + PR, ez0 = c.z0 - PR, ez1 = c.z1 + PR;
      if (x > ex0 && x < ex1 && z > ez0 && z < ez1) {
        const dxl = x - ex0, dxr = ex1 - x, dzl = z - ez0, dzr = ez1 - z;
        const m = Math.min(dxl, dxr, dzl, dzr);
        if (m === dxl) x = ex0; else if (m === dxr) x = ex1; else if (m === dzl) z = ez0; else z = ez1;
      }
    }
    return [x, z];
  }

  function updatePlayer(dt) {
    const P = R.player;
    let ix = joyX, iy = joyY;
    if (keys['KeyW'] || keys['ArrowUp']) iy += 1;
    if (keys['KeyS'] || keys['ArrowDown']) iy -= 1;
    if (keys['KeyD'] || keys['ArrowRight']) ix += 1;
    if (keys['KeyA'] || keys['ArrowLeft']) ix -= 1;
    const mag = Math.hypot(ix, iy);
    if (mag > 1) { ix /= mag; iy /= mag; }
    const sp = 4.0; // v1.1.1: 이동 속도 2.65 → 4.0 m/s
    const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
    const rx = Math.cos(P.yaw), rz = -Math.sin(P.yaw);
    const tx = (fx * iy + rx * ix) * sp, tz = (fz * iy + rz * ix) * sp;
    const k = Math.min(1, dt * 13);
    P.vx += (tx - P.vx) * k; P.vz += (tz - P.vz) * k;
    if (Math.abs(P.vx) < 0.01) P.vx = 0; if (Math.abs(P.vz) < 0.01) P.vz = 0;
    let nx = P.x + P.vx * dt, nz = P.z + P.vz * dt;
    let r = collide(nx, P.z); P.x = r[0];
    r = collide(P.x, nz); P.z = r[1];
    const speed = Math.hypot(P.vx, P.vz);
    if (speed > 0.4) {
      P.bob += dt * (5.6 + speed * 1.1);
      P.stepAcc += speed * dt;
      if (P.stepAcc > 0.78) { P.stepAcc = 0; sfx('step'); }
    } else { P.stepAcc = 0.55; }
    P.bobAmt = clamp(speed / sp, 0, 1);
  }

  function updateCamera(dt, now) {
    if (R.mode === 'title') {
      const t = now / 1000;
      camera.position.set(2.0, 1.67 + Math.sin(t * 0.7) * 0.025, -0.35);
      camera.rotation.set(-0.04 + Math.sin(t * 0.53) * 0.012, 0.70 + Math.sin(t * 0.36) * 0.04, 0);
      world.bobHeld(0, false);
      return;
    }
    const P = R.player;
    const bob = Math.sin(P.bob) * 0.03 * (P.bobAmt || 0);
    camera.position.set(P.x, 1.62 + bob, P.z);
    camera.rotation.set(P.pitch, P.yaw, Math.sin(P.bob * 0.5) * 0.004 * (P.bobAmt || 0));
    world.bobHeld(bob * 0.25 + Math.sin(P.bob * 0.5) * 0.008 * (P.bobAmt || 1), (P.bobAmt || 0) > 0.2);
  }

  /* =====================================================
     시뮬레이션 스텝
     - 멀티: 방장은 simulate(), 참여자는 simulateClient() (내 이동·설거지 + 방장 스냅샷 보간)
     ===================================================== */
  function washStep(dt) {
    if (R.washT > 0) {
      R.washT -= dt;
      if (R.washT <= 0) {
        R.washT = 0;
        if (!R.held) { setHeld({ id: 'plate' }); }
        if (TUT.active) TUT.washed = true;
        sfx('clink');
        const sp = world.sinkPos;
        world.floatText('✨ 반짝반짝!', sp.x, 1.35, sp.z + 0.45, '#bfe8ff');
      }
    }
  }

  function simulateClient(dt) {
    R.time += dt;
    updatePlayer(dt);
    washStep(dt);
    // 방장이 보낸 손님 위치로 부드럽게 보간
    for (let t = 0; t < 6; t++) {
      const T = R.tables[t], c = T.cust;
      if (!c) continue;
      c.t += dt;
      if (c.rx == null) continue;
      const dx = c.rx - c.g.position.x, dz = c.rz - c.g.position.z;
      const d = Math.hypot(dx, dz);
      if (c.rphase === 'seated') {
        c.g.position.x = c.rx; c.g.position.z = c.rz; c.g.position.y = -0.1; c.g.rotation.y = c.rry || 0;
      } else {
        const k = Math.min(1, dt * 14);
        c.g.position.x += dx * k; c.g.position.z += dz * k;
        c.g.rotation.y = lerpAngle(c.g.rotation.y, c.rry || 0, Math.min(1, dt * 10));
        c.g.position.y = Math.abs(Math.sin(c.t * 9)) * 0.03;
      }
      if (c.animate) c.animate(dt, c.rphase !== 'seated' && d > 0.03);
    }
    let siz = 0, boil = 0;
    for (let i = 0; i < 3; i++) {
      const B = R.burners[i];
      if (B.phase === 'cook') { if (B.cookware === 'pot') boil++; else siz++; }
    }
    if (S.settings.sound) A.setLoops(siz, boil); else A.setLoops(0, 0);
  }

  function simulate(dt) {
    R.time += dt;
    // 영업 시계 — 24시간 연속 사이클(1게임 시간 = 10초, 하루 4분). 튜토리얼·모달·정산 중에는 멈춤
    if (!TUT.active) {
      S.clock += dt * CLOCK_MIN_PER_SEC;
      if (S.clock >= 1440) {
        if (MULTI.active) { autoNextDay(); } // 멀티에선 모두 함께 다음 날로 (모달 없이)
        else { S.clock = 1439; openDayClose(); } // 23:59 → 🌙 DAY N 영업 마감 정산
      }
    }
    updatePlayer(dt);
    // 화구 조리
    for (let i = 0; i < 3; i++) {
      const B = R.burners[i];
      if (B.phase === 'cook') {
        const rec = D.recipeById(B.recipeId);
        const mul = 1 - S.up.speed * 0.08; // v1.0.1: 업그레이드해도 편안하게 레벨당 8% 단축
        B.progress = Math.min(D.THRESH.MAX_PROGRESS || 1.6, B.progress + dt * mul / rec.cookTime);
        // 튜토리얼: 초보자가 절대 태우지 않도록 '딱 좋음!' 구간 안(0.80)에서 부드럽게 멈춘다
        if (TUT.active && B.recipeId === 'fried_egg') B.progress = Math.min(B.progress, 0.80);
        // v1.1.1: 타기 직전 경고음 — 경고 구간(WARN_AT ~ RISKY_END)에 들어가면 0.75초마다 삐! 삐!
        const stw = D.cookStatus(B.progress);
        if (stw && stw.warn) {
          B.warnT = (B.warnT || 0) - dt;
          if (B.warnT <= 0) { B.warnT = 0.75; sfx('warn'); }
        } else B.warnT = 0;
      }
    }
    // v1.1.1: 바닥 얼룩 → 청결·평판 하락 (닦으면 즉시 회복)
    if (R.messes.length > 0) {
      const mc = Math.min(3, R.messes.length);
      S.clean = Math.max(0, S.clean - dt * 0.9 * mc);
      S.sat = Math.max(0, S.sat - dt * 0.22 * mc);
    } else if (S.clean < 100) {
      S.clean = Math.min(100, S.clean + dt * 1.5);
    }
    // v1.1.1: 아르바이트 직원
    updateStaff(dt);
    // 설거지 진행
    washStep(dt);
    // 테이블 타이머
    const st = stageDef();
    for (let t = 0; t < st.tables; t++) {
      const T = R.tables[t];
      if (T.state === 'ordering' || T.state === 'waiting') {
        if (!(TUT.active && T.tut)) T.patience -= dt / st.patience; // 튜토리얼 손님은 아주 참을성 있게 기다린다
        if (T.patience <= 0) { T.patience = 0; expireOrder(t); }
      } else if (T.state === 'eating') {
        T.eatT -= dt;
        if (T.eatT <= 0) finishEating(t);
      }
    }
    updateCustomers(dt);
    // 손님 등장 (튜토리얼 중엔 연습용 손님 한 명만)
    if (!TUT.active) {
      R.spawnT -= dt;
      if (R.spawnT <= 0) {
        const ok = spawnCustomer();
        if (ok) {
          const satF = clamp(1.15 - S.sat / 480, 0.92, 1.1);
          R.spawnT = (st.spawnMin + Math.random() * (st.spawnMax - st.spawnMin)) * satF;
        } else R.spawnT = 1.4;
      }
    }
    updateBubbles();
    // 연속음
    let siz = 0, boil = 0;
    for (let i = 0; i < 3; i++) {
      const B = R.burners[i];
      if (B.phase === 'cook') {
        if (B.cookware === 'pot') boil++; else siz++;
        if (B.progress >= D.THRESH.RISKY_END) { /**/ }
      }
    }
    if (S.settings.sound) A.setLoops(siz, boil); else A.setLoops(0, 0);
    // 저장 디바운스
    if (saveT > 0) { saveT -= dt; if (saveT <= 0) saveNow(); }
  }

  /* =====================================================
     v1.1.1: 아르바이트(서빙·설거지) — 자율 걷기 · 주문 · 서빙 · 설거지
     ===================================================== */
  function staffTableStand(t) { const tb = world.tablePos(t); return { x: tb.x, z: tb.z - 0.86 }; }
  function staffSinkStand() { const sp = world.sinkPos; return { x: sp.x, z: sp.z + 0.72 }; }
  function staffPlatesStand() { const pp = world.platesPos || { x: 2.38, z: -3.2 }; return { x: pp.x, z: pp.z + 0.75 }; }
  function staffBurnerStand(i) { const bp = world.burnerPos(i); return { x: bp.x, z: bp.z + 0.72 }; }
  function staffSlotStand(si) {
    const zs = world.zonesInfo ? world.zonesInfo() : null;
    const sp = zs && zs.slots && zs.slots[si] ? zs.slots[si] : { x: 0, z: 1.05 };
    return { x: sp.x, z: sp.z - 0.58 };
  }
  function staffSetPath(r, tx, tz) {
    const dz = world.dividerZ ? world.dividerZ() : 1.05, half = (world.gapHalf ? world.gapHalf() : 0.95) - 0.22;
    const pts = [];
    const sideF = r.z > dz ? 1 : -1, sideT = tz > dz ? 1 : -1;
    if (sideF !== sideT) {
      const gx = clamp((r.x + tx) / 2, -half, half);
      pts.push({ x: gx, z: dz + sideF * 0.42 });
      pts.push({ x: gx, z: dz - sideF * 0.42 });
    }
    pts.push({ x: tx, z: tz });
    r.path = pts;
  }
  function staffWalk(r, dt, speed) {
    if (!r.path || !r.path.length) return true;
    let step = (speed || 2.75) * dt, moved = false;
    while (step > 0 && r.path.length) {
      const w = r.path[0];
      const dx = w.x - r.x, dz = w.z - r.z, d = Math.hypot(dx, dz);
      if (d <= step) { r.x = w.x; r.z = w.z; step -= d; r.path.shift(); }
      else { r.x += dx / d * step; r.z += dz / d * step; r.yaw = Math.atan2(dx, dz); moved = true; step = 0; }
    }
    r.moving = moved || r.path.length > 0;
    return r.path.length === 0;
  }
  function findWaitingTable(recipeId) {
    for (let t = 0; t < stageDef().tables; t++) {
      const T = R.tables[t];
      if (T.state === 'waiting' && T.order && (!recipeId || T.order === recipeId)) return t;
    }
    return -1;
  }
  function findOrderingTable() {
    for (let t = 0; t < stageDef().tables; t++) {
      const T = R.tables[t];
      if (T.state === 'ordering' && T.cust && T.cust.phase === 'seated') return t;
    }
    return -1;
  }
  function findDirtyTable() {
    for (let t = 0; t < stageDef().tables; t++) {
      const T = R.tables[t];
      if (T.state === 'dirty' && T.dirtyOnTable) return t;
    }
    return -1;
  }
  function findReadyBurner(needRecipe) {
    for (let i = 0; i < world.burnerCount; i++) {
      const B = R.burners[i];
      if (B.phase !== 'cook') continue;
      const q = D.qualityFromProgress(B.progress);
      if (q !== 'perfect' && q !== 'good') continue;
      if (needRecipe && B.recipeId !== needRecipe) continue;
      return i;
    }
    return -1;
  }
  function findSlotWith(pred) {
    for (let i = 0; i < 6; i++) { const it = R.slots[i]; if (it && pred(it)) return i; }
    return -1;
  }
  function findEmptySlot() { for (let i = 0; i < 6; i++) if (!R.slots[i]) return i; return -1; }

  function serverStep(r, dt) {
    if (r.task === 'rest') {
      if (staffWalk(r, dt, 2.5)) { r.task = 'idle'; r.thinkT = 0.35; }
      return;
    }
    if (r.task === 'idle') {
      r.thinkT -= dt;
      if (r.thinkT > 0) return;
      r.thinkT = 0.3;
      if (r.carry) {
        if (r.carry.id === 'dirty_plate') { const p = staffSinkStand(); staffSetPath(r, p.x, p.z); r.task = 'deliverDirty'; return; }
        if (r.carry.id === 'plate') { const p = staffPlatesStand(); staffSetPath(r, p.x, p.z); r.task = 'returnPlate'; return; }
        if (D.ITEMS[r.carry.id] && D.ITEMS[r.carry.id].kind === 'dish') {
          const t = findWaitingTable(r.carry.recipe);
          if (t >= 0) { r.tIdx = t; const p = staffTableStand(t); staffSetPath(r, p.x, p.z); r.task = 'serve'; return; }
          const si = findEmptySlot();
          if (si >= 0) { r.sIdx = si; const p = staffSlotStand(si); staffSetPath(r, p.x, p.z); r.task = 'stow'; return; }
          return; // 자리도 손님도 없으면 들고 대기
        }
        r.carry = null;
      }
      // 1) 주문 받기
      const ot = findOrderingTable();
      if (ot >= 0) { r.tIdx = ot; const p = staffTableStand(ot); staffSetPath(r, p.x, p.z); r.task = 'takeOrder'; return; }
      // 2) 카운터 자리에 놓인 완성 요리 → 기다리는 손님
      const si = findSlotWith(function (it) { return D.ITEMS[it.id] && D.ITEMS[it.id].kind === 'dish' && findWaitingTable(it.recipe) >= 0; });
      if (si >= 0) { r.sIdx = si; const p = staffSlotStand(si); staffSetPath(r, p.x, p.z); r.task = 'pickSlot'; return; }
      // 3) 화구에 딱 맞게 익은 요리 + 접시 더미에 접시가 있으면 → 접시 집어 담아 서빙
      const rb = findReadyBurner(null);
      if (rb >= 0 && S.plates > 0 && findWaitingTable(R.burners[rb].recipeId) >= 0) {
        r.bIdx = rb; const p = staffPlatesStand(); staffSetPath(r, p.x, p.z); r.task = 'getPlate'; return;
      }
      // 4) 빈 접시 치우기
      const dtb = findDirtyTable();
      if (dtb >= 0) { r.tIdx = dtb; const p = staffTableStand(dtb); staffSetPath(r, p.x, p.z); r.task = 'pickDirty'; return; }
      // 5) 집으로
      if (Math.hypot(r.home.x - r.x, r.home.z - r.z) > 0.35) { staffSetPath(r, r.home.x, r.home.z); r.task = 'rest'; }
      return;
    }
    // 이동형 작업 공통: 도착하면 실행
    const arrived = staffWalk(r, dt, 2.85);
    if (!arrived) return;
    if (r.task === 'takeOrder') {
      const T = R.tables[r.tIdx];
      if (T && T.state === 'ordering') takeOrder(r.tIdx);
      r.task = 'idle'; r.thinkT = 0.15;
    } else if (r.task === 'serve') {
      const T = R.tables[r.tIdx];
      if (T && T.state === 'waiting' && r.carry && T.order === r.carry.recipe) { serve(r.tIdx, r.carry); r.carry = null; }
      r.task = 'idle'; r.thinkT = 0.15;
    } else if (r.task === 'stow') {
      if (!R.slots[r.sIdx] && r.carry) { R.slots[r.sIdx] = r.carry; world.setCounterSlot(r.sIdx, r.carry); r.carry = null; }
      r.task = 'idle'; r.thinkT = 0.15;
    } else if (r.task === 'pickSlot') {
      const it = R.slots[r.sIdx];
      if (it && D.ITEMS[it.id] && D.ITEMS[it.id].kind === 'dish') { r.carry = it; R.slots[r.sIdx] = null; world.setCounterSlot(r.sIdx, null); sfx('pick'); }
      r.task = 'idle'; r.thinkT = 0;
    } else if (r.task === 'deliverDirty') {
      R.sinkDirty = Math.min(8, R.sinkDirty + 1); world.setSinkDirty(R.sinkDirty); r.carry = null; sfx('clink');
      r.task = 'idle'; r.thinkT = 0.15;
    } else if (r.task === 'returnPlate') {
      if (S.plates < S.plateTotal) { S.plates++; world.setPlateStack(S.plates); sfx('clink'); }
      r.carry = null; r.task = 'idle'; r.thinkT = 0.15;
    } else if (r.task === 'getPlate') {
      if (S.plates > 0) {
        S.plates--; world.setPlateStack(S.plates); r.carry = { id: 'plate' };
        const p = staffBurnerStand(r.bIdx); staffSetPath(r, p.x, p.z); r.task = 'toBurner';
      } else { r.task = 'idle'; r.thinkT = 0.3; }
    } else if (r.task === 'toBurner') {
      const B = R.burners[r.bIdx];
      const q = B && B.phase === 'cook' ? D.qualityFromProgress(B.progress) : null;
      if (B && B.phase === 'cook' && (q === 'perfect' || q === 'good')) {
        r.carry = { id: 'dish_' + B.recipeId, recipe: B.recipeId, quality: q };
        world.floatText(q === 'perfect' ? '✨ 딱 좋음!' : '👌 약간 바삭', world.burnerPos(r.bIdx).x, 1.6, world.burnerPos(r.bIdx).z + 0.25, '#ffd27a');
        B.contents = []; B.phase = 'empty'; B.recipeId = null; B.progress = 0; B.missing = ''; B.warnT = 0;
        sfx('plate');
        r.task = 'idle'; r.thinkT = 0;
      } else if (r.carry && r.carry.id === 'plate') {
        const p = staffPlatesStand(); staffSetPath(r, p.x, p.z); r.task = 'returnPlate';
      } else { r.task = 'idle'; r.thinkT = 0.15; }
    } else if (r.task === 'pickDirty') {
      const T = R.tables[r.tIdx];
      if (T && T.state === 'dirty' && T.dirtyOnTable) {
        T.dirtyOnTable = false; T.state = 'idle'; T.dish = null; T._dishKey = '';
        world.setTableDish(r.tIdx, null); r.carry = { id: 'dirty_plate' };
        sfx('clink'); R.orderDirty = true;
      }
      r.task = 'idle'; r.thinkT = 0.15;
    } else { r.task = 'idle'; r.thinkT = 0.2; }
  }

  function washerStep(r, dt) {
    if (r.task === 'rest') {
      if (staffWalk(r, dt, 2.5)) { r.task = 'idle'; r.thinkT = 0.35; }
      return;
    }
    if (r.task === 'wash') {
      r.timer -= dt;
      if (r.timer <= 0) {
        R.sinkDirty = Math.max(0, R.sinkDirty - 1); world.setSinkDirty(R.sinkDirty);
        r.carry = { id: 'plate' }; sfx('clink');
        const p = staffPlatesStand(); staffSetPath(r, p.x, p.z); r.task = 'toStack';
      }
      return;
    }
    if (r.task === 'idle') {
      r.thinkT -= dt;
      if (r.thinkT > 0) return;
      r.thinkT = 0.3;
      if (r.carry) {
        if (r.carry.id === 'dirty_plate') { const p = staffSinkStand(); staffSetPath(r, p.x, p.z); r.task = 'toSink'; return; }
        if (r.carry.id === 'plate') { const p = staffPlatesStand(); staffSetPath(r, p.x, p.z); r.task = 'toStack'; return; }
        r.carry = null;
      }
      // 1) 개수대에 쌓인 빈 접시부터 설거지
      if (R.sinkDirty > 0) { const p = staffSinkStand(); staffSetPath(r, p.x, p.z); r.task = 'toWash'; return; }
      // 2) 테이블 위 빈 접시 수거
      const dtb = findDirtyTable();
      if (dtb >= 0) { r.tIdx = dtb; const p = staffTableStand(dtb); staffSetPath(r, p.x, p.z); r.task = 'pickDirty'; return; }
      // 3) 카운터 자리에 놓인 빈 접시 수거
      const si = findSlotWith(function (it) { return it.id === 'dirty_plate'; });
      if (si >= 0) { r.sIdx = si; const p = staffSlotStand(si); staffSetPath(r, p.x, p.z); r.task = 'pickSlotDirty'; return; }
      if (Math.hypot(r.home.x - r.x, r.home.z - r.z) > 0.35) { staffSetPath(r, r.home.x, r.home.z); r.task = 'rest'; }
      return;
    }
    const arrived = staffWalk(r, dt, 2.85);
    if (!arrived) return;
    if (r.task === 'toSink') {
      R.sinkDirty = Math.min(8, R.sinkDirty + 1); world.setSinkDirty(R.sinkDirty); r.carry = null; sfx('plop');
      r.task = 'idle'; r.thinkT = 0.1;
    } else if (r.task === 'toWash') {
      r.task = 'wash'; r.timer = 1.5; sfx('wash');
      world.floatText('💧 설거지 중…', world.sinkPos.x, 1.45, world.sinkPos.z + 0.42, '#bfe8ff');
    } else if (r.task === 'toStack') {
      if (r.carry && r.carry.id === 'plate' && S.plates < S.plateTotal) {
        S.plates++; world.setPlateStack(S.plates); sfx('clink');
        world.floatText('🍽️ 접시 +1', world.platesPos.x, 1.25, world.platesPos.z + 0.3, '#bfe8ff');
      }
      r.carry = null; r.task = 'idle'; r.thinkT = 0.15;
    } else if (r.task === 'pickDirty') {
      const T = R.tables[r.tIdx];
      if (T && T.state === 'dirty' && T.dirtyOnTable) {
        T.dirtyOnTable = false; T.state = 'idle'; T.dish = null; T._dishKey = '';
        world.setTableDish(r.tIdx, null); r.carry = { id: 'dirty_plate' };
        sfx('clink'); R.orderDirty = true;
      }
      r.task = 'idle'; r.thinkT = 0.1;
    } else if (r.task === 'pickSlotDirty') {
      const it = R.slots[r.sIdx];
      if (it && it.id === 'dirty_plate') { r.carry = it; R.slots[r.sIdx] = null; world.setCounterSlot(r.sIdx, null); sfx('pick'); }
      r.task = 'idle'; r.thinkT = 0.1;
    } else { r.task = 'idle'; r.thinkT = 0.2; }
  }

  function updateStaff(dt) {
    if (TUT.active || !R.staffRt) return;
    ['server', 'washer'].forEach(function (role) {
      const r = R.staffRt[role];
      if (!r) return;
      const hired = S.stage >= 2 && S.staff && S.staff[role];
      if (!hired) { if (r.obj) { try { r.obj.dispose(); } catch (e) {} r.obj = null; } return; }
      const obj = staffObj(role);
      r.moving = false;
      if (role === 'server') serverStep(r, dt); else washerStep(r, dt);
      if (obj) { obj.setPose(r.x, r.z, r.yaw, r.moving, r.carry); obj.update(dt); }
    });
  }
  function hireStaff(role, remote) {
    const def = D.STAFF && D.STAFF[role];
    if (!def) return;
    if (MULTI.active && !MULTI.host && !remote) { sendIntent('hireStaff', 0, { role: role }); return; }
    if (S.stage < (def.unlockStage || 2)) { sfx('error'); return; }
    if (S.staff[role]) return;
    S.staff[role] = true;
    const r = R.staffRt && R.staffRt[role];
    if (r) { r.task = 'idle'; r.carry = null; r.path = []; r.thinkT = 0; }
    staffObj(role);
    sfx('upgrade'); saveSoon();
    if (R.modal === 'shop') renderShop();
  }
  function fireStaff(role, remote) {
    if (!D.STAFF || !D.STAFF[role]) return;
    if (MULTI.active && !MULTI.host && !remote) { sendIntent('fireStaff', 0, { role: role }); return; }
    if (!S.staff[role]) return;
    S.staff[role] = false;
    const r = R.staffRt && R.staffRt[role];
    if (r) { r.carry = null; r.path = []; r.task = 'idle'; if (r.obj) { try { r.obj.dispose(); } catch (e) {} r.obj = null; } }
    sfx('whoosh'); saveSoon();
    if (R.modal === 'shop') renderShop();
  }
  function buyPlate(remote) {
    if (MULTI.active && !MULTI.host && !remote) { sendIntent('buyPlate'); return; }
    const baseP = stageDef().plates || 4;
    if (S.plateTotal >= baseP || S.money < D.PLATE_BUY_PRICE) { sfx('error'); return; }
    S.money -= D.PLATE_BUY_PRICE; S.plateTotal++; S.plates = Math.min(S.plateTotal, S.plates + 1);
    world.setPlateStack(S.plates);
    sfx('clink'); sfx('cash'); pulseMoney(); saveSoon();
    if (R.modal === 'shop') renderShop();
  }
  function setShopName(nm) {
    const clean = normalizeShopName(nm);
    const changed = clean !== S.shopName;
    S.shopName = clean;
    if (world && world.setShopName) world.setShopName(clean);
    saveNow();
    if (changed) sfx('put');
    if (R.modal === 'shop') renderShop();
  }

  /* =====================================================
     HUD
     ===================================================== */
  let hudT = 0;
  function setText(el, v) { if (el && el.__v !== v) { el.__v = v; el.textContent = v; } }
  function setHTML(el, v) { if (el && el.__h !== v) { el.__h = v; el.innerHTML = v; } }

  function updateActionUI() {
    const btn = $('btnAct'), ic = $('actIc'), tx = $('actTxt'), chip = $('focusChip'), hint = $('actHint'), info = $('actInfo');
    const st = R.station, a = R.action;
    if (!st || !a) {
      if (btn) btn.classList.add('off');
      if (chip) chip.classList.add('off');
      if (hint) hint.classList.add('off');
      return;
    }
    btn.classList.remove('off');
    const key = st.id + '|' + a.ok + '|' + a.icon + '|' + a.text + '|' + (a.hint || '');
    if (btn.__k !== key) {
      btn.__k = key;
      ic.textContent = a.icon; tx.textContent = a.text;
      btn.classList.toggle('dim', !a.ok);
      btn.classList.toggle('ok', !!a.ok);
    }
    setText(chip, st.icon + ' ' + st.name);
    chip.classList.remove('off');
    if (a.hint) { setText(hint, a.hint); hint.classList.remove('off'); } else hint.classList.add('off');
  }

  function updateHUD(dt) {
    hudT += dt;
    // 매 프레임 갱신(캐시)
    setText($('moneyVal'), fmt(S.money));
    setText($('satVal'), (S.sat / 20).toFixed(1));
    const sf = $('satFill'); if (sf) { const v = Math.round(S.sat) + '%'; if (sf.__w !== v) { sf.__w = v; sf.style.width = v; } }
    setText($('stagePill'), S.stage + '단계 · ' + stageDef().name);
    // v1.1.1: 청결 칩
    setText($('cleanVal'), Math.round(S.clean) + '');
    const clp = $('cleanPill');
    if (clp) { const low = S.clean < 50; if (clp.__low !== low) { clp.__low = low; clp.classList.toggle('low', low); } }
    // 영업 시계 칩 (DAY N · HH:MM + 해/노을/달 아이콘)
    setText($('clockTxt'), 'DAY ' + S.day + ' · ' + fmtClock(S.clock));
    setText($('clockIc'), clockIcon(S.clock));
    const cp = $('clockPill');
    if (cp) {
      const ph = (S.clock >= 1170 || S.clock < 300) ? 'night' : (S.clock >= 1020 ? 'sunset' : (S.clock < 420 ? 'dawn' : 'day'));
      if (cp.__ph !== ph) { cp.__ph = ph; cp.classList.remove('sunset', 'night', 'dawn'); if (ph !== 'day') cp.classList.add(ph); }
    }
    // 손에 든 것
    const hp = $('heldPill');
    if (R.held) {
      const def = D.ITEMS[R.held.id];
      const q = R.held.quality ? ' ' + D.QUALITY[R.held.quality].icon + ' ' + D.QUALITY[R.held.quality].name : '';
      setHTML(hp, '<span class="hp-ic">' + def.icon + '</span><b>' + def.name + '</b><span class="hp-q">' + q + '</span>');
      hp.classList.remove('off');
    } else { hp.classList.add('off'); }
    // v1.1.1: 상황별 '떨어뜨리기' 버튼 (플로팅 쓰레기 버튼은 없음)
    const fd = $('btnFloorDrop'); if (fd) fd.classList.toggle('off', !R.floorDrop);
    updateActionUI();
    // (v1.0.1) 일반 모드의 아래 안내 바는 없습니다 — 단계별 안내는 오직 튜토리얼 모드의 상단 목표 칩·3D 비컨으로만
    // 개발자 칩
    const dc = $('devChip'), panel = $('devPanel');
    if (S.settings.dev) {
      dc.classList.remove('off'); panel.classList.remove('off');
      setText($('devFps'), Math.round(R.fps) + '');
      setText($('devDc'), R.calls + '');
      setText($('devTri'), (R.tris / 1000).toFixed(1) + 'k');
    } else { dc.classList.add('off'); panel.classList.add('off'); }
    // 주문 스트립
    if (hudT > 0.12) {
      hudT = 0;
      let html = '', ocN = 0;
      for (let t = 0; t < stageDef().tables; t++) {
        const T = R.tables[t];
        if (!T.order || (T.state !== 'ordering' && T.state !== 'waiting')) continue;
        ocN++;
        const rec = D.recipeById(T.order);
        const p = Math.max(0, Math.min(1, T.patience));
        const col = p > 0.5 ? '#4fc27f' : (p > 0.25 ? '#f0a83c' : '#e2533f');
        html += '<div class="oc ' + T.state + '"><span class="oc-tb">' + (t + 1) + '</span><span class="oc-ic">' + rec.icon + '</span><span class="oc-bar"><i style="width:' + Math.round(p * 100) + '%;background:' + col + '"></i></span>' + (T.state === 'ordering' ? '<span class="oc-ex">!</span>' : '') + '</div>';
      }
      const osEl = $('orderStrip');
      if (osEl && osEl.dataset.n !== String(ocN)) osEl.dataset.n = String(ocN);
      setHTML(osEl, html);
    }
  }

  /* =====================================================
     모달
     ===================================================== */
  function openModal(kind, arg) {
    R.modal = kind; R.modalArg = arg || null; R.confirmReset = false; R.celebrate = false;
    if (kind === 'shop') R.shopTab = R.shopTab || 'stage';
    renderModal();
    modalEl.classList.remove('hidden');
    if (R.mode === 'play') { A.setLoops(0, 0); }
  }
  function closeModal() {
    const wasTutDone = R.modal === 'tutDone';
    const wasDayClose = R.modal === 'dayClose';
    R.modal = null; R.modalArg = null; R.confirmReset = false; R.celebrate = false;
    modalEl.classList.add('hidden');
    if (wasDayClose) { nextDay(); return; } // X · 배경 · Esc 로 닫아도 다음 날(Day N+1 · 00:00)로
    if (wasTutDone && TUT.active) { finishTutorialToNormal(); return; } // X · 배경 · Esc 로 닫아도 영업 시작과 동일
    updateFocus();
  }

  function recipeLocked(r) { return r.unlockStage > S.stage; }

  function renderModal() {
    panelTitle.textContent = ''; panelBody.innerHTML = '';
    if (R.modal === 'shop') renderShop();
    else if (R.modal === 'settings') renderSettings();
    else if (R.modal === 'dev') renderDev();
    else if (R.modal === 'help') renderHelp();
    else if (R.modal === 'picker') renderPicker();
    else if (R.modal === 'book') renderBook();
    else if (R.modal === 'tutDone') renderTutDone();
    else if (R.modal === 'dayClose') renderDayClose();
    else if (R.modal === 'account') renderAccount();
    else if (R.modal === 'multi') renderMulti();
  }

  function renderPicker() {
    const src = R.modalArg === 'shelf' ? 'shelf' : 'fridge';
    const head = src === 'shelf' ? '🧺 식재료 선반' : '🧊 냉장고';
    panelTitle.textContent = head;
    let h = '<p class="p-dim">' + (src === 'shelf' ? '선반에서 꺼낼 식재료를 고르세요.' : '냉장고에서 꺼낼 재료를 고르세요.') + ' 재료는 손에 하나만 들 수 있어요.</p>';
    // (v1.0.1) 냉장고는 냉장고 재료만, 식재료 선반은 선반 재료만 — 두 피커를 완전히 분리
    h += '<div class="pick-sec"><div class="pick-h">' + head + '</div><div class="pick-grid">';
    D.itemsInSource(src).forEach(function (it) {
      const locked = it.stage > S.stage;
      const goal = TUT.active && TUT.step === 1 && it.id === 'egg';
      h += '<button class="pick-card' + (locked ? ' locked' : '') + (goal ? ' tut-pick' : '') + '" ' + (locked ? 'disabled' : '') + ' data-act="pick" data-id="' + it.id + '">' +
        '<span class="pi">' + it.icon + '</span><b>' + it.name + '</b>' + (locked ? '<small>🔒 ' + it.stage + '단계 확장 해금</small>' : '') + '</button>';
    });
    h += '</div></div>';
    panelBody.innerHTML = h;
  }

  function renderShop() {
    panelTitle.textContent = '🏪 가게 관리';
    const st = stageDef(), next = D.STAGES[S.stage + 1];
    let h = '<div class="tabs">' +
      '<button class="tab' + (R.shopTab === 'stage' ? ' on' : '') + '" data-act="tab" data-tab="stage">🏪 확장</button>' +
      '<button class="tab' + (R.shopTab === 'up' ? ' on' : '') + '" data-act="tab" data-tab="up">⬆️ 업그레이드</button>' +
      '<button class="tab' + (R.shopTab === 'staff' ? ' on' : '') + '" data-act="tab" data-tab="staff">🧑‍🍳 직원</button>' +
      '<button class="tab' + (R.shopTab === 'book' ? ' on' : '') + '" data-act="tab" data-tab="book">📖 도감</button>' +
      '</div>';
    h += '<div class="shop-money">보유 자금 <b>' + money(S.money) + '</b><span>지금까지 <b>' + S.served + '</b>접시 서빙</span></div>';
    // v1.1.1: 가게 이름 (바깥 간판 · 영업 마감 모달에 바로 반영)
    h += '<div class="shop-name-row"><label for="shopNameInp">🏷️ 가게 이름</label><input id="shopNameInp" class="sn-inp" type="text" maxlength="' + (D.SHOP_NAME_MAX || 16) + '" value="' + esc(S.shopName) + '" placeholder="저사양 키친"><span class="sn-cnt" id="shopNameCnt">' + S.shopName.length + '/' + (D.SHOP_NAME_MAX || 16) + '</span><button class="btn sm" data-act="saveShopName">저장</button></div>';
    h += '<div class="shop-close-row"><button class="btn sm" data-act="closeDay">🌙 오늘 영업 마감</button><span>정산 후 DAY ' + (S.day + 1) + ' · 00:00 으로</span></div>';
    if (R.shopTab === 'stage') {
      if (R.celebrate) h += '<div class="celebrate">🎉 ' + S.stage + '단계 <b>' + st.name + '</b> 확장 완료!<small>' + st.desc + '</small></div>';
      h += '<div class="stage-card cur"><div class="sc-ic">' + st.icon + '</div><div class="sc-main"><div class="sc-top"><b>' + S.stage + '단계</b> ' + st.name + '</div><div class="sc-desc">' + st.desc + '</div></div></div>';
      if (next) {
        const can = S.money >= next.price;
        h += '<div class="stage-card next"><div class="sc-ic">' + next.icon + '</div><div class="sc-main">' +
          '<div class="sc-top"><b>' + next.n + '단계</b> ' + next.name + '</div>' +
          '<ul class="perks">' + next.perks.map(function (p) { return '<li>' + p + '</li>'; }).join('') + '</ul>' +
          '<button class="btn primary buy" data-act="buyStage" ' + (can ? '' : 'disabled') + '>' + (can ? '₩' + fmt(next.price) + ' · 확장하기' : '🔒 ₩' + fmt(next.price) + ' · ' + fmt(next.price - S.money) + '원 더 필요') + '</button>' +
          '</div></div>';
      } else {
        h += '<div class="stage-card done"><div class="sc-ic">👑</div><div class="sc-main"><div class="sc-top"><b>최고 단계 달성!</b></div><div class="sc-desc">골목 맛집이 되었어요. 새 레시피는 계속 추가됩니다.</div></div></div>';
      }
    } else if (R.shopTab === 'up') {
      Object.keys(D.UPGRADES).forEach(function (k) {
        const u = D.UPGRADES[k], lv = S.up[u.id], maxed = lv >= u.max, price = maxed ? 0 : u.cost[lv];
        const can = !maxed && S.money >= price;
        h += '<div class="up-row"><div class="up-ic">' + u.icon + '</div><div class="up-main">' +
          '<div class="up-name">' + u.name + ' <span class="lv">' + '●'.repeat(lv) + '○'.repeat(u.max - lv) + '</span></div>' +
          '<div class="up-desc">' + u.desc + ' · 지금 <b>' + u.benefit(lv) + '</b></div></div>' +
          '<button class="btn sm' + (can ? ' primary' : '') + '" data-act="buyUp" data-id="' + u.id + '" ' + (maxed || !can ? 'disabled' : '') + '>' + (maxed ? '최대' : '₩' + fmt(price)) + '</button></div>';
      });
      h += '<div class="shop-note">💡 팁은 <b>딱 좋음</b>으로 빠르게 서빙하면 받아요. 3단계 확장과 인테리어로 팁 보너스가 올라가요.</div>';
      // v1.1.1: 접시 관리 (깨진 접시를 새 접시 ₩500 으로 채우기 — 단계 최대 4/6/8장)
      const baseP = stageDef().plates || 4, canPlate = S.plateTotal < baseP && S.money >= D.PLATE_BUY_PRICE;
      h += '<div class="plate-card"><div class="pc-main"><div class="pc-name">🍽️ 접시 관리 <span class="pc-count">' + S.plates + ' / ' + S.plateTotal + '장</span></div>' +
        '<div class="pc-desc">접시 더미 ' + S.plates + '장 · 총 보유 ' + S.plateTotal + '장 (이 단계 최대 ' + baseP + '장) — 바닥에 떨어뜨리면 깨져요</div></div>' +
        '<button class="btn sm' + (canPlate ? ' primary' : '') + '" data-act="buyPlate"' + (canPlate ? '' : ' disabled') + '>' + (S.plateTotal >= baseP ? '최대' : '새 접시 ₩' + fmt(D.PLATE_BUY_PRICE)) + '</button></div>';
    } else if (R.shopTab === 'staff') {
      if (S.stage < 2) h += '<div class="staff-lock">🔒 <b>아르바이트</b>는 <b>2단계 · 동네 단골 식당</b> 확장 후 고용할 수 있어요.<br>서빙 알바와 설거지 알바를 따로 고용/해고하며, 하루 급여는 🌙 영업 마감 정산에서 차감돼요.</div>';
      Object.keys(D.STAFF).forEach(function (k) {
        const sf = D.STAFF[k], on = !!(S.staff && S.staff[k]), canHire = S.stage >= (sf.unlockStage || 2);
        h += '<div class="staff-card' + (on ? ' hired' : '') + '"><div class="st-ic">' + sf.icon + '</div><div class="st-main">' +
          '<div class="st-name">' + sf.name + '<span class="st-wage">하루 ₩' + fmt(sf.wage) + '</span>' + (on ? '<span class="st-tag">근무 중</span>' : '') + '</div>' +
          '<div class="st-desc">' + sf.desc + '</div></div>' +
          (on ? '<button class="btn sm danger" data-act="fireStaff" data-role="' + k + '">해고</button>'
              : '<button class="btn sm' + (canHire ? ' primary' : '') + '" data-act="hireStaff" data-role="' + k + '"' + (canHire ? '' : ' disabled') + '>' + (canHire ? '고용' : '🔒 2단계') + '</button>') +
          '</div>';
      });
      h += '<div class="shop-note">💼 지금 고용 급여 합계: <b>₩' + fmt(staffWages()) + ' / 하루</b> — 🌙 영업 마감 정산에서 차감돼요.' + (S.stage >= 2 ? '' : ' (아직 2단계 전이라 고용할 수 없어요)') + '</div>';
    } else if (R.shopTab === 'book') {
      D.RECIPES.forEach(function (r) {
        const on = !recipeLocked(r);
        h += '<div class="rc-card' + (on ? '' : ' locked') + '"><div class="rc-head"><span class="rc-ic">' + r.icon + '</span>' +
          '<div class="rc-t"><b>' + r.name + '</b><small>' + (on ? '₩' + fmt(r.price) + ' · ' + r.tagline : '🔒 ' + r.unlockStage + '단계 확장 시 해금') + '</small></div>' +
          '<span class="rc-tag' + (on ? ' on' : '') + '">' + (on ? '해금됨' : '잠김') + '</span></div>' +
          '<ol class="rc-steps">' + r.steps.map(function (s) { return '<li>' + s + '</li>'; }).join('') + '</ol></div>';
      });
      h += '<div class="rc-card soon"><div class="rc-head"><span class="rc-ic">➕</span><div class="rc-t"><b>새 레시피 계속 추가 예정</b><small>레시피는 데이터로 관리되어 업데이트마다 한 접시씩 늘어나요</small></div></div></div>';
    }
    panelBody.innerHTML = h;
  }

  function renderSettings() {
    panelTitle.textContent = '⚙ 설정';
    panelBody.innerHTML =
      '<div class="set-row inline"><div class="set-label">🔊 소리<small>효과음 · 앰비언스</small></div><button class="tgl' + (S.settings.sound ? ' on' : '') + '" data-act="toggleSound" aria-label="소리 켜기/끄기"></button></div>' +
      '<div class="set-row"><div class="set-label">🖱️ 시점 감도 <b id="sensVal">' + S.settings.sens.toFixed(2) + '×</b></div><input class="slider" id="sensRange" type="range" min="0.5" max="2" step="0.05" value="' + S.settings.sens + '"></div>' +
      '<div class="set-row inline"><div class="set-label">👤 계정<small>' + (ACCT.signedIn ? ('@' + ACCT.username + ' 로그인됨 · 같은 계정으로 저사양 FPS와 연동') : '게스트 · 이 기기에만 저장 중') + '</small></div>' + (ACCT.signedIn ? '<button class="btn sm danger" data-act="acctLogout">로그아웃</button>' : '<button class="btn sm" data-act="openAccount">로그인</button>') + '</div>' +
      '<div class="set-row inline"><div class="set-label">👥 멀티플레이<small>' + (MULTI.active ? ('방 ' + MULTI.code + ' · ' + MULTI.peers.length + '명 접속 중') : '4자리 코드로 친구와 같은 식당을 함께') + '</small></div><button class="btn sm multi" data-act="openMulti">' + (MULTI.active ? '방 보기' : '열기') + '</button></div>' +
      '<div class="set-row inline"><div class="set-label">⛶ 전체화면<small>가로 화면 권장</small></div><button class="btn sm" data-act="fullscreen">전체화면</button></div>' +
      '<div class="set-row inline"><div class="set-label">🧪 개발자 모드<small>DEV 칩(FPS · 드로우콜)과 빠른 도구</small></div><button class="tgl' + (S.settings.dev ? ' on' : '') + '" data-act="toggleDev" aria-label="개발자 모드"></button></div>' +
      (TUT.active ? '' : '<div class="set-row inline"><div class="set-label">🗑 저장 초기화<small>' + (MULTI.active ? '멀티 방에서는 방장만 · 방 상태는 초기화하지 않아요' : '가게 · 돈 · 업그레이드 모두 처음으로') + '</small></div>' +
      (R.confirmReset ? '<button class="btn sm danger" data-act="resetDo">정말 초기화</button>' : '<button class="btn sm" data-act="resetAsk">초기화</button>') + '</div>') +
      '<div class="set-row inline"><div class="set-label">🎓 튜토리얼 다시 하기<small>이동·꺼내기·조리·서빙·설거지를 7단계로 연습 (저장과 분리)</small></div><button class="btn sm" data-act="tutRestart">' + (TUT.active ? '처음부터' : '다시 하기') + '</button></div>' +
      '<div class="ver">상단 📖 레시피 버튼(PC는 R)으로 레시피북을 언제든 펼쳐 볼 수 있어요.</div>' +
      '<div class="ver">저사양 키친 ALPHA v' + D.VERSION + ' · Three.js WebGL · 저장: ' + (ACCT.signedIn ? ('@' + ACCT.username + ' · 이 기기' + (AUTH.cloudReady() ? ' + 클라우드' : '')) : '이 기기(게스트)') + '</div>';
  }

  function renderDev() {
    panelTitle.textContent = '🧪 개발자 도구';
    panelBody.innerHTML = '<p class="p-dim">테스트용 빠른 도구 — FPS <b>' + Math.round(R.fps) + '</b> · 드로우콜 <b>' + R.calls + '</b> · 삼각형 <b>' + (R.tris / 1000).toFixed(1) + 'k</b></p>' +
      '<div class="dev-grid">' +
      '<button class="btn sm" data-act="dev" data-dev="money">+1,000원</button>' +
      '<button class="btn sm" data-act="dev" data-dev="spawn">손님 바로 오기</button>' +
      '<button class="btn sm" data-act="dev" data-dev="cook">요리 즉시 완성</button>' +
      '<button class="btn sm" data-act="dev" data-dev="stage2">2단계 확장</button>' +
      '<button class="btn sm" data-act="dev" data-dev="stage3">3단계 확장</button>' +
      '<button class="btn sm" data-act="dev" data-dev="cleandirty">빈 접시 초기화</button>' +
      '<button class="btn sm" data-act="dev" data-dev="time2">시간 +2시간</button>' +
      '<button class="btn sm" data-act="dev" data-dev="toggledn">밤/낮 전환</button>' +
      '<button class="btn sm" data-act="dev" data-dev="plate">접시 +1</button>' +
      '<button class="btn sm" data-act="dev" data-dev="dirty">더러운 접시 1개</button>' +
      '</div><p class="p-dim">닫고 게임으로 돌아가면 DEV 칩이 표시됩니다.</p>';
  }

  function renderHelp() {
    panelTitle.textContent = '📖 조작 방법';
    panelBody.innerHTML =
      '<div class="help-grid">' +
      '<div class="help-box"><b>📱 폰 (가로 화면)</b><ul><li>왼쪽 아래 <b>조이스틱</b> — 걷기</li><li>화면을 <b>드래그</b> — 둘러보기</li><li>오른쪽 큰 버튼 — <b>지금 할 수 있는 행동</b></li><li>위쪽 <b>📖 레시피</b> — 레시피북 · <b>🏪 관리</b> — 확장 · 업그레이드</li></ul></div>' +
      '<div class="help-box"><b>💻 PC</b><ul><li><b>WASD / 방향키</b> — 걷기</li><li><b>마우스 드래그</b> — 둘러보기</li><li><b>E / Space / 클릭</b> — 상호작용</li><li><b>Tab</b> — 가게 관리 · <b>R</b> — 레시피북 · <b>Esc</b> — 닫기 · <b>F</b> — 전체화면 · <b>M</b> — 소리</li></ul></div>' +
      '</div>' +
      '<div class="help-flow"><b>🍳 영업 흐름</b>' +
      '<ol><li><b>🧊 냉장고</b>에서 재료 꺼내기 (계란 · 대파 · 밥)</li>' +
      '<li><b>🔪 도마</b>에서 대파 썰기 (네 번 톡톡톡)</li>' +
      '<li><b>🔥 화구</b>에 재료 올리기 → 링이 <b>초록(딱 좋음!)</b>일 때 <b>🍽️ 접시에 담기</b> (너무 오래 두면 탄!)</li>' +
      '<li><b>📝 주문 받기 → 🙋 서빙하기</b> → <b>🧽 빈 접시 치우기 → 🚰 개수대 설거지 → 🍽️ 접시 더미에 내려놓기</b>까지 하면 영업 완료</li>' +
      '<li><b>🍽️ 접시</b>는 단계별 4/6/8장 — 바닥에 <b>떨어뜨리면 깨져요</b>. <b>🗑 쓰레기통</b>엔 재료·탄 요리만, <b>🧹 대걸레</b>로 얼룩을 닦아 <b>청결</b>을 지켜요.</li>' +
      '<li>완성 요리는 <b>카운터(분리벽) 위</b>에 잠시 내려놓고 다시 집을 수 있어요. <b>🧑‍🍳 아르바이트</b>는 2단계부터 🏪 관리 → 직원 탭에서!</li></ol></div>' +
      '<div class="help-tip">💡 토스트 알림은 없어요. 상태는 화면의 칩 · 말풍선 · 진행 링으로만 보여요. 처음이라면 타이틀의 🎓 튜토리얼부터!</div>';
  }

  /* =====================================================
     📖 레시피북 — 상단 📖 레시피 버튼 / R 로 여는 전용 모달
     ===================================================== */
  function renderBook() {
    panelTitle.textContent = '📖 레시피북';
    let h = '<p class="p-dim">재료를 꺼내고 → 썰고 → 화구에서 익혀 → 담아서 손님에게 서빙! 요리마다 순서를 한눈에 확인하세요.</p>';
    D.RECIPES.forEach(function (r) {
      const on = !recipeLocked(r);
      const cw = r.cookware === 'pot' ? '🍜 냄비' : '🍳 프라이팬';
      const cnt = {};
      r.ingredients.forEach(function (id) { cnt[id] = (cnt[id] || 0) + 1; });
      const ings = Object.keys(cnt).map(function (id) {
        const it = D.ITEMS[id];
        return '<span class="rb-ing">' + it.icon + ' ' + it.name + (cnt[id] > 1 ? ' ×' + cnt[id] : '') + '</span>';
      }).join('');
      const flow = (r.flow || []).map(function (s, i) { return '<span class="rb-fc">' + s + '</span>' + (i < r.flow.length - 1 ? '<i class="rb-arr">→</i>' : ''); }).join('');
      h += '<div class="rb-card' + (on ? '' : ' locked') + '" data-recipe="' + r.id + '">' +
        '<div class="rb-head"><span class="rb-ic">' + r.icon + '</span>' +
        '<div class="rb-t"><b>' + r.name + '</b><small>' + (on ? r.tagline : '🔒 ' + r.unlockStage + '단계 확장 시 해금') + '</small></div>' +
        '<span class="rb-price">₩' + fmt(r.price) + '</span>' +
        '<span class="rb-tag' + (on ? ' on' : '') + '">' + (on ? '해금됨' : '🔒 ' + r.unlockStage + '단계 확장 시 해금') + '</span></div>' +
        '<div class="rb-row"><span class="rb-l">재료</span><span class="rb-ings">' + ings + '</span></div>' +
        '<div class="rb-row"><span class="rb-l">도구</span><span class="rb-tool">' + cw + ' · ' + r.cookTime.toFixed(1) + '초</span><span class="rb-l" style="margin-left:8px">순서</span><span class="rb-flow">' + flow + '</span></div>' +
        (r.bookTip ? '<div class="rb-tip">💡 ' + r.bookTip + '</div>' : '') +
        '</div>';
    });
    h += '<div class="rb-card soon"><div class="rb-head"><span class="rb-ic">➕</span><div class="rb-t"><b>새 레시피 계속 추가 예정</b><small>레시피는 데이터로 관리되어 업데이트마다 한 접시씩 늘어나요</small></div></div></div>';
    panelBody.innerHTML = h;
  }

  /* =====================================================
     🌙 영업 마감 · DAY N 정산 (23:59 자동 / 가게 관리의 '오늘 영업 마감' 버튼)
     ===================================================== */
  function openDayClose() {
    if (TUT.active || R.modal === 'dayClose') return;
    if (MULTI.active && !MULTI.host) { sendIntent('nextDay'); return; }
    S.dailyWages = staffWages();
    openModal('dayClose');
    sfx('bell');
  }
  function nextDay(remote) {
    if (TUT.active) return;
    if (MULTI.active && !MULTI.host && !remote) { sendIntent('nextDay'); return; }
    // v1.1.1: 아르바이트 하루 급여는 영업 마감 정산에서 차감
    const wages = S.dailyWages || staffWages();
    if (wages > 0) S.money = Math.max(0, S.money - wages);
    S.dailyWages = 0;
    S.day += 1; S.clock = 0; // DAY N+1 · 00:00 부터 24시간 영업 다시 시작
    S.dailyServed = 0; S.dailyRevenue = 0; S.dailyTips = 0;
    S.plates = S.plateTotal; S.clean = 100; // 새 날: 모든 접시를 깨끗이 씻어 더미에 채워 둔다
    R.modal = null; R.modalArg = null; R.confirmReset = false; R.celebrate = false;
    modalEl.classList.add('hidden');
    world.buildStage(S.stage, S.up);
    initRuntime(); // 남아 있던 빈 접시·테이블·손님 정리
    R.held = null; R.washT = 0; R.washBackup = null;
    R.spawnT = 4.0; R.firstOrder = S.served === 0;
    if (!remote) { R.player.x = 1.15; R.player.z = 3.45; R.player.yaw = 0.32; R.player.pitch = -0.05; R.player.vx = 0; R.player.vz = 0; }
    if (world.setTimeOfDay) world.setTimeOfDay(S.clock, true);
    saveNow();
    sfx('upgrade'); flash();
    updateFocus();
    updateHUD(0);
  }
  function renderDayClose() {
    const wages = S.dailyWages || staffWages();
    panelTitle.textContent = '🌙 ' + S.shopName + ' · DAY ' + S.day + ' 영업 마감';
    const rating = (S.sat / 20).toFixed(1);
    const net = S.dailyRevenue + S.dailyTips - wages;
    panelBody.innerHTML =
      '<div class="td-wrap">' +
      '<div class="td-hero">🌙</div>' +
      '<div class="td-main">' +
      '<h2>' + esc(S.shopName) + ' · DAY ' + S.day + ' 영업 마감!</h2>' +
      '<p>오늘 하루도 수고했어요. 정산하고 내일을 맞이해요.</p>' +
      '<div class="dc-stats">' +
      '<div class="dc-stat"><small>오늘 서빙</small><b>' + S.dailyServed + '접시</b></div>' +
      '<div class="dc-stat"><small>오늘 매출</small><b>₩' + fmt(S.dailyRevenue) + '</b></div>' +
      '<div class="dc-stat"><small>받은 팁</small><b>₩' + fmt(S.dailyTips) + '</b></div>' +
      '<div class="dc-stat"><small>현재 평점</small><b>★ ' + rating + '</b></div>' +
      '</div>' +
      '<div class="dc-wages">💼 직원 급여 <b>-₩' + fmt(wages) + '</b>' + (wages > 0 ? ' (' + wageDetail() + ')' : ' · 아르바이트 없음') + ' → 오늘 순이익 <b class="net">₩' + fmt(Math.max(0, net)) + '</b> <small>(다음 날 시작 시 자금에서 차감)</small></div>' +
      '<div class="td-note">💡 내일은 <b>DAY ' + (S.day + 1) + ' · 00:00</b>부터 다시 문을 열어요. 오늘의 서빙·매출·팁 기록은 새 날에 다시 0으로 시작하고, 접시는 모두 깨끗이 씻겨 더미로 돌아와요.</div>' +
      '</div></div>' +
      '<div class="td-btns"><button class="btn primary big" data-act="nextDay">🌅 다음 날 시작 · DAY ' + (S.day + 1) + ' · 00:00</button></div>';
  }

  function renderTutDone() {
    panelTitle.textContent = '🎓 튜토리얼 완료!';
    let li = '';
    TUT_DONE_LIST.forEach(function (s) { li += '<li>' + s + '<b>✓</b></li>'; });
    panelBody.innerHTML =
      '<div class="td-wrap">' +
      '<div class="td-hero">🎓</div>' +
      '<div class="td-main">' +
      '<h2>튜토리얼 완료!</h2>' +
      '<p>냉장고 → 화구 → 접시 → 서빙 → 설거지, 계란후라이 한 접시 영업을 끝까지 해냈어요!</p>' +
      '<ul class="td-list">' + li + '</ul>' +
      '<div class="td-note">💡 튜토리얼은 연습용이에요. 저장된 가게(돈 · 단계 · 업그레이드 · 평판)는 그대로 남아 있어요.</div>' +
      '</div></div>' +
      '<div class="td-btns">' +
      '<button class="btn primary big" data-act="tutStartNormal">▶ 영업 시작하기</button>' +
      '<button class="btn ghost" data-act="tutRetry">↻ 다시 해보기</button>' +
      '</div>';
  }

  /* =====================================================
     👤 공용 계정 (@아이디) — 저사양 FPS 와 같은 계정
     ===================================================== */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function cssColor(n) { return '#' + ('000000' + ((n | 0) >>> 0).toString(16)).slice(-6); }

  function syncAccountState() {
    const s = AUTH ? AUTH.session() : null;
    ACCT.signedIn = !!(s && s.username && s.token);
    ACCT.username = ACCT.signedIn ? s.username : '';
    updateAcctBadges();
  }
  function updateAcctBadges() {
    const ta = $('titleAcct');
    if (ta) { ta.textContent = ACCT.signedIn ? ('@' + ACCT.username) : '👤 게스트'; ta.classList.toggle('on', ACCT.signedIn); }
    const ha = $('hudAcct');
    if (ha) { if (ACCT.signedIn) { setText(ha, '@' + ACCT.username); ha.classList.remove('off'); } else ha.classList.add('off'); }
    const hm = $('hudMulti');
    if (hm) {
      if (MULTI.active) {
        setText(hm, '👥 ' + MULTI.code + ' · ' + Math.max(1, MULTI.peers.length) + '명' + (MULTI.host ? ' 👑' : ''));
        hm.classList.remove('off');
      } else hm.classList.add('off');
    }
  }

  function resetStateDefaults() {
    S.money = 0; S.stage = 1; S.up = { speed: 0, interior: 0 }; S.served = 0; S.sat = 70;
    S.day = 1; S.clock = DAY_START_MIN; S.dailyServed = 0; S.dailyRevenue = 0; S.dailyTips = 0; S.dailyWages = 0;
    S.shopName = D.SHOP_NAME_DEFAULT || '저사양 키친';
    S.plates = 4; S.plateTotal = 4; S.clean = 100; S.staff = { server: false, washer: false };
    hasSave = false; localSavedAt = 0;
    if (world && world.setShopName) world.setShopName(S.shopName);
  }
  function rebuildWorldFromState() {
    R.firstOrder = S.served === 0;
    if (world.setShopName) world.setShopName(S.shopName);
    world.buildStage(S.stage, S.up);
    initRuntime();
    R.held = null; R.washT = 0; R.washBackup = null;
    if (world.setTimeOfDay) world.setTimeOfDay(S.clock, true);
    refreshTitle(); updateFocus(); updateHUD(0);
  }
  function applyAccountWorld() {
    if (TUT.active || MULTI.active) return;
    resetStateDefaults();
    hasSave = loadSave();
    rebuildWorldFromState();
    saveNow();
  }

  function afterAuthChange() {
    syncAccountState();
    if (MULTI.active) {
      // 방 안에서는 내 이름만 바뀐다 (방 상태는 그대로)
      if (MULTI.net) MULTI.net.updateMe({ name: myDisplayName(), color: myColor() });
      updateAcctBadges();
      if (R.modal === 'account') renderAccount();
      if (R.modal === 'settings') renderSettings();
      return;
    }
    applyAccountWorld();
    if (ACCT.signedIn) {
      ACCT.cloudTxt = '불러오는 중…';
      AUTH.cloudLoad().then(function (res) {
        if (res && res.ok) {
          if (res.save && typeof res.save === 'object' && Object.keys(res.save).length) {
            const cs = +res.save.savedAt || 0;
            if (cs >= (localSavedAt || 0)) {
              applySaveObject(res.save);
              hasSave = true;
              rebuildWorldFromState();
              ACCT.cloudTxt = '클라우드에서 불러옴';
            } else { ACCT.cloudTxt = '이 기기 저장이 더 최신'; cloudDirty = true; }
          } else { ACCT.cloudTxt = '클라우드 저장 준비됨'; if (hasSave) cloudDirty = true; }
        } else if (res && (res.noSchema || AUTH.cloudState() === 'unavailable')) {
          ACCT.cloudTxt = 'SQL 설정 전 · 이 기기에만 저장';
        } else {
          ACCT.cloudTxt = (res && res.error) || '클라우드 연결 실패 · 이 기기에 저장';
        }
        if (R.modal === 'account') renderAccount();
        if (R.modal === 'settings') renderSettings();
      });
    }
  }

  function acctLogin() {
    if (ACCT.busy) return;
    const uEl = $('acctUser'), pEl = $('acctPass');
    ACCT.msg = ''; ACCT.msgKind = ''; ACCT.busy = true; renderAccount();
    AUTH.login(uEl ? uEl.value : '', pEl ? pEl.value : '').then(function (res) {
      ACCT.busy = false;
      if (res && res.ok) { ACCT.msg = ''; afterAuthChange(); sfx('upgrade'); }
      else { ACCT.msg = (res && res.error) || '로그인하지 못했어요'; ACCT.msgKind = 'err'; }
      if (R.modal === 'account') renderAccount();
    });
  }
  function acctRegister() {
    if (ACCT.busy) return;
    const uEl = $('acctUser'), pEl = $('acctPass'), nEl = $('acctNick');
    ACCT.msg = ''; ACCT.msgKind = ''; ACCT.busy = true; renderAccount();
    AUTH.register(uEl ? uEl.value : '', pEl ? pEl.value : '', nEl ? nEl.value : '').then(function (res) {
      ACCT.busy = false;
      if (res && res.ok) { ACCT.msg = ''; afterAuthChange(); sfx('upgrade'); }
      else { ACCT.msg = (res && res.error) || '가입하지 못했어요'; ACCT.msgKind = 'err'; }
      if (R.modal === 'account') renderAccount();
    });
  }
  function acctLogout() {
    AUTH.clear();
    ACCT.msg = '로그아웃했어요 — 이제 게스트로 이 기기에만 저장돼요'; ACCT.msgKind = 'ok'; ACCT.tab = 'login'; ACCT.cloudTxt = '';
    afterAuthChange();
    if (R.modal === 'account') renderAccount();
    if (R.modal === 'settings') renderSettings();
    sfx('whoosh');
  }
  function acctGuest() {
    AUTH.clear(); AUTH.setGuestFlag(true);
    ACCT.msg = '게스트로 시작해요 — 이 기기에만 저장돼요'; ACCT.msgKind = 'ok';
    afterAuthChange();
    if (R.modal === 'account') renderAccount();
    sfx('pick');
  }
  function acctCloudNow() {
    if (!ACCT.signedIn) return;
    if (AUTH.cloudState() === 'unavailable') { ACCT.cloudTxt = 'SQL 설정 전 · 이 기기에만 저장'; renderAccount(); return; }
    ACCT.cloudTxt = '올리는 중…'; renderAccount();
    AUTH.cloudSave(buildSaveObject()).then(function (res) {
      if (res && res.ok) { ACCT.cloudTxt = '클라우드 저장 완료'; cloudDirty = false; }
      else if (AUTH.cloudState() === 'unavailable') ACCT.cloudTxt = 'SQL 설정 전 · 이 기기에만 저장';
      else ACCT.cloudTxt = (res && res.error) || '올리지 못했어요';
      renderAccount();
    });
  }

  function renderAccount() {
    panelTitle.textContent = '👤 계정';
    let h = '';
    if (ACCT.signedIn) {
      const cs = AUTH.cloudState();
      const cloudTxt = ACCT.cloudTxt || (cs === 'ok' ? '켜짐 · 가게 진행이 계정에 저장돼요' : (cs === 'unavailable' ? 'SQL 설정 전 · 이 기기에만 저장' : '확인 중…'));
      h += '<div class="acct-card"><div class="acct-ava">👤</div><div class="acct-info"><b>@' + esc(ACCT.username) + '</b><small>저사양 공용 계정 · 로그인됨 (저사양 FPS와 같은 계정)</small></div></div>' +
        '<div class="set-row inline"><div class="set-label">☁️ 클라우드 저장<small>' + esc(cloudTxt) + '</small></div><span class="cloud-dot ' + (cs === 'ok' ? 'on' : 'off') + '">' + (cs === 'ok' ? '켜짐' : (cs === 'unavailable' ? '기기 저장' : '…')) + '</span></div>' +
        '<div class="acct-btns"><button class="btn sm" data-act="acctSyncNow">☁ 지금 동기화</button><button class="btn sm multi" data-act="multiFromAcct">👥 멀티플레이</button><button class="btn sm danger" data-act="acctLogout">로그아웃</button></div>' +
        '<p class="p-dim">로그인하면 이 계정의 가게 진행을 이 기기와 클라우드(cook_saves)에 저장해요. 게스트로 돌아가려면 로그아웃하세요.</p>';
    } else {
      const tab = ACCT.tab || 'login';
      h += '<div class="tabs"><button class="tab' + (tab === 'login' ? ' on' : '') + '" data-act="acctTab" data-tab="login">로그인</button>' +
        '<button class="tab' + (tab === 'register' ? ' on' : '') + '" data-act="acctTab" data-tab="register">회원가입</button>' +
        '<button class="tab' + (tab === 'guest' ? ' on' : '') + '" data-act="acctTab" data-tab="guest">게스트</button></div>';
      if (tab === 'guest') {
        h += '<div class="acct-card guest"><div class="acct-ava">🎮</div><div class="acct-info"><b>게스트</b><small>로그인 없이 · 이 기기에만 저장</small></div></div>' +
          '<p class="p-dim">게스트는 계정 없이 바로 놀 수 있어요. 저장은 이 기기의 브라우저에만 남고, 멀티플레이 방에도 게스트 이름으로 들어갈 수 있어요.</p>' +
          '<div class="acct-btns"><button class="btn primary" data-act="acctGuest">🎮 게스트로 시작하기</button></div>';
      } else if (tab === 'register') {
        h += '<div class="acct-form">' +
          '<label class="af-l">아이디</label><div class="af-wrap"><span>@</span><input id="acctUser" class="af-inp" type="text" maxlength="20" autocomplete="username" autocapitalize="off" spellcheck="false" placeholder="영문 소문자·숫자 2~20자"></div>' +
          '<label class="af-l">비밀번호</label><input id="acctPass" class="af-inp" type="password" maxlength="64" autocomplete="new-password" placeholder="4자 이상">' +
          '<label class="af-l">닉네임 <small>(선택)</small></label><input id="acctNick" class="af-inp" type="text" maxlength="12" placeholder="12자까지">' +
          '<button class="btn primary" data-act="acctRegister"' + (ACCT.busy ? ' disabled' : '') + '>' + (ACCT.busy ? '만드는 중…' : '계정 만들기') + '</button></div>' +
          '<p class="p-dim">저사양 FPS와 같은 계정이에요. 여기서 만든 계정으로 저사양 FPS에도 로그인할 수 있어요.</p>';
      } else {
        h += '<div class="acct-form">' +
          '<label class="af-l">아이디</label><div class="af-wrap"><span>@</span><input id="acctUser" class="af-inp" type="text" maxlength="20" autocomplete="username" autocapitalize="off" spellcheck="false" placeholder="denput"></div>' +
          '<label class="af-l">비밀번호</label><input id="acctPass" class="af-inp" type="password" maxlength="64" autocomplete="current-password" placeholder="비밀번호">' +
          '<button class="btn primary" data-act="acctLogin"' + (ACCT.busy ? ' disabled' : '') + '>' + (ACCT.busy ? '로그인 중…' : '로그인') + '</button></div>' +
          '<p class="p-dim">저사양 FPS의 @아이디·비밀번호를 그대로 써요. 여러 기기에서 동시에 로그인돼요.</p>';
      }
    }
    if (ACCT.msg) h += '<div class="acct-msg ' + (ACCT.msgKind === 'err' ? 'err' : 'ok') + '">' + esc(ACCT.msg) + '</div>';
    panelBody.innerHTML = h;
  }

  /* =====================================================
     👥 멀티플레이 — 4자리 코드 · 드롭인/아웃 · 호스트 승계
     ===================================================== */
  let guestTag = 0;
  function myDisplayName() {
    if (ACCT.signedIn) return '@' + ACCT.username;
    if (!guestTag) guestTag = 100 + Math.floor(Math.random() * 900);
    return '게스트' + guestTag;
  }
  function myColor() {
    const s = myDisplayName();
    let h2 = 0; for (let i = 0; i < s.length; i++) h2 = (h2 * 31 + s.charCodeAt(i)) >>> 0;
    return NET_FACTORY.CHEF_COLORS[h2 % NET_FACTORY.CHEF_COLORS.length];
  }
  function roomKey(code) { return ROOM_KEY_PREFIX + String(code); }
  let roomLocalT = 0;
  function saveRoomLocal(snap, forceWrite) {
    if (!MULTI.code || !snap) return;
    MULTI.lastSnap = snap; MULTI.lastSnapAt = Date.now();
    const now = performance.now();
    if (!forceWrite && now - roomLocalT < 1200) return;
    roomLocalT = now;
    try { localStorage.setItem(roomKey(MULTI.code), JSON.stringify({ snap: snap, at: Date.now() })); } catch (e) {}
  }
  function loadRoomLocal(code) {
    try {
      const raw = localStorage.getItem(roomKey(code));
      if (!raw) return null;
      const o = JSON.parse(raw);
      if (o && o.snap && typeof o.snap === 'object') return o.snap;
    } catch (e) {}
    return null;
  }
  function roomNameOf(uid) {
    for (let i = 0; i < MULTI.peers.length; i++) if (MULTI.peers[i].uid === uid) return MULTI.peers[i].name;
    if (MULTI.net && uid === MULTI.net.uid) return myDisplayName();
    return '@셰프';
  }

  function renderMulti() {
    panelTitle.textContent = '👥 멀티플레이';
    let h = '';
    if (MULTI.active) {
      const connected = !!(MULTI.net && MULTI.net.joined);
      let hostName = ''; let meIsHost = MULTI.host;
      for (let i = 0; i < MULTI.peers.length; i++) if (MULTI.peers[i].host) hostName = MULTI.peers[i].name;
      const ready = MULTI.host || MULTI.gotSnap || !MULTI.peers.some(function (p) { return !p.me; });
      h += '<div class="room-hero"><div class="room-code" id="roomCodeTxt">' + MULTI.code + '</div><div class="room-meta"><b>' + (meIsHost ? '👑 내가 방장' : ('👑 방장 ' + esc(hostName || '연결 중…'))) + '</b><small>' + (connected ? '🟢 연결됨' : '🟡 연결 중…') + ' · ' + Math.max(1, MULTI.peers.length) + '명 · 드롭인/아웃 언제든 OK</small></div></div>';
      h += '<ul class="room-players">';
      const list = MULTI.peers.length ? MULTI.peers : [{ uid: 'me', name: myDisplayName(), color: myColor(), host: true, me: true }];
      list.forEach(function (p) {
        h += '<li><span class="pdot" style="background:' + cssColor(p.color) + '"></span><b>' + esc(p.name) + '</b>' + (p.me ? '<em>나</em>' : '') + (p.host ? '<span class="crown">👑 방장</span>' : '') + '</li>';
      });
      h += '</ul>';
      h += '<div class="room-note">중간에 들어오고 나가도 괜찮아요. 방장이 나가면 남은 사람 중 한 명이 자동으로 방장을 이어받고, 한 명이라도 남아 있으면 방과 가게 상태(돈·화구·손님·시계)가 그대로 이어져요.</div>';
      if (MULTI.msg) h += '<div class="acct-msg err">' + esc(MULTI.msg) + '</div>';
      h += '<div class="multi-row">' +
        (R.mode === 'play' ? '<button class="btn primary" data-act="multiClose">▶ 영업 계속</button>' : '<button class="btn primary" data-act="multiEnter"' + (ready ? '' : ' disabled') + '>' + (ready ? '▶ 영업 시작' : '상태 받는 중…') + '</button>') +
        '<button class="btn" data-act="multiLeave">🚪 방 나가기</button></div>';
    } else {
      h += '<p class="p-dim">4자리 방 코드로 친구와 같은 식당을 함께 운영해요. 중간에 들어오고 나가도 저장되고, 한 명이라도 남아 있으면 연결이 끊기지 않아요.</p>';
      h += '<div class="multi-sec">' +
        '<div class="multi-row"><button class="btn primary" data-act="multiCreate">🏠 방 만들기</button><button class="btn" data-act="multiGuest">🎮 게스트 입장</button></div>' +
        '<div class="multi-join"><span class="hash">#</span><input id="multiCode" class="code-inp" type="tel" inputmode="numeric" maxlength="4" placeholder="0000" aria-label="4자리 방 코드"><button class="btn" data-act="multiJoin">🚪 코드 참가</button></div>' +
        '<div class="multi-name">내 이름: <b>' + esc(myDisplayName()) + '</b>' + (ACCT.signedIn ? ' <small>(계정 @' + esc(ACCT.username) + ')</small>' : ' <small>(게스트 · <button class="linkbtn" data-act="openAccount">로그인</button>)</small>') + '</div>' +
        (MULTI.msg ? '<div class="acct-msg err">' + esc(MULTI.msg) + '</div>' : '') +
        '</div>';
      h += '<div class="multi-list-h"><span>🌐 공개 방</span><button class="btn xs" data-act="multiRefresh">' + (AUTH.cloudState() === 'ok' ? '↻ 새로고침' : '🌐 공개 방 불러오기') + '</button></div>';
      h += '<div id="multiList" class="multi-list"><div class="multi-empty">' + (AUTH.cloudState() === 'ok' ? '불러오는 중…' : '공개 방 목록은 Supabase SQL(<b>cook_schema.sql</b>)을 실행하면 켜져요. 지금은 4자리 코드로 직접 참가하면 돼요!') + '</div></div>';
    }
    panelBody.innerHTML = h;
    if (!MULTI.active && AUTH.cloudState() === 'ok') fetchRoomList();
  }

  function fetchRoomList() {
    if (MULTI.roomListBusy) return;
    MULTI.roomListBusy = true;
    AUTH.roomsList().then(function (res) {
      MULTI.roomListBusy = false;
      const el = $('multiList'); if (!el) return;
      if (!res || !res.ok) {
        const why = (res && (res.noSchema || res.code === 'PGRST202')) || AUTH.cloudState() === 'unavailable'
          ? '공개 방 목록은 Supabase SQL(cook_schema.sql)을 실행하면 켜져요. 지금은 코드로 직접 참가하면 돼요!'
          : '목록을 불러오지 못했어요 — 코드로 직접 참가해 주세요.';
        el.innerHTML = '<div class="multi-empty">' + why + '</div>';
        return;
      }
      const rooms = res.rooms || [];
      if (!rooms.length) { el.innerHTML = '<div class="multi-empty">지금 열려 있는 공개 방이 없어요 — 🏠 방 만들기로 첫 방을 열어 보세요!</div>'; return; }
      let h = '';
      rooms.forEach(function (r) {
        const n = Math.max(1, +r.players || 1);
        h += '<div class="room-item"><span class="ri-code">' + esc(String(r.code)) + '</span><div class="ri-main"><b>' + esc(r.host || '방장') + '</b><small>' + n + '명 · ' + (r.day ? ('DAY ' + r.day) : '영업 중') + '</small></div><button class="btn xs" data-act="multiJoinCode" data-code="' + esc(String(r.code)) + '"' + (n >= 6 ? ' disabled' : '') + '>참가</button></div>';
      });
      el.innerHTML = h;
    });
  }

  function clearChefs() {
    Object.keys(MULTI.chefs).forEach(function (u) { try { MULTI.chefs[u].dispose(); } catch (e) {} });
    MULTI.chefs = {}; MULTI.poses = {};
  }
  function ensureChef(uid, pose, peer) {
    let c = MULTI.chefs[uid];
    if (!c) {
      c = world.createChef({
        uid: uid,
        name: (peer && peer.name) || (pose && pose.name) || roomNameOf(uid),
        color: (peer && peer.color != null) ? peer.color : (pose && pose.color),
        x: pose ? pose.x : 0, z: pose ? pose.z : 3, yaw: pose ? pose.yaw : 0, held: pose ? pose.held : null
      });
      MULTI.chefs[uid] = c;
    }
    return c;
  }

  function onPeersUpdate(list) {
    MULTI.peers = list || [];
    const myUid = MULTI.net ? MULTI.net.uid : null;
    const present = {};
    MULTI.peers.forEach(function (p) { present[p.uid] = p; });
    Object.keys(MULTI.chefs).forEach(function (u) {
      if (!present[u] || u === myUid) { try { MULTI.chefs[u].dispose(); } catch (e) {} delete MULTI.chefs[u]; delete MULTI.poses[u]; }
    });
    Object.keys(MULTI.helds || {}).forEach(function (u) { if (!present[u] && u !== myUid) delete MULTI.helds[u]; });
    MULTI.peers.forEach(function (p) {
      if (p.uid === myUid) return;
      const chef = MULTI.chefs[p.uid];
      if (chef) chef.setName(p.name);
      else if (MULTI.poses[p.uid]) ensureChef(p.uid, MULTI.poses[p.uid], p);
    });
    MULTI.helds = MULTI.helds || {};
    updateAcctBadges();
    if (R.modal === 'multi') renderMulti();
  }

  function onHostChanged(newHost, oldHost, isMe) {
    MULTI.hostId = newHost;
    MULTI.host = !!isMe;
    if (isMe) {
      MULTI.awaitSnapFrom = null;
      MULTI.rev = Math.max(MULTI.rev, 1) + 1;
      if (oldHost == null) {
        // 방을 처음 열었다 / 빈 방에 들어왔다 → 저장된 방 상태가 있으면 이어받고 없으면 새 식당
        MULTI.gotSnap = true;
        restoreRoomOrFresh();
      }
      broadcastState(true);
      if (R.mode === 'play') sfx('upgrade');
      MULTI.msg = oldHost ? '👑 방장이 나가서 내가 새 방장이 됐어요 — 방은 그대로 이어져요' : '';
      if (R.modal === 'multi') renderMulti();
    } else {
      // 방장이 바뀜 → 새 방장의 첫 스냅샷은 rev 와 무관하게 받아들인다 (이전 방장 rev 보다 낮을 수 있음)
      MULTI.awaitSnapFrom = newHost || null;
      MULTI.msg = oldHost ? '👑 방장이 나가서 새 방장이 이어받는 중…' : '';
    }
    updateAcctBadges();
  }

  function restoreRoomOrFresh() {
    const code = MULTI.code;
    const local = loadRoomLocal(code);
    if (local) { applyRemoteState(local, true); MULTI.msg = ''; return; }
    // 새 방: 1단계 새 식당 (내 1인 저장은 건드리지 않음)
    S.money = 0; S.stage = 1; S.up = { speed: 0, interior: 0 }; S.served = 0; S.sat = 70;
    S.day = 1; S.clock = DAY_START_MIN; S.dailyServed = 0; S.dailyRevenue = 0; S.dailyTips = 0; S.dailyWages = 0;
    S.shopName = D.SHOP_NAME_DEFAULT || '저사양 키친';
    S.plates = 4; S.plateTotal = 4; S.clean = 100; S.staff = { server: false, washer: false };
    if (world && world.setShopName) world.setShopName(S.shopName);
    R.firstOrder = true;
    world.buildStage(1, S.up); initRuntime(); R.held = null; R.washT = 0; R.washBackup = null;
    if (world.setTimeOfDay) world.setTimeOfDay(S.clock, true);
    // 클라우드(cook_rooms)에 저장된 방 상태가 있으면 이어받기 — 0명이어도 영속 (SQL 적용 시)
    if (MULTI.cloudQueryTried) return;
    MULTI.cloudQueryTried = true;
    if (AUTH.cloudState() !== 'ok') return;
    AUTH.roomGet(code).then(function (res) {
      if (res && res.ok && res.room && res.room.state && res.room.state.S && MULTI.active && MULTI.code === code && MULTI.host) {
        const at = +res.room.updated_at_ms || 0;
        if (at >= MULTI.lastSnapAt) { applyRemoteState(res.room.state, true); broadcastState(true); }
      }
    });
  }

  function enterRoom(code, opts) {
    opts = opts || {};
    code = String(code || '').replace(/\D/g, '').slice(0, 4);
    if (code.length !== 4) { MULTI.msg = '4자리 숫자 방 코드를 입력해 주세요'; if (R.modal === 'multi') renderMulti(); return false; }
    if (TUT.active) exitTutorial();
    if (MULTI.net) { try { MULTI.net.leave(); } catch (e) {} }
    clearChefs();
    MULTI.active = true; MULTI.code = code; MULTI.host = false; MULTI.hostId = null; MULTI.rev = 0;
    MULTI.peers = []; MULTI.poses = {}; MULTI.helds = {}; MULTI.lastSnap = null; MULTI.lastSnapAt = 0;
    MULTI.gotSnap = false; MULTI.cloudQueryTried = false; MULTI.msg = ''; MULTI.connecting = true;
    MULTI.awaitAckId = 0; MULTI.lastAck = null; MULTI.heldGuardUntil = 0; MULTI.cloudT = 0; MULTI.cloudBusy = false; MULTI.cloudOff = false;
    MULTI.lastSnapBody = ''; MULTI.lastSnapSentAt = 0; MULTI.lastPoseKey = ''; MULTI.lastPoseSentAt = 0;
    if (MULTI.stateTimer) { clearInterval(MULTI.stateTimer); MULTI.stateTimer = null; }
    // rAF 이 멈추거나 느려지는 환경(백그라운드 등)에서도 방장 스냅샷이 계속 나가게
    MULTI.stateTimer = setInterval(function () {
      if (MULTI.active && MULTI.host && MULTI.net && MULTI.net.joined) broadcastState();
    }, 350);
    const net = NET_FACTORY.create();
    MULTI.net = net;
    net.join(code, { name: myDisplayName(), color: myColor() }, {
      onJoined: function () { MULTI.connecting = false; updateAcctBadges(); if (R.modal === 'multi') renderMulti(); },
      onPeers: onPeersUpdate,
      onHostChange: onHostChanged,
      onNeedState: function () { if (MULTI.host) broadcastState(true); },
      onState: function (snap) { applyRemoteState(snap, false); },
      onPose: applyRemotePose,
      onIntent: hostApplyIntent,
      onError: function (m) { MULTI.msg = m; if (R.modal === 'multi') renderMulti(); }
    });
    updateAcctBadges();
    if (R.modal === 'multi') renderMulti();
    return true;
  }

  function leaveRoom(silent) {
    if (!MULTI.active) return;
    if (MULTI.lastSnap) saveRoomLocal(MULTI.lastSnap, true);
    if (MULTI.host) cloudRoomPush();
    if (MULTI.net) { try { MULTI.net.leave(); } catch (e) {} }
    if (MULTI.stateTimer) { clearInterval(MULTI.stateTimer); MULTI.stateTimer = null; }
    clearChefs();
    MULTI.active = false; MULTI.code = null; MULTI.net = null; MULTI.host = false; MULTI.hostId = null;
    MULTI.peers = []; MULTI.poses = {}; MULTI.helds = {}; MULTI.lastSnap = null; MULTI.lastSnapAt = 0; MULTI.msg = ''; MULTI.gotSnap = false;
    document.body.classList.remove('multi');
    if (!silent) {
      resetStateDefaults();
      hasSave = loadSave();
      rebuildWorldFromState();
      R.player.x = 1.15; R.player.z = 3.45; R.player.yaw = 0.32; R.player.pitch = -0.05; R.player.vx = 0; R.player.vz = 0;
      if (R.mode === 'play') showTitle();
      if (R.modal === 'multi') renderMulti();
    }
    updateAcctBadges();
  }

  function enterMultiPlay() {
    if (!MULTI.active) return;
    A.unlock(); A.setMuted(!S.settings.sound);
    R.modal = null; R.modalArg = null; R.confirmReset = false; R.celebrate = false;
    modalEl.classList.add('hidden');
    R.mode = 'play';
    titleEl.classList.add('hidden'); hud.classList.remove('off');
    document.body.classList.add('multi');
    R.player.x = 1.15; R.player.z = 3.45; R.player.yaw = 0.32; R.player.pitch = -0.05; R.player.vx = 0; R.player.vz = 0;
    R.spawnT = 3.2;
    sfx('whoosh'); updateFocus(); updateHUD(0); updateAcctBadges();
  }

  function broadcastState(force) {
    if (!MULTI.active || !MULTI.host || !MULTI.net || !MULTI.net.joined) return;
    const now = performance.now();
    const snap = serializeState();
    if (MULTI.lastAck) { snap.ack = MULTI.lastAck; MULTI.lastAck = null; force = true; }
    const body = JSON.stringify(snap);
    // 바뀐 게 없으면 1.2초에 한 번만 (Realtime 메시지량 절약)
    if (!force && MULTI.lastSnapBody === body && now - (MULTI.lastSnapSentAt || 0) < 1200) return;
    MULTI.lastSnapBody = body; MULTI.lastSnapSentAt = now;
    MULTI.rev++;
    snap.rev = MULTI.rev; snap.from = MULTI.net.uid; snap.t = Date.now(); snap.players = MULTI.peers.length || 1;
    MULTI.net.sendState(snap);
    saveRoomLocal(snap);
  }

  function serializeState() {
    const tables = [];
    for (let t = 0; t < 6; t++) {
      const T = R.tables[t], c = T.cust;
      let cust = null;
      if (c) cust = { ph: c.phase, x: +c.g.position.x.toFixed(2), z: +c.g.position.z.toFixed(2), ry: +c.g.rotation.y.toFixed(2), mood: c.mood || 'normal', bub: c.bub || null };
      tables.push({ s: T.state, o: T.order, p: +T.patience.toFixed(3), e: +T.eatT.toFixed(2), d: T.dirtyOnTable ? 1 : 0, pay: T.pay | 0, tip: T.tip | 0, dish: T.dish || null, cust: cust });
    }
    const helds = {};
    Object.keys(MULTI.helds).forEach(function (u) { helds[u] = MULTI.helds[u] || null; });
    if (MULTI.net) helds[MULTI.net.uid] = R.held ? JSON.parse(JSON.stringify(R.held)) : null;
    return {
      S: { money: S.money, stage: S.stage, up: { speed: S.up.speed, interior: S.up.interior }, served: S.served, sat: +S.sat.toFixed(1), day: S.day, clock: +S.clock.toFixed(1), dailyServed: S.dailyServed, dailyRevenue: S.dailyRevenue, dailyTips: S.dailyTips,
        dailyWages: S.dailyWages | 0, shopName: S.shopName, plates: S.plates | 0, plateTotal: S.plateTotal | 0, clean: +S.clean.toFixed(1), staff: { server: !!S.staff.server, washer: !!S.staff.washer } },
      burners: R.burners.map(function (b) { return { c: b.contents.slice(), ph: b.phase, rid: b.recipeId, pr: +b.progress.toFixed(3), cw: b.cookware, ms: b.missing }; }),
      board: { i: R.board.item, ch: R.board.chops },
      tables: tables,
      slots: R.slots.map(function (x) { return x ? JSON.parse(JSON.stringify(x)) : null; }),
      sinkDirty: R.sinkDirty | 0,
      spawnT: +R.spawnT.toFixed(2), firstOrder: R.firstOrder ? 1 : 0, helds: helds
    };
  }

  function applyRemoteState(snap, force) {
    if (!snap || !snap.S) return;
    if (!force) {
      if (MULTI.host) return;
      if (MULTI.awaitSnapFrom && snap.from === MULTI.awaitSnapFrom) { MULTI.awaitSnapFrom = null; }
      else if (snap.rev && snap.rev < MULTI.rev) return;
    }
    const firstSnap = !MULTI.gotSnap;
    MULTI.gotSnap = true;
    if (firstSnap && R.modal === 'multi') renderMulti(); // '상태 받는 중…' 버튼을 '▶ 영업 시작'으로
    MULTI.rev = snap.rev || MULTI.rev;
    const s = snap.S;
    const stageChanged = (s.stage !== S.stage) || (s.up && (s.up.speed !== S.up.speed || s.up.interior !== S.up.interior));
    S.money = Math.max(0, s.money | 0); S.served = Math.max(0, s.served | 0); S.sat = clamp(+s.sat || 0, 0, 100);
    S.day = Math.max(1, s.day | 0); S.clock = clamp(+s.clock || 0, 0, 1440);
    S.dailyServed = Math.max(0, s.dailyServed | 0); S.dailyRevenue = Math.max(0, s.dailyRevenue | 0); S.dailyTips = Math.max(0, s.dailyTips | 0);
    S.stage = (s.stage === 2 || s.stage === 3) ? s.stage : 1;
    if (s.up) { S.up.speed = s.up.speed | 0; S.up.interior = s.up.interior | 0; }
    if (s.shopName && s.shopName !== S.shopName) { S.shopName = normalizeShopName(s.shopName); if (world.setShopName) world.setShopName(S.shopName); }
    if (s.plates != null) S.plates = clamp(s.plates | 0, 0, 10);
    if (s.plateTotal != null) S.plateTotal = clamp(s.plateTotal | 0, 0, 10);
    if (s.clean != null) S.clean = clamp(+s.clean || 0, 0, 100);
    if (s.dailyWages != null) S.dailyWages = Math.max(0, s.dailyWages | 0);
    if (s.staff) S.staff = { server: !!s.staff.server, washer: !!s.staff.washer };
    if (snap.slots) { for (let i = 0; i < 6; i++) { const it = snap.slots[i] || null; const cur = R.slots[i]; if (JSON.stringify(cur) !== JSON.stringify(it)) { R.slots[i] = it ? Object.assign({}, it) : null; world.setCounterSlot(i, R.slots[i]); } } }
    if (snap.sinkDirty != null && (snap.sinkDirty | 0) !== R.sinkDirty) { R.sinkDirty = clamp(snap.sinkDirty | 0, 0, 8); world.setSinkDirty(R.sinkDirty); }
    if (stageChanged) { world.buildStage(S.stage, S.up); for (let t = 0; t < 6; t++) R.tables[t]._dishKey = ''; for (let i = 0; i < 6; i++) world.setCounterSlot(i, R.slots[i]); world.setSinkDirty(R.sinkDirty); world.setPlateStack(S.plates); staffRebuildAfterStageChange(); }
    R.spawnT = snap.spawnT != null ? +snap.spawnT : R.spawnT;
    R.firstOrder = !!snap.firstOrder;
    if (snap.burners) for (let i = 0; i < 3; i++) {
      const nb = snap.burners[i]; if (!nb) continue; const B = R.burners[i];
      B.contents = (nb.c || []).slice(); B.phase = nb.ph; B.recipeId = nb.rid; B.progress = +nb.pr || 0; B.cookware = nb.cw || 'pan'; B.missing = nb.ms || '';
    }
    if (snap.board) {
      if (snap.board.i !== R.board.item || snap.board.ch !== R.board.chops) {
        if (snap.board.ch > R.board.chops) world.playChop();
        R.board.item = snap.board.i; R.board.chops = snap.board.ch;
      }
    }
    for (let t = 0; t < 6; t++) {
      const nt = snap.tables && snap.tables[t]; if (!nt) continue;
      const T = R.tables[t];
      T.state = nt.s; T.order = nt.o; T.patience = +nt.p || 0; T.eatT = +nt.e || 0; T.dirtyOnTable = !!nt.d; T.pay = nt.pay | 0; T.tip = nt.tip | 0; T.dish = nt.dish || null;
      const wantDish = nt.d ? 'dirty' : (nt.dish ? JSON.stringify(nt.dish) : '');
      if (T._dishKey !== wantDish) {
        T._dishKey = wantDish;
        if (nt.d) world.setTableDish(t, { id: 'dirty_plate' });
        else if (nt.dish) world.setTableDish(t, nt.dish);
        else world.setTableDish(t, null);
      }
      const cs = nt.cust;
      let c = T.cust;
      if (cs && !c) {
        c = world.createCustomer(); c.phase = cs.ph; c.wp = 0; c.wps = []; c.tut = false;
        c.g.position.set(cs.x, cs.ph === 'seated' ? -0.1 : 0, cs.z); c.g.rotation.y = cs.ry || 0;
        if (cs.ph === 'seated') c.legs.forEach(function (l) { l.visible = false; });
        c._seated = cs.ph === 'seated'; c._bubKey = '';
        R.custs.push(c); T.cust = c; T.lastDrawn = -1;
      }
      if (!cs && c) {
        const i = R.custs.indexOf(c); if (i >= 0) R.custs.splice(i, 1);
        try { c.dispose(); } catch (e) {}
        T.cust = null;
      }
      if (cs && c) {
        c.rx = cs.x; c.rz = cs.z; c.rry = cs.ry || 0; c.rphase = cs.ph; c.phase = cs.ph;
        const seated = cs.ph === 'seated';
        if (c._seated !== seated) { c._seated = seated; c.legs.forEach(function (l) { l.visible = !seated; }); if (seated) c.g.position.y = -0.1; }
        if (c.setMood) c.setMood(cs.mood || 'normal');
        const bk = cs.bub ? JSON.stringify(cs.bub) : '';
        if (bk !== c._bubKey) { c._bubKey = bk; if (cs.bub) c.setBubble(cs.bub); else c.setBubble(null); }
        if (seated) { c.g.position.x = cs.x; c.g.position.z = cs.z; c.g.position.y = -0.1; c.g.rotation.y = cs.ry || 0; }
      }
    }
    // 내가 든 것 / 남이 든 것
    if (snap.helds && MULTI.net) {
      const myUid = MULTI.net.uid;
      let ackMine = false;
      if (snap.ack && snap.ack.from === myUid && snap.ack.id === MULTI.awaitAckId) {
        MULTI.awaitAckId = 0; MULTI.heldGuardUntil = 0; ackMine = true;
      }
      if (ackMine) {
        const h = snap.helds[myUid]; R.held = h ? Object.assign({}, h) : null;
      } else if (performance.now() >= MULTI.heldGuardUntil && Object.prototype.hasOwnProperty.call(snap.helds, myUid)) {
        const h = snap.helds[myUid];
        const cur = R.held ? JSON.stringify(R.held) : '';
        const nxt = h ? JSON.stringify(h) : '';
        if (cur !== nxt) R.held = h ? Object.assign({}, h) : null;
      }
      Object.keys(snap.helds).forEach(function (u) { if (u !== myUid) MULTI.helds[u] = snap.helds[u]; });
    }
    R.orderDirty = true;
    if (R.mode === 'play' && !R.modal) updateFocus();
  }

  function applyRemotePose(msg) {
    if (!msg || !msg.from) return;
    const myUid = MULTI.net ? MULTI.net.uid : null;
    if (msg.from === myUid) return;
    MULTI.poses[msg.from] = { x: +msg.x || 0, z: +msg.z || 0, yaw: +msg.yaw || 0, moving: !!msg.m, held: msg.held || null, name: msg.name, color: msg.color, t: performance.now() };
    if (MULTI.host) MULTI.helds[msg.from] = msg.held || null;
    const chef = ensureChef(msg.from, MULTI.poses[msg.from]);
    if (msg.name && chef.name !== msg.name) chef.setName(msg.name);
    chef.setTarget(+msg.x || 0, +msg.z || 0, +msg.yaw || 0, !!msg.m, msg.held || null);
  }

  function sendIntent(a, idx, extra) {
    if (!MULTI.active || !MULTI.net || MULTI.host) return;
    const id = ++MULTI.intentSeq;
    MULTI.awaitAckId = id;
    const it = { id: id, a: a, i: idx | 0, held: R.held ? Object.assign({}, R.held) : null };
    if (extra) Object.keys(extra).forEach(function (k) { it[k] = extra[k]; });
    MULTI.net.sendIntent(it);
    const btn = $('btnAct'); if (btn) { btn.classList.remove('nope'); void btn.offsetWidth; }
  }

  function hostApplyIntent(from, it) {
    if (!MULTI.active || !MULTI.host || !it) return;
    const myHeld = R.held;
    R.held = it.held ? Object.assign({}, it.held) : null;
    try {
      if (it.a === 'stove') {
        const a = stoveAction(it.i | 0); if (a && a.ok) a.run();
      } else if (it.a === 'board') {
        const a = boardAction(); if (a && a.ok) a.run();
      } else if (it.a === 'table') {
        const a = tableAction(it.i | 0); if (a && a.ok) a.run();
      } else if (it.a === 'buyStage') { buyStage(false, true); }
      else if (it.a === 'buyUp') { buyUpgrade(it.id, true); }
      else if (it.a === 'nextDay') { nextDay(true); }
      else if (it.a === 'slot') { const a = slotAction(it.i | 0); if (a && a.ok) a.run(); }
      else if (it.a === 'plates') { const a = platesAction(); if (a && a.ok) a.run(); }
      else if (it.a === 'trash') { trashHeld(); }
      else if (it.a === 'floorDrop') { doFloorDrop(true, it.x, it.z); }
      else if (it.a === 'shopName') { setShopName(it.name); }
      else if (it.a === 'buyPlate') { buyPlate(true); }
      else if (it.a === 'hireStaff') { hireStaff(it.role, true); }
      else if (it.a === 'fireStaff') { fireStaff(it.role, true); }
    } catch (e) {}
    MULTI.helds[from] = R.held ? Object.assign({}, R.held) : null;
    R.held = myHeld;
    MULTI.lastAck = { id: it.id | 0, from: from };
    broadcastState(true);
    updateFocus();
  }

  function cloudRoomPush() {
    if (!MULTI.active || !MULTI.host || MULTI.cloudOff || MULTI.cloudBusy || !MULTI.lastSnap) return;
    if (AUTH.cloudState() !== 'ok') return; // 클라우드 저장이 확인된 경우에만 방 상태를 서버에도 보관
    MULTI.cloudBusy = true;
    AUTH.roomSync(MULTI.code, myDisplayName(), Math.max(1, MULTI.peers.length), true, MULTI.lastSnap, ACCT.signedIn ? ACCT.username : null).then(function (res) {
      MULTI.cloudBusy = false;
      if (res && res.ok) { /* ok */ }
      else if (AUTH.cloudState() === 'unavailable') MULTI.cloudOff = true;
    });
  }
  function cloudRoomTick(dt) {
    if (!MULTI.active || !MULTI.host || MULTI.cloudOff) return;
    if (AUTH.cloudState() !== 'ok') return; // 클라우드 저장이 확인된 경우에만 방 상태를 서버에도 보관
    MULTI.cloudT += dt;
    if (MULTI.cloudT < 6) return;
    MULTI.cloudT = 0;
    cloudRoomPush();
  }

  function autoNextDay() {
    const wages = S.dailyWages || staffWages();
    if (wages > 0) S.money = Math.max(0, S.money - wages);
    S.dailyWages = 0;
    const keepPlates = S.plateTotal, keepClean = 100;
    S.day += 1; S.clock = 0; S.dailyServed = 0; S.dailyRevenue = 0; S.dailyTips = 0;
    S.plates = keepPlates; S.clean = keepClean;
    world.buildStage(S.stage, S.up);
    initRuntime();
    R.held = null; R.washT = 0; R.washBackup = null;
    R.spawnT = 4.0; R.firstOrder = S.served === 0;
    if (world.setTimeOfDay) world.setTimeOfDay(S.clock, true);
    flash(); updateFocus();
  }

  /* ---------- 모달 액션 ---------- */
  function openPicker(src) {
    openModal('picker', src === 'shelf' ? 'shelf' : 'fridge');
    sfx('fridge');
  }
  function pickItem(id) {
    const it = D.RAW[id];
    if (!it || it.stage > S.stage) return;
    setHeld({ id: id });
    sfx('fridge'); sfx('pick');
    closeModal();
  }

  function buyStage(force, remote) {
    if (MULTI.active && !MULTI.host && !remote) { sendIntent('buyStage'); return; }
    const next = D.STAGES[S.stage + 1];
    if (!next) return;
    if (!force) {
      if (S.money < next.price) { sfx('error'); return; }
      S.money -= next.price;
    }
    S.stage = next.n;
    // v1.1.1: 새 단계 접시 최대치(4 → 6 → 8)로 접시 전부를 깨끗한 더미로 채운다
    S.plateTotal = next.plates || Math.max(S.plateTotal, 4);
    S.plates = S.plateTotal;
    world.buildStage(S.stage, S.up);
    initRuntime();
    R.held = null;
    R.celebrate = true;
    sfx('upgrade');
    saveNow(); pulseMoney();
    if (R.modal === 'shop') renderShop();
    flash();
  }
  function buyUpgrade(id, remote) {
    if (MULTI.active && !MULTI.host && !remote) { sendIntent('buyUp', id); return; }
    const u = D.UPGRADES[id]; if (!u) return;
    const lv = S.up[id]; if (lv >= u.max) return;
    const price = u.cost[lv];
    if (S.money < price) { sfx('error'); return; }
    S.money -= price; S.up[id] = lv + 1;
    world.buildStage(S.stage, S.up);
    // v1.1.1: buildStage 가 동적 오브젝트를 새로 만들었으니 화면 상태(접시 더미·카운터 자리·얼룩·직원)를 다시 붙인다
    for (let i = 0; i < 6; i++) world.setCounterSlot(i, R.slots[i]);
    world.setPlateStack(S.plates);
    world.setSinkDirty(R.sinkDirty);
    R.messes.forEach(function (m) { m.id = world.addMess(m.x, m.z, m.kind === 'food' ? 'shards_food' : 'shards_only', m.recipe); });
    staffRebuildAfterStageChange();
    // 테이블 상태 유지: 가구만 다시 만들고 런타임은 그대로 (빈 접시 표시만 복원)
    for (let t = 0; t < 6; t++) { if (R.tables[t].dirtyOnTable && R.tables[t].state === 'dirty') world.setTableDish(t, { id: 'dirty_plate' }); else if (R.tables[t].dish) world.setTableDish(t, R.tables[t].dish); }
    sfx('upgrade'); pulseMoney(); saveNow(); if (R.modal === 'shop') renderShop(); flash();
  }
  function doReset() {
    if (TUT.active) return; // 튜토리얼 중에는 진짜 저장을 지우지 않는다
    if (MULTI.active) return; // 멀티 방에서는 방장만 방을 새로 시작할 수 있고, 저장 초기화는 막아 둔다
    try { localStorage.removeItem(currentSaveKey()); } catch (e) {}
    S.money = 0; S.stage = 1; S.up = { speed: 0, interior: 0 }; S.served = 0; S.sat = 70;
    S.day = 1; S.clock = DAY_START_MIN; S.dailyServed = 0; S.dailyRevenue = 0; S.dailyTips = 0; S.dailyWages = 0;
    S.shopName = D.SHOP_NAME_DEFAULT || '저사양 키친';
    S.plates = 4; S.plateTotal = 4; S.clean = 100; S.staff = { server: false, washer: false };
    if (world && world.setShopName) world.setShopName(S.shopName);
    hasSave = false; R.firstOrder = true;
    world.buildStage(1, S.up);
    initRuntime();
    R.held = null; R.modal = null; R.confirmReset = false;
    modalEl.classList.add('hidden');
    R.player.x = 1.15; R.player.z = 3.45; R.player.yaw = 0.32; R.player.pitch = -0.05;
    saveNow(); cloudDirty = true;
    sfx('whoosh');
    updateFocus();
  }
  function doDev(what) {
    if (MULTI.active && !MULTI.host) return; // 멀티 참여자는 개발자 도구 사용 불가
    if (what === 'money') { addMoney(1000, R.player.x, 1.7, R.player.z - 0.6, ''); sfx('cash'); }
    else if (what === 'spawn') { const ok = spawnCustomer(); if (!ok) sfx('error'); sfx('pick'); }
    else if (what === 'cook') { for (let i = 0; i < 3; i++) { const B = R.burners[i]; if (B.phase === 'cook') B.progress = 0.66; } }
    else if (what === 'stage2') { if (S.stage < 2) { S.stage = 1; buyStage(true); } }
    else if (what === 'stage3') { S.stage = 3; world.buildStage(3, S.up); initRuntime(); R.held = null; R.celebrate = true; sfx('upgrade'); saveNow(); renderDev(); }
    else if (what === 'cleandirty') {
      for (let t = 0; t < 6; t++) { const T = R.tables[t]; if (T.state === 'dirty') { T.dirtyOnTable = false; T.state = 'idle'; world.setTableDish(t, null); } }
      if (R.held && R.held.id === 'dirty_plate') R.held = null;
      R.orderDirty = true;
    }
    else if (what === 'plate') { S.plateTotal = Math.min(10, S.plateTotal + 1); S.plates = Math.min(S.plateTotal, S.plates + 1); world.setPlateStack(S.plates); }
    else if (what === 'dirty') { R.sinkDirty = Math.min(8, R.sinkDirty + 1); world.setSinkDirty(R.sinkDirty); }
    else if (what === 'time2') { if (!TUT.active) S.clock = (S.clock + 120) % 1440; }
    else if (what === 'toggledn') { if (!TUT.active) S.clock = (S.clock >= 1170 || S.clock < 300) ? 600 : 1260; } // 밤(21:00) ↔ 낮(10:00)
    if (R.modal === 'dev') renderDev();
  }

  function flash() {
    const f = $('fade'); if (!f) return;
    f.classList.remove('go'); void f.offsetWidth; f.classList.add('go');
  }
  function toggleFullscreen() {
    const el = document.documentElement;
    try {
      if (!document.fullscreenElement) {
        const p = (el.requestFullscreen || el.webkitRequestFullscreen || function () {}).call(el);
        if (p && p.catch) p.catch(function () {});
      } else {
        const p = (document.exitFullscreen || document.webkitExitFullscreen || function () {}).call(document);
        if (p && p.catch) p.catch(function () {});
      }
    } catch (e) {}
  }

  /* ---------- 패널 이벤트 (위임) ---------- */
  function onPanelClick(e) {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.getAttribute('data-act');
    if (act === 'pick') { pickItem(el.getAttribute('data-id')); }
    else if (act === 'tab') { R.shopTab = el.getAttribute('data-tab'); renderShop(); }
    else if (act === 'buyStage') { buyStage(false); }
    else if (act === 'buyUp') { buyUpgrade(el.getAttribute('data-id')); }
    else if (act === 'toggleSound') { S.settings.sound = !S.settings.sound; A.setMuted(!S.settings.sound); if (S.settings.sound) A.unlock(); renderSettings(); saveSoon(); }
    else if (act === 'toggleDev') { S.settings.dev = !S.settings.dev; renderSettings(); saveSoon(); }
    else if (act === 'fullscreen') { toggleFullscreen(); }
    else if (act === 'resetAsk') { R.confirmReset = true; renderSettings(); }
    else if (act === 'resetDo') { doReset(); }
    else if (act === 'dev') { doDev(el.getAttribute('data-dev')); }
    else if (act === 'tutRestart') { if (TUT.active) retryTutorial(); else startTutorial(); }
    else if (act === 'tutStartNormal') { finishTutorialToNormal(); }
    else if (act === 'tutRetry') { retryTutorial(); }
    else if (act === 'closeDay') { openDayClose(); }
    else if (act === 'nextDay') { nextDay(); }
    else if (act === 'saveShopName') { saveShopNameFromInput(); }
    else if (act === 'buyPlate') { buyPlate(); }
    else if (act === 'hireStaff') { hireStaff(el.getAttribute('data-role')); }
    else if (act === 'fireStaff') { fireStaff(el.getAttribute('data-role')); }
    else if (act === 'openAccount') { openModal('account'); }
    else if (act === 'openMulti') { openModal('multi'); }
    else if (act === 'multiFromAcct') { openModal('multi'); }
    else if (act === 'acctTab') { ACCT.tab = el.getAttribute('data-tab') || 'login'; ACCT.msg = ''; ACCT.msgKind = ''; renderAccount(); }
    else if (act === 'acctLogin') { acctLogin(); }
    else if (act === 'acctRegister') { acctRegister(); }
    else if (act === 'acctLogout') { acctLogout(); }
    else if (act === 'acctGuest') { acctGuest(); }
    else if (act === 'acctSyncNow') { acctCloudNow(); }
    else if (act === 'multiCreate') {
      let code = String(1000 + Math.floor(Math.random() * 9000));
      enterRoom(code, { create: true });
    }
    else if (act === 'multiJoin') {
      const inp = $('multiCode');
      const code = inp ? String(inp.value || '').replace(/\D/g, '') : '';
      if (code.length !== 4) { MULTI.msg = '4자리 숫자 방 코드를 입력해 주세요'; renderMulti(); return; }
      enterRoom(code, { create: false });
    }
    else if (act === 'multiJoinCode') { enterRoom(el.getAttribute('data-code') || '', { create: false }); }
    else if (act === 'multiGuest') {
      // 게스트 입장: 열려 있는 공개 방이 있으면 바로 참가, 없으면 새 방을 만들며 게스트로 입장
      if (ACCT.signedIn) { /* 계정으로 로그인돼 있어도 게스트 입장은 계정 이름 그대로 */ }
      AUTH.setGuestFlag(true);
      const quick = function () { enterRoom(String(1000 + Math.floor(Math.random() * 9000)), { create: true }); };
      if (AUTH.cloudState() !== 'ok') { quick(); return; }
      MULTI.msg = '공개 방 찾는 중…'; renderMulti();
      AUTH.roomsList().then(function (res) {
        if (R.modal !== 'multi' || MULTI.active) return;
        const rooms = (res && res.ok && res.rooms) ? res.rooms.filter(function (r) { return (+r.players || 1) < 6; }) : [];
        if (rooms.length) enterRoom(String(rooms[0].code), { create: false });
        else quick();
      });
    }
    else if (act === 'multiRefresh') {
      if (AUTH.cloudState() === 'unavailable') {
        const el = $('multiList');
        if (el) el.innerHTML = '<div class="multi-empty">공개 방 목록은 Supabase SQL(<b>cook_schema.sql</b>)을 실행하면 켜져요. 지금은 4자리 코드로 직접 참가하면 돼요!</div>';
      } else { MULTI.roomListBusy = false; fetchRoomList(); }
    }
    else if (act === 'multiEnter') { enterMultiPlay(); }
    else if (act === 'multiLeave') { leaveRoom(false); }
    else if (act === 'multiClose') { if (R.mode === 'play') { R.modal = null; R.modalArg = null; modalEl.classList.add('hidden'); updateFocus(); } else enterMultiPlay(); }
  }
  function saveShopNameFromInput() {
    const inp = $('shopNameInp');
    const nm = normalizeShopName(inp ? inp.value : S.shopName);
    if (MULTI.active && !MULTI.host) { sendIntent('shopName', 0, { name: nm }); return; }
    setShopName(nm);
  }
  function onPanelKey(e) {
    if (e.key !== 'Enter') return;
    const id = e.target && e.target.id;
    if (id === 'shopNameInp') { e.preventDefault(); saveShopNameFromInput(); }
    else if (id === 'acctPass' || id === 'acctUser' || id === 'acctNick') {
      e.preventDefault();
      if (ACCT.tab === 'register') acctRegister(); else acctLogin();
    } else if (id === 'multiCode') {
      e.preventDefault();
      const code = String(e.target.value || '').replace(/\D/g, '');
      if (code.length === 4) enterRoom(code, { create: false });
    }
  }
  function onPanelInput(e) {
    if (e.target && e.target.id === 'sensRange') {
      S.settings.sens = clamp(+e.target.value || 1, 0.5, 2);
      const v = $('sensVal'); if (v) v.textContent = S.settings.sens.toFixed(2) + '×';
      saveSoon();
    } else if (e.target && e.target.id === 'multiCode') {
      const v = String(e.target.value || '').replace(/\D/g, '').slice(0, 4);
      if (v !== e.target.value) e.target.value = v;
    } else if (e.target && e.target.id === 'shopNameInp') {
      const c = $('shopNameCnt'); if (c) c.textContent = String(e.target.value || '').length + '/' + (D.SHOP_NAME_MAX || 16);
    }
  }

  /* =====================================================
     시작 · 타이틀
     ===================================================== */
  function refreshTitle() {
    const btn = $('btnStart'), sv = $('titleSave');
    if (hasSave && (S.money > 0 || S.stage > 1 || S.served > 0)) {
      btn.innerHTML = '▶ 계속하기 <small>' + S.stage + '단계 · ' + money(S.money) + '</small>';
      sv.innerHTML = '저장된 가게를 이어서 운영해요 · 서빙 <b>' + S.served + '</b>접시';
    } else {
      btn.innerHTML = '▶ 영업 시작하기';
      sv.innerHTML = '작은 동네 식당에서 골목 맛집까지 — 오늘 첫 손님을 맞아 보세요';
    }
  }
  function startGame() {
    if (R.mode === 'play' || TUT.active) return;
    if (MULTI.active) { enterMultiPlay(); return; }
    A.unlock();
    A.setMuted(!S.settings.sound);
    R.mode = 'play';
    titleEl.classList.add('hidden');
    hud.classList.remove('off');
    R.player.x = 1.15; R.player.z = 3.45; R.player.yaw = 0.32; R.player.pitch = -0.05; R.player.vx = 0; R.player.vz = 0;
    R.spawnT = 3.2;
    sfx('whoosh');
    updateFocus();
  }
  function showTitle() {
    R.mode = 'title';
    hud.classList.add('off');
    titleEl.classList.remove('hidden');
    refreshTitle();
    updateAcctBadges();
  }

  /* =====================================================
     🎓 튜토리얼 모드 (ALPHA v1.0.1)
     - 실제 저장(localStorage)과 완전히 분리된 연습 샌드박스(1단계 주방)
     - 7단계: 이동 → 계란 꺼내기 → 화구 1에 올리기 → 접시 집기 → 담기 → 서빙 → 빈 접시 크기움·설거지
     - 안내는 상단 목표 칩 + 3D 바닥 링/화살표 비컨 + 행동 버튼 강조로만 (토스트 없음)
     ===================================================== */
  let tutUiKey = '', tutBeaconKey = '';

  function cloneSnap() {
    return { money: S.money, stage: S.stage, up: { speed: S.up.speed, interior: S.up.interior }, served: S.served, sat: S.sat,
      day: S.day, clock: S.clock, dailyServed: S.dailyServed, dailyRevenue: S.dailyRevenue, dailyTips: S.dailyTips,
      dailyWages: S.dailyWages, shopName: S.shopName, plates: S.plates, plateTotal: S.plateTotal, clean: S.clean,
      staff: { server: !!S.staff.server, washer: !!S.staff.washer } };
  }
  function tutExpect() {
    switch (TUT.step) {
      case 1: return 'fridge';
      case 2: return 'stove0';
      case 3: return 'plates';
      case 4: return 'stove0';
      case 5: return 'table0';
      case 6: {
        const hid = R.held ? R.held.id : null;
        if (hid === 'dirty_plate') return 'sink';
        return 'table0';
      }
    }
    return null;
  }
  function tutSubText() {
    const B0 = R.burners[0], T0 = R.tables[0];
    if (TUT.step === 4) {
      if (B0 && B0.phase === 'cook' && B0.recipeId === 'fried_egg' && B0.progress < D.THRESH.RAW_END) return '아직 덜 익었어요 — 딱 좋음!이 되면 담아요';
      return '지금이 딱 좋음! [🍽️ 접시에 담기]';
    }
    if (TUT.step === 6) {
      const hid = R.held ? R.held.id : null;
      if (hid === 'dirty_plate') return '개수대 앞에서 [🚰 설거지하기]';
      if (T0 && T0.state === 'dirty') return '테이블 1 앞에서 [🧽 빈 접시 치우기]';
      if (T0 && T0.state === 'eating') return '손님이 맛있게 먹는 중… 잠시만요';
      return '손님이 나가는 중… 잠시만요';
    }
    return TUT_STEPS[TUT.step] ? TUT_STEPS[TUT.step].sub : '';
  }
  function applyTutorialBeacon() {
    if (!world) return;
    let pos = null, key = 'none';
    if (TUT.active && !TUT.done) {
      if (TUT.step === 0) { pos = TUT_RING; key = 'ring'; }
      else {
        const st = TUT.expect ? world.stationsById[TUT.expect] : null;
        if (st) { pos = stationStandPoint(st); key = TUT.expect; }
      }
    }
    if (key !== tutBeaconKey) {
      tutBeaconKey = key;
      if (pos) world.setGuide(pos.x, pos.z); else world.setGuide(null);
    }
  }
  function refreshTutorialUI() {
    if (!TUT.active || TUT.done) return;
    const st = TUT_STEPS[TUT.step];
    if (!st) return;
    const sub = tutSubText();
    const key = TUT.step + '|' + sub;
    if (key !== tutUiKey) {
      tutUiKey = key;
      setText($('tutStepNo'), (TUT.step + 1) + '/7');
      setText($('tutIc'), st.ic);
      setText($('tutTitle'), st.title);
      setText($('tutSub'), sub);
      let pips = '';
      for (let i = 0; i < 7; i++) pips += '<i' + (i < TUT.step ? ' class="done"' : (i === TUT.step ? ' class="cur"' : '')) + '></i>';
      setHTML($('tutPips'), pips);
    }
    const bar = $('tutBar'); if (bar) bar.classList.remove('off');
    const btn = $('btnAct');
    if (btn) btn.classList.toggle('tut-go', !!(TUT.expect && R.station && R.station.id === TUT.expect && R.action && R.action.ok));
  }
  function spawnTutorialCustomer() {
    const T = R.tables[0];
    if (!T) return;
    const c = world.createCustomer();
    const seat = world.seatPos(0);
    c.phase = 'seated';
    c.tut = true;
    c.wps = []; c.wp = 0;
    c.g.position.set(seat.x, -0.1, seat.z);
    c.g.rotation.y = Math.PI;
    c.legs.forEach(function (l) { l.visible = false; });
    R.custs.push(c);
    T.cust = c; T.state = 'waiting'; T.order = 'fried_egg'; T.patience = 1; T.dirtyOnTable = false; T.lastDrawn = -1; T.pay = 0; T.tip = 0; T.tut = true;
    R.orderDirty = true;
  }
  function startTutorial() {
    if (MULTI.active) leaveRoom(true); // 튜토리얼은 1인 연습 — 방에서 나온다
    A.unlock();
    A.setMuted(!S.settings.sound);
    if (!TUT.active) { TUT.snap = cloneSnap(); TUT.active = true; } // 최초 진입 시 실제 저장 상태 스냅샷
    TUT.done = false; TUT.step = 0; TUT.sawDirty = false; TUT.washed = false; TUT.expect = null;
    tutUiKey = ''; tutBeaconKey = '';
    // 연습용 샌드박스 — saveNow() 가 TUT.active 동안 막히므로 실제 저장은 그대로
    S.money = 0; S.stage = 1; S.up = { speed: 0, interior: 0 }; S.served = 0; S.sat = 70;
    S.day = 1; S.clock = DAY_START_MIN; S.dailyServed = 0; S.dailyRevenue = 0; S.dailyTips = 0; S.dailyWages = 0;
    S.plates = 4; S.plateTotal = 4; S.clean = 100; S.staff = { server: false, washer: false };
    R.modal = null; R.modalArg = null; R.confirmReset = false; R.celebrate = false;
    modalEl.classList.add('hidden');
    world.buildStage(1, S.up);
    initRuntime();
    R.held = null; R.washT = 0; R.washBackup = null;
    R.mode = 'play';
    titleEl.classList.add('hidden');
    hud.classList.remove('off');
    document.body.classList.add('tut');
    R.player.x = 1.15; R.player.z = 3.45; R.player.yaw = 0.22; R.player.pitch = -0.28; R.player.vx = 0; R.player.vz = 0;
    spawnTutorialCustomer();
    TUT.expect = tutExpect();
    applyTutorialBeacon();
    refreshTutorialUI();
    sfx('whoosh'); flash();
    updateFocus();
  }
  function retryTutorial() {
    if (!TUT.active) { startTutorial(); return; }
    TUT.done = false;
    R.modal = null; R.modalArg = null;
    modalEl.classList.add('hidden');
    startTutorial();
  }
  function completeTutorial() {
    if (!TUT.active || TUT.done) return;
    TUT.done = true; TUT.expect = null;
    tutBeaconKey = 'done'; tutUiKey = '';
    applyTutorialBeacon();
    const btn = $('btnAct'); if (btn) btn.classList.remove('tut-go');
    const bar = $('tutBar'); if (bar) bar.classList.add('off');
    sfx('upgrade');
    openModal('tutDone');
  }
  function updateTutorial() {
    if (!TUT.active || TUT.done) return;
    const P = R.player, B0 = R.burners[0], T0 = R.tables[0];
    const held = R.held, hid = held ? held.id : null;
    let adv = false;
    if (TUT.step === 0) {
      if (Math.hypot(P.x - TUT_RING.x, P.z - TUT_RING.z) <= 0.55) adv = true;
    } else if (TUT.step === 1) {
      if (hid === 'egg') adv = true;
    } else if (TUT.step === 2) {
      if (B0 && B0.phase === 'cook' && B0.recipeId === 'fried_egg') adv = true;
    } else if (TUT.step === 3) {
      if (hid === 'plate') adv = true;
    } else if (TUT.step === 4) {
      if (held && held.id === 'dish_fried_egg') adv = true;
    } else if (TUT.step === 5) {
      if (T0 && (T0.state === 'eating' || T0.state === 'leaving' || T0.state === 'dirty' || T0.dirtyOnTable)) adv = true;
    } else if (TUT.step === 6) {
      if (hid === 'dirty_plate') TUT.sawDirty = true;
      if (TUT.sawDirty && TUT.washed && hid === 'plate') { completeTutorial(); return; }
    }
    if (adv) {
      TUT.step++;
      if (TUT.step === 6) { TUT.sawDirty = false; TUT.washed = false; }
      if (TUT.step >= 7) { completeTutorial(); return; }
      tutUiKey = ''; tutBeaconKey = '';
      sfx('clink');
    }
    TUT.expect = tutExpect();
    applyTutorialBeacon();
    refreshTutorialUI();
  }
  function restoreTutorialState() {
    const sn = TUT.snap;
    if (sn) {
      S.money = sn.money; S.stage = sn.stage; S.up = { speed: sn.up.speed, interior: sn.up.interior }; S.served = sn.served; S.sat = sn.sat;
      S.day = sn.day; S.clock = sn.clock; S.dailyServed = sn.dailyServed; S.dailyRevenue = sn.dailyRevenue; S.dailyTips = sn.dailyTips;
      S.dailyWages = sn.dailyWages || 0; S.shopName = sn.shopName || S.shopName; S.plates = sn.plates; S.plateTotal = sn.plateTotal; S.clean = sn.clean;
      S.staff = { server: !!(sn.staff && sn.staff.server), washer: !!(sn.staff && sn.staff.washer) };
    }
    TUT.active = false; TUT.done = false; TUT.step = 0; TUT.snap = null; TUT.sawDirty = false; TUT.washed = false; TUT.expect = null;
    tutUiKey = ''; tutBeaconKey = '';
    document.body.classList.remove('tut');
    const bar = $('tutBar'); if (bar) bar.classList.add('off');
    const btn = $('btnAct'); if (btn) btn.classList.remove('tut-go');
    if (world) { world.setGuide(null); if (world.setShopName) world.setShopName(S.shopName); world.buildStage(S.stage, S.up); }
    R.held = null; R.washT = 0; R.washBackup = null;
    initRuntime();
    R.firstOrder = S.served === 0;
  }
  function finishTutorialToNormal() {
    restoreTutorialState();
    R.modal = null; R.modalArg = null; R.confirmReset = false; R.celebrate = false;
    modalEl.classList.add('hidden');
    R.mode = 'play';
    titleEl.classList.add('hidden'); hud.classList.remove('off');
    R.player.x = 1.15; R.player.z = 3.45; R.player.yaw = 0.32; R.player.pitch = -0.05; R.player.vx = 0; R.player.vz = 0;
    R.spawnT = 3.2;
    if (R.tables[0]) R.tables[0].tut = false;
    sfx('whoosh'); flash();
    saveNow();
    updateFocus();
    updateHUD(0);
  }
  function exitTutorial() {
    if (!TUT.active) return;
    restoreTutorialState();
    R.modal = null; R.modalArg = null; R.confirmReset = false; R.celebrate = false;
    modalEl.classList.add('hidden');
    showTitle();
    flash();
    saveNow();
  }

  /* =====================================================
     입력
     ===================================================== */
  function bindInput() {
    window.addEventListener('keydown', function (e) {
      const tg = e.target;
      if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA')) {
        if (e.code === 'Escape') { e.preventDefault(); closeModal(); }
        return;
      }
      if (e.code === 'Tab') { e.preventDefault(); if (R.mode === 'play') { if (R.modal === 'shop') closeModal(); else openModal('shop'); } return; }
      if (e.code === 'Escape') { if (R.modal) { e.preventDefault(); closeModal(); } return; }
      if (e.code === 'KeyR') {
        if (R.modal === 'book') { e.preventDefault(); closeModal(); }
        else if (!R.modal && (R.mode === 'play' || R.mode === 'title')) { e.preventDefault(); openModal('book'); }
        return;
      }
      if (e.code === 'KeyF') { toggleFullscreen(); return; }
      if (e.code === 'KeyM') { S.settings.sound = !S.settings.sound; A.setMuted(!S.settings.sound); if (S.settings.sound) A.unlock(); if (R.modal === 'settings') renderSettings(); saveSoon(); return; }
      if (R.modal || R.mode !== 'play') return;
      keys[e.code] = true;
      if (e.code === 'KeyE' || e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); if (!e.repeat) tryInteract(); }
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].indexOf(e.code) >= 0) e.preventDefault();
    });
    window.addEventListener('keyup', function (e) { keys[e.code] = false; });
    window.addEventListener('blur', function () { for (const k in keys) keys[k] = false; joyX = joyY = 0; joyId = null; const kn = $('joyKnob'); if (kn) kn.style.transform = 'translate(0,0)'; });

    // 조이스틱
    const joy = $('joy'), knob = $('joyKnob');
    function updJoy(e) {
      const r = joy.getBoundingClientRect();
      const cxx = r.left + r.width / 2, cyy = r.top + r.height / 2;
      const rad = r.width / 2 - 12;
      let dx = e.clientX - cxx, dy = e.clientY - cyy;
      const d = Math.hypot(dx, dy);
      if (d > rad) { dx = dx / d * rad; dy = dy / d * rad; }
      joyX = dx / rad; joyY = -dy / rad;
      knob.style.transform = 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px)';
    }
    function endJoy(e) { if (e && e.pointerId !== joyId) return; joyId = null; joyX = 0; joyY = 0; knob.style.transform = 'translate(0,0)'; }
    joy.addEventListener('pointerdown', function (e) { if (R.mode !== 'play' || R.modal) return; e.preventDefault(); joyId = e.pointerId; try { joy.setPointerCapture(e.pointerId); } catch (err) {} updJoy(e); });
    joy.addEventListener('pointermove', function (e) { if (e.pointerId !== joyId) return; updJoy(e); });
    joy.addEventListener('pointerup', endJoy);
    joy.addEventListener('pointercancel', endJoy);

    // 시점 드래그 (캔버스)
    let lookId = null, lx = 0, ly = 0, moved = 0;
    canvas.addEventListener('pointerdown', function (e) {
      if (R.mode !== 'play' || R.modal) return;
      lookId = e.pointerId; lx = e.clientX; ly = e.clientY; moved = 0;
      try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
    });
    canvas.addEventListener('pointermove', function (e) {
      if (e.pointerId !== lookId) return;
      const dx = e.clientX - lx, dy = e.clientY - ly; lx = e.clientX; ly = e.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      R.player.yaw -= dx * 0.0042 * S.settings.sens;
      R.player.pitch = clamp(R.player.pitch - dy * 0.0036 * S.settings.sens, -1.05, 0.85);
    });
    function endLook(e) {
      if (e.pointerId !== lookId) return;
      lookId = null;
      if (moved < 7 && e.pointerType === 'mouse') tryInteract();
    }
    canvas.addEventListener('pointerup', endLook);
    canvas.addEventListener('pointercancel', function (e) { if (e.pointerId === lookId) lookId = null; });
    canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    // 버튼
    $('btnAct').addEventListener('pointerdown', function (e) { e.preventDefault(); tryInteract(); });
    // v1.1.1: 플로팅 쓰레기 버튼 삭제 — 대신 화면 아래를 보고 있거나 상호작용 대상이 없을 때만 '떨어뜨리기'가 나타난다
    const bfd = $('btnFloorDrop');
    if (bfd) bfd.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      if (R.mode !== 'play' || R.modal || !R.floorDrop || !isBreakable(R.held)) return;
      if (MULTI.active && !MULTI.host) {
        const P = R.player;
        sendIntent('floorDrop', 0, { x: +(P.x - Math.sin(P.yaw) * 0.5).toFixed(2), z: +(P.z - Math.cos(P.yaw) * 0.5).toFixed(2) });
        return;
      }
      doFloorDrop(false);
      updateFocus(); updateHUD(0);
    });
    $('btnShop').addEventListener('click', function () { if (R.modal === 'shop') closeModal(); else openModal('shop'); });
    $('btnBook').addEventListener('click', function () { if (R.modal === 'book') closeModal(); else openModal('book'); });
    $('btnTutorial').addEventListener('click', startTutorial);
    $('tutExit').addEventListener('click', exitTutorial);
    $('btnGear').addEventListener('click', function () { if (R.modal === 'settings') closeModal(); else openModal('settings'); });
    $('btnFull').addEventListener('click', toggleFullscreen);
    $('panelClose').addEventListener('click', closeModal);
    modalEl.addEventListener('pointerdown', function (e) { if (e.target === modalEl) closeModal(); });
    panelBody.addEventListener('click', onPanelClick);
    panelBody.addEventListener('input', onPanelInput);
    panelBody.addEventListener('keydown', onPanelKey);
    $('btnStart').addEventListener('click', startGame);
    $('btnTitleHelp').addEventListener('click', function () { openModal('help'); });
    $('btnTitleSet').addEventListener('click', function () { openModal('settings'); });
    $('devChip').addEventListener('click', function () { openModal('dev'); });
    $('btnDevTools').addEventListener('click', function () { openModal('dev'); });
    const tAcct = $('titleAcct'); if (tAcct) tAcct.addEventListener('click', function () { openModal('account'); });
    const bAcct = $('btnTitleAccount'); if (bAcct) bAcct.addEventListener('click', function () { openModal('account'); });
    const bMulti = $('btnTitleMulti'); if (bMulti) bMulti.addEventListener('click', function () { openModal('multi'); });
    const hAcct = $('hudAcct'); if (hAcct) hAcct.addEventListener('click', function () { openModal('account'); });
    const hMulti = $('hudMulti'); if (hMulti) hMulti.addEventListener('click', function () { openModal('multi'); });
  }

  /* =====================================================
     디버그/테스트 API
     ===================================================== */
  function stationStandPoint(st) {
    const b = world.bounds;
    if (st.kind === 'table') return { x: st.x, z: st.z - 0.86 };
    if (st.z > 0) return { x: st.x, z: Math.max(b.z0 + 0.4, st.z - 0.95) };
    return { x: st.x, z: st.z + 0.95 };
  }
  function goStation(id) {
    const st = world.stationsById[id];
    if (!st) return false;
    const p = stationStandPoint(st);
    R.player.x = p.x; R.player.z = p.z; R.player.vx = 0; R.player.vz = 0;
    R.player.yaw = Math.atan2(-(st.x - p.x), -(st.z - p.z));
    R.player.pitch = -0.12;
    updateFocus();
    return true;
  }

  window.LSK = {
    ready: false,
    S: S, R: R, D: D, TUT: TUT,
    tutorial: {
      start: startTutorial, exit: exitTutorial, retry: retryTutorial,
      state: function () {
        return {
          active: TUT.active, done: TUT.done, step: TUT.step, expect: TUT.expect,
          sub: TUT.active ? tutSubText() : '', beacon: world.getGuide ? world.getGuide() : null,
          barHidden: $('tutBar') ? $('tutBar').classList.contains('off') : true
        };
      }
    },
    start: startGame,
    teleport: function (x, z, yaw) { R.player.x = x; R.player.z = z; R.player.vx = 0; R.player.vz = 0; if (yaw != null) R.player.yaw = yaw; R.player.pitch = -0.08; updateFocus(); },
    goStation: goStation,
    interact: tryInteract,
    openModal: function (k, a) { openModal(k, a); },
    closeModal: closeModal,
    action: function () { return R.action ? { ok: R.action.ok, text: R.action.text, hint: R.action.hint || '', station: R.station ? R.station.id : null } : null; },
    info: function () {
      return {
        mode: R.mode, modal: R.modal, money: S.money, stage: S.stage, up: Object.assign({}, S.up), served: S.served, sat: S.sat,
        held: R.held ? Object.assign({}, R.held) : null,
        burners: R.burners.map(function (b) { return { phase: b.phase, recipeId: b.recipeId, progress: +b.progress.toFixed(3), contents: b.contents.slice(), cookware: b.cookware }; }),
        board: { item: R.board.item, chops: R.board.chops },
        tables: R.tables.map(function (T) { return { state: T.state, order: T.order, patience: +T.patience.toFixed(2), dirty: T.dirtyOnTable, cust: !!T.cust, tut: !!T.tut }; }),
        player: { x: +R.player.x.toFixed(2), z: +R.player.z.toFixed(2), yaw: +R.player.yaw.toFixed(2) },
        calls: R.calls, tris: R.tris, fps: R.fps,
        tablesBuilt: world.tableCount, burnersBuilt: world.burnerCount,
        bounds: Object.assign({}, world.bounds),
        stations: world.stations.map(function (s) { return s.id; }),
        guide: world.getGuide ? world.getGuide() : null,
        day: S.day, clock: +S.clock.toFixed(2),
        shopName: S.shopName, plates: S.plates, plateTotal: S.plateTotal, clean: +S.clean.toFixed(1),
        staff: { server: !!S.staff.server, washer: !!S.staff.washer }, dailyWages: S.dailyWages, floorDrop: !!R.floorDrop,
        slots: R.slots.map(function (x) { return x ? Object.assign({}, x) : null; }), messes: R.messes.length, sinkDirty: R.sinkDirty,
        tutorial: TUT.active ? { step: TUT.step, done: TUT.done, expect: TUT.expect, sub: tutSubText(), beacon: world.getGuide ? world.getGuide() : null } : null
      };
    },
    setClock: function (m) { S.clock = clamp(+m || 0, 0, 1439.999); if (world && world.setTimeOfDay) world.setTimeOfDay(S.clock, true); },
    time: function () {
      const di = (world && world.timeInfo) ? world.timeInfo() : {};
      return Object.assign({ day: S.day, clock: +S.clock.toFixed(2), clockText: 'DAY ' + S.day + ' · ' + fmtClock(S.clock), icon: clockIcon(S.clock),
        dailyServed: S.dailyServed, dailyRevenue: S.dailyRevenue, dailyTips: S.dailyTips }, di);
    },
    dev: doDev,
    audioLog: function () { return Object.assign({}, A.log); },
    staff: {
      state: function () {
        const mk = function (role) { const r = R.staffRt && R.staffRt[role]; return r ? { x: +r.x.toFixed(2), z: +r.z.toFixed(2), task: r.task, carry: r.carry ? Object.assign({}, r.carry) : null, hasObj: !!r.obj, path: r.path.length } : null; };
        return { hired: { server: !!S.staff.server, washer: !!S.staff.washer }, wages: staffWages(), sinkDirty: R.sinkDirty, server: mk('server'), washer: mk('washer'), count: world.staffCount ? world.staffCount() : 0 };
      },
      hire: hireStaff, fire: fireStaff
    },
    plates: function () { return { plates: S.plates, total: S.plateTotal, max: stageDef().plates, stack3d: world.plateStackCount ? world.plateStackCount() : -1 }; },
    inventory: function () { return { plates: S.plates, plateTotal: S.plateTotal, clean: +S.clean.toFixed(1), slots: R.slots.map(function (x) { return x ? Object.assign({}, x) : null; }), messes: R.messes.map(function (m) { return Object.assign({}, m); }), sinkDirty: R.sinkDirty }; },
    shop: { name: function (nm) { if (nm != null) setShopName(nm); return S.shopName; }, setName: setShopName },
    dropFloor: function () { doFloorDrop(false); updateFocus(); updateHUD(0); },
    giveHeld: function (it) { setHeld(it ? Object.assign({}, it) : null); updateFocus(); updateHUD(0); },
    worldInfo: function () {
      return {
        zones: world.zonesInfo ? world.zonesInfo() : null,
        door: world.doorState ? world.doorState() : null,
        fridge: world.fridgeState ? world.fridgeState() : null,
        plateStack: world.plateStackCount ? world.plateStackCount() : -1,
        messCount: world.messCount ? world.messCount() : -1,
        staffCount: world.staffCount ? world.staffCount() : -1,
        shopName: world.shopName,
        labelsVisible: world.getLabelsVisible ? world.getLabelsVisible() : null,
        labelCount: world.labelCount ? world.labelCount() : 0
      };
    },
    buyStage: function () { buyStage(false); },
    setTab: function (t) { R.shopTab = t; renderShop(); },
    forceStage: function (n) { S.stage = n; world.buildStage(n, S.up); initRuntime(); R.held = null; saveNow(); },
    showTitle: showTitle,
    saveNow: saveNow,
    account: {
      state: function () { return { signedIn: ACCT.signedIn, username: ACCT.username, cloudState: AUTH.cloudState(), cloudTxt: ACCT.cloudTxt }; },
      login: function (u, p) { return AUTH.login(u, p).then(function (res) { if (res && res.ok) afterAuthChange(); return res; }); },
      logout: function () { acctLogout(); },
      guest: function () { acctGuest(); }
    },
    multi: {
      state: function () {
        return {
          active: MULTI.active, code: MULTI.code, host: MULTI.host, hostId: MULTI.hostId, myUid: MULTI.net ? MULTI.net.uid : null,
          joined: !!(MULTI.net && MULTI.net.joined), connected: !!(MULTI.net && MULTI.net.connected),
          peers: MULTI.peers.map(function (p) { return { uid: p.uid, name: p.name, host: p.host, me: p.me }; }),
          rev: MULTI.rev, chefs: Object.keys(MULTI.chefs), gotSnap: !!MULTI.gotSnap,
          helds: JSON.parse(JSON.stringify(MULTI.helds || {})), msg: MULTI.msg, lastSnapAt: MULTI.lastSnapAt,
          log: (MULTI.net && MULTI.net.debugLog) ? MULTI.net.debugLog.slice() : []
        };
      },
      enter: enterRoom,
      leave: function () { leaveRoom(false); },
      play: enterMultiPlay,
      snapshot: function () { return serializeState(); }
    },
    gl: function () { return { textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries, programs: renderer.info.programs ? renderer.info.programs.length : 0, calls: R.calls }; },
    _world: function () { return world; }
  };

  /* =====================================================
     초기화 & 메인 루프
     ===================================================== */
  function init() {
    THREE = window.THREE;
    canvas = $('game');
    boot = $('boot'); hud = $('hud'); modalEl = $('modal'); titleEl = $('title');
    panelTitle = $('panelTitle'); panelBody = $('panelBody');

    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: (window.devicePixelRatio || 1) < 1.6, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0xbfe3fa);
    camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.05, 140);
    camera.rotation.order = 'YXZ';
    scene.add(camera);

    syncAccountState();
    hasSave = loadSave();
    R.firstOrder = S.served === 0;
    world = window.LSKWorld.create(THREE, scene);
    world.attachHeldTo(camera);
    world.shopName = S.shopName;
    world.onDoorChime = function () { sfx('door'); };
    world.buildStage(S.stage, S.up);
    initRuntime();
    R.held = null;
    if (world.setTimeOfDay) world.setTimeOfDay(S.clock, true);

    A.setMuted(!S.settings.sound);
    bindInput();
    showTitle();
    updateAcctBadges();

    window.addEventListener('resize', function () {
      const w = window.innerWidth, h = window.innerHeight;
      camera.aspect = w / h; camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    });
    document.addEventListener('visibilitychange', function () { last = performance.now(); });
    window.addEventListener('beforeunload', function () {
      if (MULTI.active) {
        if (MULTI.lastSnap) saveRoomLocal(MULTI.lastSnap);
        try { if (MULTI.net) MULTI.net.sendBye(); } catch (e) {}
      }
      saveNow();
    });

    let last = performance.now();
    let fpsAcc = 0, fpsN = 0, infoT = 0;
    function frame(now) {
      requestAnimationFrame(frame);
      let dt = (now - last) / 1000; last = now;
      if (!(dt > 0)) dt = 0.016;
      if (dt > 0.06) dt = 0.06;
      if (R.mode === 'play' && !R.modal) {
        if (MULTI.active && !MULTI.host) simulateClient(dt); else simulate(dt);
      }
      world.setHeld(R.held);
      world.setBoard(null, R.board.item === 'green_onion', R.board.item === 'chopped_onion');
      world.syncBurners(R.burners);
      world.setLabelsVisible(!!(TUT.active && !TUT.done)); // 이름표는 튜토리얼 모드에서만 (v1.1.0)
      // v1.1.1: 여닫는 문(플레이어·손님 근접) · 냉장고 문(피커 열림) · 접시 더미 · 가게 이름 간판
      const doorBodies = [{ x: R.player.x, z: R.player.z }];
      for (let ci = 0; ci < R.custs.length; ci++) { const cg = R.custs[ci].g; if (cg) doorBodies.push({ x: cg.position.x, z: cg.position.z }); }
      world.setFridgeOpen(!!(R.modal === 'picker' && R.modalArg === 'fridge'));
      world.setPlateStack(S.plates);
      world.update(dt, now / 1000, { bodies: doorBodies });
      world.setTimeOfDay(S.clock);
      updateCamera(dt, now);
      if (R.mode === 'play') updateHUD(dt);
      // 멀티: 내 위치·든 것 전송 / 방장은 상태 스냅샷 전송 / 다른 셰프 아바타 갱신
      if (MULTI.active && MULTI.net) {
        MULTI.poseT += dt;
        if (MULTI.poseT >= 0.14 && MULTI.net.joined) {
          const pose = {
            x: +R.player.x.toFixed(2), z: +R.player.z.toFixed(2), yaw: +R.player.yaw.toFixed(2),
            m: (Math.hypot(R.player.vx, R.player.vz) > 0.35) ? 1 : 0,
            held: R.held ? { id: R.held.id, quality: R.held.quality, recipe: R.held.recipe } : null
          };
          const pk = JSON.stringify(pose);
          // 가만히 있으며 거의 같으면 1.6초에 한 번만 (움직이거나 들고 있는 것이 바뀌면 바로)
          if (pk !== MULTI.lastPoseKey || (performance.now() - (MULTI.lastPoseSentAt || 0)) > 1600) {
            MULTI.lastPoseKey = pk; MULTI.lastPoseSentAt = performance.now(); MULTI.poseT = 0;
            MULTI.net.sendPose(pose);
          }
        }
        if (MULTI.host) {
          MULTI.stateT += dt;
          if (MULTI.stateT >= 0.22) { MULTI.stateT = 0; broadcastState(); }
        }
        Object.keys(MULTI.chefs).forEach(function (u) { MULTI.chefs[u].update(dt); });
        cloudRoomTick(dt);
      }
      cloudTick(dt);
      renderer.render(scene, camera);
      R.calls = renderer.info.render.calls;
      R.tris = renderer.info.render.triangles;
      fpsAcc += dt; fpsN++;
      if (fpsAcc >= 0.5) { R.fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; }
      if (R.mode === 'play' && !R.modal) updateFocus();
      if (R.mode === 'play') updateTutorial();
    }
    requestAnimationFrame(frame);

    window.LSK.ready = true;
    if (boot) { boot.classList.add('done'); setTimeout(function () { boot.style.display = 'none'; }, 500); }
    // 오프라인 캐시(PWA) — 배포(http) 환경에서만 등록해 로컬 개발 캐시를 피한다
    try {
      if ('serviceWorker' in navigator && /(^|\.)github\.io$/.test(location.hostname)) {
        navigator.serviceWorker.register('./sw.js').catch(function () {});
      }
    } catch (e) {}
  }

  window.LSK_BOOT = init;
})();
