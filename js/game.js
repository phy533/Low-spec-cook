/* =====================================================
   저사양 키친 — 게임 로직 (ALPHA v1.0.1)
   1인칭 이동 · 조리 상태 기계 · 손님 AI · 가게 확장 · 저장 · 개발자 모드
   + 튜토리얼 모드(저장과 분리된 7단계 연습) · 레시피북
   ===================================================== */
(function () {
  'use strict';
  const D = window.LSK_DATA;
  const A = window.LSKAudio;

  const SAVE_KEY = 'lsk_save_v1';
  const PR = 0.27; // 플레이어 충돌 반지름
  const DAY_START_MIN = 540;   // 09:00 — 새 게임 시작 시각
  const CLOCK_MIN_PER_SEC = 6; // 한 게임 시간 = 10초 → 하루 24시간 = 4분 (부드러운 24시간 사이클)

  /* ---------- 저장/설정 상태 ---------- */
  const S = {
    money: 0, stage: 1, up: { speed: 0, interior: 0 }, served: 0, sat: 70,
    day: 1, clock: DAY_START_MIN, dailyServed: 0, dailyRevenue: 0, dailyTips: 0,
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
    fps: 60, calls: 0, tris: 0, orderDirty: true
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
     ===================================================== */
  function loadSave() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return false;
      const o = JSON.parse(raw);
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
      const st = o.settings || {};
      S.settings.sound = st.sound !== false;
      S.settings.sens = clamp(+st.sens || 1, 0.5, 2);
      S.settings.dev = !!st.dev;
      return true;
    } catch (e) { return false; }
  }
  function saveNow() {
    if (TUT.active) return; // 튜토리얼 연습 중에는 실제 저장(localStorage)을 절대 건드리지 않는다
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({
        v: 1, money: S.money, stage: S.stage, up: S.up, served: S.served, sat: S.sat,
        day: S.day, clock: Math.round(S.clock), dailyServed: S.dailyServed, dailyRevenue: S.dailyRevenue, dailyTips: S.dailyTips,
        settings: S.settings
      }));
    } catch (e) {}
  }

  /* =====================================================
     런타임 초기화 (스테이지 변경 · 새 게임 · 초기화)
     ===================================================== */
  function clearCustomers() {
    for (let i = 0; i < R.custs.length; i++) { try { R.custs[i].dispose(); } catch (e) {} }
    R.custs.length = 0;
  }
  function initRuntime() {
    clearCustomers();
    R.burners = [0, 1, 2].map(function () { return { contents: [], phase: 'empty', recipeId: null, progress: 0, cookware: 'pan', missing: '' }; });
    R.board = { item: null, chops: 0 };
    R.tables = [0, 1, 2, 3, 4, 5].map(function (i) {
      return { idx: i, state: 'idle', order: null, patience: 1, eatT: 0, cust: null, dirtyOnTable: false, pay: 0, tip: 0, bubbleT: 0, lastDrawn: -1 };
    });
    for (let t = 0; t < 6; t++) world.setTableDish(t, null);
    R.spawnT = 4.0;
    R.action = null; R.station = null;
    R.orderDirty = true;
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
      case 'plates':
        if (!held) return { ok: true, icon: '🍽️', text: '깨끗한 접시 집기', run: function () { R.held = { id: 'plate' }; sfx('clink'); } };
        return { ok: false, icon: '🍽️', text: '깨끗한 접시 집기', hint: '손이 가득 찼어요', passive: true };
      case 'sink':
        if (hid === 'dirty_plate') return { ok: true, icon: '🚰', text: '설거지하기', hint: '빈 접시 → 깨끗한 접시', run: doWash };
        return { ok: false, icon: '🚰', text: '개수대', hint: '더러운 접시를 들고 오세요', passive: true };
      case 'table': return tableAction(st.idx);
    }
    return null;
  }

  function updateFocus() {
    if (R.mode !== 'play') { R.station = null; R.action = null; return; }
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
    R.station = best;
    R.action = best ? getAction(best) : null;
  }

  function tryInteract() {
    if (R.mode !== 'play' || R.modal) return;
    updateFocus();
    const a = R.action;
    if (!a) return;
    if (!a.ok) {
      sfx('error');
      const btn = $('btnAct'); if (btn) { btn.classList.remove('nope'); void btn.offsetWidth; btn.classList.add('nope'); }
      return;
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
    T.dirtyOnTable = false; T.state = 'idle';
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

  function serve(t) {
    const T = R.tables[t];
    const dish = R.held;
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
    R.held = null;
    const T2 = R.tables[t];
    if (T2.cust) T2.cust.setBubble({ mode: 'reaction', icon: reaction.icon, text: reaction.text, tone: tone });
    if (T2.cust && T2.cust.setMood) T2.cust.setMood(match && (q === 'perfect' || q === 'good') ? 'happy' : 'impatient');
    world.setTableDish(t, { id: 'dish_' + dish.recipe, recipe: dish.recipe, quality: dish.quality });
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
    T.dirtyOnTable = true;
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
    const sp = 2.65;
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
     ===================================================== */
  function simulate(dt) {
    R.time += dt;
    // 영업 시계 — 24시간 연속 사이클(1게임 시간 = 10초, 하루 4분). 튜토리얼·모달·정산 중에는 멈춤
    if (!TUT.active) {
      S.clock += dt * CLOCK_MIN_PER_SEC;
      if (S.clock >= 1440) { S.clock = 1439; openDayClose(); } // 23:59 → 🌙 DAY N 영업 마감 정산
    }
    updatePlayer(dt);
    // 화구 조리
    for (let i = 0; i < 3; i++) {
      const B = R.burners[i];
      if (B.phase === 'cook') {
        const rec = D.recipeById(B.recipeId);
        const mul = 1 - S.up.speed * 0.08; // v1.0.1: 업그레이드해도 편안하게 레벨당 8% 단축
        B.progress = Math.min(1.5, B.progress + dt * mul / rec.cookTime);
        // 튜토리얼: 초보자가 절대 태우지 않도록 '딱 좋음!' 구간 안(0.80)에서 부드럽게 멈춘다
        if (TUT.active && B.recipeId === 'fried_egg') B.progress = Math.min(B.progress, 0.80);
      }
    }
    // 설거지 진행
    if (R.washT > 0) {
      R.washT -= dt;
      if (R.washT <= 0) {
        R.washT = 0;
        if (!R.held) { R.held = { id: 'plate' }; }
        if (TUT.active) TUT.washed = true;
        sfx('clink');
        const sp = world.sinkPos;
        world.floatText('✨ 반짝반짝!', sp.x, 1.35, sp.z + 0.45, '#bfe8ff');
      }
    }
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
      const db = $('btnDrop'); if (db) db.classList.remove('off');
    } else { hp.classList.add('off'); const db = $('btnDrop'); if (db) db.classList.add('off'); }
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
      let html = '';
      for (let t = 0; t < stageDef().tables; t++) {
        const T = R.tables[t];
        if (!T.order || (T.state !== 'ordering' && T.state !== 'waiting')) continue;
        const rec = D.recipeById(T.order);
        const p = Math.max(0, Math.min(1, T.patience));
        const col = p > 0.5 ? '#4fc27f' : (p > 0.25 ? '#f0a83c' : '#e2533f');
        html += '<div class="oc ' + T.state + '"><span class="oc-tb">' + (t + 1) + '</span><span class="oc-ic">' + rec.icon + '</span><span class="oc-bar"><i style="width:' + Math.round(p * 100) + '%;background:' + col + '"></i></span>' + (T.state === 'ordering' ? '<span class="oc-ex">!</span>' : '') + '</div>';
      }
      setHTML($('orderStrip'), html);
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
      '<button class="tab' + (R.shopTab === 'book' ? ' on' : '') + '" data-act="tab" data-tab="book">📖 레시피 도감</button>' +
      '</div>';
    h += '<div class="shop-money">보유 자금 <b>' + money(S.money) + '</b><span>지금까지 <b>' + S.served + '</b>접시 서빙</span></div>';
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
    } else {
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
      '<div class="set-row inline"><div class="set-label">⛶ 전체화면<small>가로 화면 권장</small></div><button class="btn sm" data-act="fullscreen">전체화면</button></div>' +
      '<div class="set-row inline"><div class="set-label">🧪 개발자 모드<small>DEV 칩(FPS · 드로우콜)과 빠른 도구</small></div><button class="tgl' + (S.settings.dev ? ' on' : '') + '" data-act="toggleDev" aria-label="개발자 모드"></button></div>' +
      (TUT.active ? '' : '<div class="set-row inline"><div class="set-label">🗑 저장 초기화<small>가게 · 돈 · 업그레이드 모두 처음으로</small></div>' +
      (R.confirmReset ? '<button class="btn sm danger" data-act="resetDo">정말 초기화</button>' : '<button class="btn sm" data-act="resetAsk">초기화</button>') + '</div>') +
      '<div class="set-row inline"><div class="set-label">🎓 튜토리얼 다시 하기<small>이동·꺼내기·조리·서빙·설거지를 7단계로 연습 (저장과 분리)</small></div><button class="btn sm" data-act="tutRestart">' + (TUT.active ? '처음부터' : '다시 하기') + '</button></div>' +
      '<div class="ver">상단 📖 레시피 버튼(PC는 R)으로 레시피북을 언제든 펼쳐 볼 수 있어요.</div>' +
      '<div class="ver">저사양 키친 ALPHA v' + D.VERSION + ' · Three.js WebGL · 데이터 저장: 이 기기</div>';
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
      '<li><b>📝 주문 받기 → 🙋 서빙하기</b> → <b>🧽 빈 접시 치우기 → 🚰 개수대 설거지</b>까지 하면 영업 완료</li></ol></div>' +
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
    openModal('dayClose');
    sfx('bell');
  }
  function nextDay() {
    if (TUT.active) return;
    S.day += 1; S.clock = 0; // DAY N+1 · 00:00 부터 24시간 영업 다시 시작
    S.dailyServed = 0; S.dailyRevenue = 0; S.dailyTips = 0;
    R.modal = null; R.modalArg = null; R.confirmReset = false; R.celebrate = false;
    modalEl.classList.add('hidden');
    world.buildStage(S.stage, S.up);
    initRuntime(); // 남아 있던 빈 접시·테이블·손님 정리
    R.held = null; R.washT = 0; R.washBackup = null;
    R.spawnT = 4.0; R.firstOrder = S.served === 0;
    R.player.x = 1.15; R.player.z = 3.45; R.player.yaw = 0.32; R.player.pitch = -0.05; R.player.vx = 0; R.player.vz = 0;
    if (world.setTimeOfDay) world.setTimeOfDay(S.clock, true);
    saveNow();
    sfx('upgrade'); flash();
    updateFocus();
    updateHUD(0);
  }
  function renderDayClose() {
    panelTitle.textContent = '🌙 DAY ' + S.day + ' 영업 마감';
    const rating = (S.sat / 20).toFixed(1);
    panelBody.innerHTML =
      '<div class="td-wrap">' +
      '<div class="td-hero">🌙</div>' +
      '<div class="td-main">' +
      '<h2>DAY ' + S.day + ' 영업 마감!</h2>' +
      '<p>오늘 하루도 수고했어요. 정산하고 내일을 맞이해요.</p>' +
      '<div class="dc-stats">' +
      '<div class="dc-stat"><small>오늘 서빙</small><b>' + S.dailyServed + '접시</b></div>' +
      '<div class="dc-stat"><small>오늘 매출</small><b>₩' + fmt(S.dailyRevenue) + '</b></div>' +
      '<div class="dc-stat"><small>받은 팁</small><b>₩' + fmt(S.dailyTips) + '</b></div>' +
      '<div class="dc-stat"><small>현재 평점</small><b>★ ' + rating + '</b></div>' +
      '</div>' +
      '<div class="td-note">💡 내일은 <b>DAY ' + (S.day + 1) + ' · 00:00</b>부터 다시 문을 열어요. 오늘의 서빙·매출·팁 기록은 새 날에 다시 0으로 시작해요.</div>' +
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

  /* ---------- 모달 액션 ---------- */
  function openPicker(src) {
    openModal('picker', src === 'shelf' ? 'shelf' : 'fridge');
    sfx('fridge');
  }
  function pickItem(id) {
    const it = D.RAW[id];
    if (!it || it.stage > S.stage) return;
    R.held = { id: id };
    sfx('fridge'); sfx('pick');
    closeModal();
  }

  function buyStage(force) {
    const next = D.STAGES[S.stage + 1];
    if (!next) return;
    if (!force) {
      if (S.money < next.price) { sfx('error'); return; }
      S.money -= next.price;
    }
    S.stage = next.n;
    world.buildStage(S.stage, S.up);
    initRuntime();
    R.held = null;
    R.celebrate = true;
    sfx('upgrade');
    saveNow(); pulseMoney();
    renderShop();
    flash();
  }
  function buyUpgrade(id) {
    const u = D.UPGRADES[id]; if (!u) return;
    const lv = S.up[id]; if (lv >= u.max) return;
    const price = u.cost[lv];
    if (S.money < price) { sfx('error'); return; }
    S.money -= price; S.up[id] = lv + 1;
    world.buildStage(S.stage, S.up);
    // 테이블 상태 유지: 가구만 다시 만들고 런타임은 그대로 (빈 접시 표시만 복원)
    for (let t = 0; t < 6; t++) { if (R.tables[t].dirtyOnTable && R.tables[t].state === 'dirty') world.setTableDish(t, { id: 'dirty_plate' }); }
    sfx('upgrade'); pulseMoney(); saveNow(); renderShop(); flash();
  }
  function doReset() {
    if (TUT.active) return; // 튜토리얼 중에는 진짜 저장을 지우지 않는다
    try { localStorage.removeItem(SAVE_KEY); } catch (e) {}
    S.money = 0; S.stage = 1; S.up = { speed: 0, interior: 0 }; S.served = 0; S.sat = 70;
    S.day = 1; S.clock = DAY_START_MIN; S.dailyServed = 0; S.dailyRevenue = 0; S.dailyTips = 0;
    hasSave = false; R.firstOrder = true;
    world.buildStage(1, S.up);
    initRuntime();
    R.held = null; R.modal = null; R.confirmReset = false;
    modalEl.classList.add('hidden');
    R.player.x = 1.15; R.player.z = 3.45; R.player.yaw = 0.32; R.player.pitch = -0.05;
    saveNow();
    sfx('whoosh');
    updateFocus();
  }
  function doDev(what) {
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
  }
  function onPanelInput(e) {
    if (e.target && e.target.id === 'sensRange') {
      S.settings.sens = clamp(+e.target.value || 1, 0.5, 2);
      const v = $('sensVal'); if (v) v.textContent = S.settings.sens.toFixed(2) + '×';
      saveSoon();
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
      day: S.day, clock: S.clock, dailyServed: S.dailyServed, dailyRevenue: S.dailyRevenue, dailyTips: S.dailyTips };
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
    A.unlock();
    A.setMuted(!S.settings.sound);
    if (!TUT.active) { TUT.snap = cloneSnap(); TUT.active = true; } // 최초 진입 시 실제 저장 상태 스냅샷
    TUT.done = false; TUT.step = 0; TUT.sawDirty = false; TUT.washed = false; TUT.expect = null;
    tutUiKey = ''; tutBeaconKey = '';
    // 연습용 샌드박스 — saveNow() 가 TUT.active 동안 막히므로 실제 저장은 그대로
    S.money = 0; S.stage = 1; S.up = { speed: 0, interior: 0 }; S.served = 0; S.sat = 70;
    S.day = 1; S.clock = DAY_START_MIN; S.dailyServed = 0; S.dailyRevenue = 0; S.dailyTips = 0;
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
    }
    TUT.active = false; TUT.done = false; TUT.step = 0; TUT.snap = null; TUT.sawDirty = false; TUT.washed = false; TUT.expect = null;
    tutUiKey = ''; tutBeaconKey = '';
    document.body.classList.remove('tut');
    const bar = $('tutBar'); if (bar) bar.classList.add('off');
    const btn = $('btnAct'); if (btn) btn.classList.remove('tut-go');
    if (world) { world.setGuide(null); world.buildStage(S.stage, S.up); }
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
    $('btnDrop').addEventListener('pointerdown', function (e) {
      e.preventDefault();
      if (R.mode !== 'play' || R.modal || !R.held) return;
      sfx('put'); world.floatText('🗑 버림', R.player.x, 1.4, R.player.z - 0.5, '#ffd9b0');
      R.held = null; updateFocus();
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
    $('btnStart').addEventListener('click', startGame);
    $('btnTitleHelp').addEventListener('click', function () { openModal('help'); });
    $('btnTitleSet').addEventListener('click', function () { openModal('settings'); });
    $('devChip').addEventListener('click', function () { openModal('dev'); });
    $('btnDevTools').addEventListener('click', function () { openModal('dev'); });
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
    buyStage: function () { buyStage(false); },
    setTab: function (t) { R.shopTab = t; renderShop(); },
    forceStage: function (n) { S.stage = n; world.buildStage(n, S.up); initRuntime(); R.held = null; saveNow(); },
    showTitle: showTitle,
    saveNow: saveNow,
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

    hasSave = loadSave();
    R.firstOrder = S.served === 0;
    world = window.LSKWorld.create(THREE, scene);
    world.attachHeldTo(camera);
    world.buildStage(S.stage, S.up);
    initRuntime();
    R.held = null;
    if (world.setTimeOfDay) world.setTimeOfDay(S.clock, true);

    A.setMuted(!S.settings.sound);
    bindInput();
    showTitle();

    window.addEventListener('resize', function () {
      const w = window.innerWidth, h = window.innerHeight;
      camera.aspect = w / h; camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    });
    document.addEventListener('visibilitychange', function () { last = performance.now(); });
    window.addEventListener('beforeunload', saveNow);

    let last = performance.now();
    let fpsAcc = 0, fpsN = 0, infoT = 0;
    function frame(now) {
      requestAnimationFrame(frame);
      let dt = (now - last) / 1000; last = now;
      if (!(dt > 0)) dt = 0.016;
      if (dt > 0.06) dt = 0.06;
      if (R.mode === 'play' && !R.modal) simulate(dt);
      world.setHeld(R.held);
      world.setBoard(null, R.board.item === 'green_onion', R.board.item === 'chopped_onion');
      world.syncBurners(R.burners);
      world.update(dt, now / 1000);
      world.setTimeOfDay(S.clock);
      updateCamera(dt, now);
      if (R.mode === 'play') updateHUD(dt);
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
