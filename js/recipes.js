/* =====================================================
   저사양 키친 — 데이터 기반 레시피·재료·단계 정의
   ALPHA v1.1.1
   -----------------------------------------------------
   새 요리를 추가할 때는 아래 RECIPES 배열에 항목 하나만
   추가하면 됩니다(재료 → 조리 → 담기 → 서빙 흐름은 공통).
   ===================================================== */
(function () {
  'use strict';

  /* ---------- 조리 진행도(0 ~ 1.5) 구간 ---------- */
  const THRESH = {
    RAW_END: 0.42,     // 0 ~ 0.42 : 덜 익음
    PERFECT_END: 0.92, // 0.42 ~ 0.92 : 딱 좋음!
    RISKY_END: 1.38,   // v1.1.1: 0.92 ~ 1.38 — '딱 좋음!' 이후 탐까지의 여유를 2배(0.23→0.46)로 늘림
    WARN_AT: 1.24,     // 1.24 ~ 1.38 : 타기 직전 경고음 + 붉은 펄스 게이지
    MAX_PROGRESS: 1.6
  };

  /* ---------- 원재료 (냉장고 · 식재료 선반) ---------- */
  const RAW = {
    egg:          { id: 'egg',          name: '계란',     icon: '🥚', src: 'fridge', stage: 1, note: '계란후라이·볶음밥' },
    green_onion:  { id: 'green_onion',  name: '대파',     icon: '🌿', src: 'fridge', stage: 1, note: '도마에서 썰어요' },
    rice:         { id: 'rice',         name: '밥',       icon: '🍚', src: 'fridge', stage: 2, note: '볶음밥 재료' },
    ramen:        { id: 'ramen',        name: '라면',     icon: '🍥', src: 'shelf',  stage: 1, note: '썬 대파와 함께' }
  };

  /* ---------- 레시피 (데이터 주도) ---------- */
  const RECIPES = [
    {
      id: 'fried_egg',
      name: '계란후라이',
      icon: '🍳',
      price: 5000,
      cookware: 'pan',
      ingredients: ['egg'],
      cookTime: 14.0,
      unlockStage: 1,
      tagline: '노른자 촉촉 · 가장자리 바삭',
      steps: ['🥚 계란을 팬에 올리기', '🔥 딱 좋을 때까지 익히기', '🍽️ 접시에 담기', '🙋 손님에게 서빙'],
      flow: ['🧊 냉장고', '🔥 화구 · 프라이팬', '🍽️ 접시', '🙋 서빙'],
      bookTip: '계란을 프라이팬에 올리고, 초록빛 “딱 좋음!” 구간일 때 접시에 담아요.'
    },
    {
      id: 'ramen',
      name: '라면',
      icon: '🍜',
      price: 7000,
      cookware: 'pot',
      ingredients: ['ramen', 'chopped_onion'],
      cookTime: 19.0,
      unlockStage: 1,
      tagline: '대파 송송 · 얼큰한 한 냄비',
      steps: ['🌿 대파를 도마에서 썰기', '🍥 냄비에 라면 + 썬 대파 (순서 자유)', '🔥 보글보글 끓이기', '🍽️ 그릇에 담기', '🙋 서빙'],
      flow: ['🧊 냉장고 · 대파', '🔪 도마 썰기', '🧺 선반 · 라면', '🔥 화구 · 냄비', '🍽️ 그릇', '🙋 서빙'],
      bookTip: '썬 대파와 라면은 넣는 순서가 자유로워요. 둘 다 냄비에 들어가면 끓기 시작!'
    },
    {
      id: 'fried_rice',
      name: '볶음밥',
      icon: '🍚',
      price: 9000,
      cookware: 'pan',
      ingredients: ['rice', 'egg', 'chopped_onion'],
      cookTime: 18.0,
      unlockStage: 2,
      tagline: '고슬고슬 계란 대파 볶음밥',
      steps: ['🍚 밥을 먼저 팬에 (그다음 계란·썬 대파)', '🔥 노릇하게 볶기', '🍽️ 접시에 담기', '🙋 서빙'],
      flow: ['🧊 냉장고 · 밥·계란·대파', '🔪 도마 썰기', '🔥 화구 · 프라이팬', '🍽️ 접시', '🙋 서빙'],
      bookTip: '밥을 먼저 팬에 올린 뒤 계란·썬 대파를 더하면 조리 시작!'
    }
  ];

  /* ---------- 완성 품질 ---------- */
  const QUALITY = {
    perfect: { id: 'perfect', name: '딱 좋음', icon: '✨', pay: 1.0, tip: true,  sat: 1 },
    good:    { id: 'good',    name: '약간 바삭', icon: '👌', pay: 0.85, tip: false, sat: 0 },
    raw:     { id: 'raw',     name: '덜 익음',  icon: '😖', pay: 0.55, tip: false, sat: -1 },
    burnt:   { id: 'burnt',   name: '탐',       icon: '🔥', pay: 0.3,  tip: false, sat: -2 }
  };

  function qualityFromProgress(p) {
    if (p < THRESH.RAW_END) return 'raw';
    if (p < THRESH.PERFECT_END) return 'perfect';
    if (p < THRESH.RISKY_END) return 'good';
    return 'burnt';
  }

  function cookStatus(p) {
    if (p < THRESH.RAW_END) return { id: 'raw', text: '덜 익음', color: '#e8b04a' };
    if (p < THRESH.PERFECT_END) return { id: 'perfect', text: '딱 좋음!', color: '#3fa66a' };
    if (p < THRESH.RISKY_END) {
      if (p >= THRESH.WARN_AT) return { id: 'risky', text: '곧 탐!', color: '#d9483b', warn: true };
      return { id: 'risky', text: '탈 위험!', color: '#e2674a', warn: false };
    }
    return { id: 'burnt', text: '탐!', color: '#b83227' };
  }

  /* ---------- 기본 아이템 표 (원재료 + 접시 + 완성 요리) ---------- */
  const ITEMS = {};
  Object.keys(RAW).forEach(function (k) { ITEMS[k] = Object.assign({ kind: 'raw' }, RAW[k]); });
  ITEMS.chopped_onion = { id: 'chopped_onion', kind: 'raw', name: '썬 대파', icon: '🔪', note: '라면·볶음밥 재료' };
  ITEMS.plate = { id: 'plate', kind: 'plate', name: '깨끗한 접시', icon: '🍽️' };
  ITEMS.dirty_plate = { id: 'dirty_plate', kind: 'dirty', name: '빈 접시', icon: '🍽️' };
  ITEMS.mop = { id: 'mop', kind: 'tool', name: '대걸레', icon: '🧹' };
  RECIPES.forEach(function (r) {
    ITEMS['dish_' + r.id] = { id: 'dish_' + r.id, kind: 'dish', name: r.name, icon: r.icon, recipe: r.id };
  });

  /* ---------- 가게 확장 단계 ---------- */
  const STAGES = [
    null,
    {
      n: 1, name: '작은 동네 식당', icon: '🏠',
      tables: 2, burners: 1, spawnMin: 13, spawnMax: 21, patience: 110, plates: 4, tipBonus: 0,
      recipes: ['fried_egg', 'ramen'],
      desc: '테이블 2 · 화구 1 · 접시 4장 · 계란후라이 · 라면'
    },
    {
      n: 2, name: '동네 단골 식당', icon: '🏡', price: 35000,
      tables: 4, burners: 2, spawnMin: 9.5, spawnMax: 15.5, patience: 120, plates: 6, tipBonus: 0,
      recipes: ['fried_egg', 'ramen', 'fried_rice'],
      desc: '테이블 4 · 화구 2 · 접시 6장 · 볶음밥 해금 · 🧑‍🍳 아르바이트 해금',
      perks: ['🪑 테이블 2 → 4개', '🔥 화구 1 → 2개', '🍽️ 접시 4 → 6장', '🍚 볶음밥 레시피 해금', '🧑‍🍳 아르바이트(서빙·설거지) 해금', '🚶 손님 방문 더 자주']
    },
    {
      n: 3, name: '인기 골목 맛집', icon: '🏮', price: 120000,
      tables: 6, burners: 3, spawnMin: 6.5, spawnMax: 11, patience: 130, plates: 8, tipBonus: 0.25,
      recipes: ['fried_egg', 'ramen', 'fried_rice'],
      desc: '테이블 6 · 화구 3 · 접시 8장 · 팁 +25% · 꽃·조명 장식',
      perks: ['🪑 테이블 4 → 6개', '🔥 화구 2 → 3개', '🍽️ 접시 6 → 8장', '💰 팁 보너스 +25%', '🌼 꽃·화분·펜던트 조명 장식']
    }
  ];

  /* ---------- 개별 업그레이드 ---------- */
  const UPGRADES = {
    speed: {
      id: 'speed', name: '조리 속도', icon: '🔥', max: 3,
      cost: [7000, 16000, 32000],
      desc: '레벨당 조리 시간 8% 단축',
      benefit: function (l) { return l ? ('조리 -' + (l * 8) + '%') : '기본 속도'; }
    },
    interior: {
      id: 'interior', name: '인테리어', icon: '🪴', max: 3,
      cost: [6000, 14000, 26000],
      desc: '레벨당 팁 보너스 +6% (화분 · 러그 · 꽃병)',
      benefit: function (l) { return l ? ('팁 +' + (l * 6) + '%') : '기본 장식'; }
    }
  };

  /* ---------- 아르바이트(직원) — 2단계부터 고용 (역할별 따로) · 하루 급여는 영업 마감 정산에서 차감 ---------- */
  const STAFF = {
    server: {
      id: 'server', role: 'server', name: '서빙 알바', icon: '🧑‍🍳', wage: 3000, unlockStage: 2,
      desc: '주문 받기 · 카운터/화구의 완성 요리를 손님에게 서빙 · 빈 접시를 개수대로',
      short: '주문 받기 · 서빙 · 빈 접시 정리'
    },
    washer: {
      id: 'washer', role: 'washer', name: '설거지 알바', icon: '🧽', wage: 2500, unlockStage: 2,
      desc: '빈 접시를 모아 개수대에서 설거지 → 접시 더미로 돌려놓기',
      short: '빈 접시 수거 · 설거지 · 접시 더미 복귀'
    }
  };
  const PLATE_BUY_PRICE = 500;
  const SHOP_NAME_DEFAULT = '저사양 키친';
  const SHOP_NAME_MAX = 16;

  window.LSK_DATA = {
    VERSION: '1.1.1',
    THRESH: THRESH,
    STAFF: STAFF,
    PLATE_BUY_PRICE: PLATE_BUY_PRICE,
    SHOP_NAME_DEFAULT: SHOP_NAME_DEFAULT,
    SHOP_NAME_MAX: SHOP_NAME_MAX,
    RAW: RAW,
    RECIPES: RECIPES,
    QUALITY: QUALITY,
    ITEMS: ITEMS,
    STAGES: STAGES,
    UPGRADES: UPGRADES,
    qualityFromProgress: qualityFromProgress,
    cookStatus: cookStatus,
    recipeById: function (id) { for (let i = 0; i < RECIPES.length; i++) if (RECIPES[i].id === id) return RECIPES[i]; return null; },
    itemsInSource: function (src) {
      return Object.keys(RAW).map(function (k) { return RAW[k]; }).filter(function (it) { return it.src === src; });
    }
  };
})();
