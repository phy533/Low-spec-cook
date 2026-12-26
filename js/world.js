/* =====================================================
   저사양 키친 — 3D 월드 (밝은 동네 식당 · 키친 · 손님 · 아이템)
   ALPHA v1.1.1
   - 지파(Z-fighting) 제거: 개수대 분리 단차 · 팬트리 선반 폭 보정
   - 하얀 타일 주방 / 따뜻한 우드 홀 분리 (낮은 카운터 벽 + 가운데 넓은 통로)
   - 여닫는 유리문(딩동) · 여닫는 냉장고 문 · 3D 쓰레기통/대걸레 · 접시 더미 · 카운터 임시 자리 · 얼룩 데칼
   - 아르바이트(서빙·설거지) 3D 직원
   - 정적 지오메트리는 재질별로 병합(드로우콜 절약)
   - 화구 · 도마 · 테이블 접시 · 손님 · 손에 든 아이템 · 튜토리얼 비컨은 동적
   ===================================================== */
window.LSKWorld = (function () {
  'use strict';

  const H = 3.0; // 천장 높이

  const STAGE_BOUNDS = {
    1: { x0: -4, x1: 4, z0: -3.6, z1: 4.4 },
    2: { x0: -5.5, x1: 5.5, z0: -3.6, z1: 6.6 },
    3: { x0: -5.5, x1: 5.5, z0: -3.6, z1: 8.8 }
  };
  const TABLES = [
    { x: -2.1, z: 2.6 }, { x: 2.1, z: 2.6 },
    { x: -3.7, z: 5.2 }, { x: 3.7, z: 5.2 },
    { x: -3.7, z: 7.5 }, { x: 3.7, z: 7.5 }
  ];
  const BURNER_GAP = 1.0;                          // 화구 간 중심 간격 — 3단계 3구 + 개수대 + 도마 + 접시가 뒷 조리대에 나란히 들어가게
  const BURNER_X = [-1.75, -1.75 + BURNER_GAP, -1.75 + BURNER_GAP * 2];
  const STOVE_Z = -3.23;
  const BOARD = { x: 1.66, z: -3.2 };
  const PLATES = { x: 2.38, z: -3.2 };
  const SINK = { x: 0.94, z: -3.18 };               // 뒷 조리대 — 화구와 도마 사이
  const DOOR_HALF = 0.62;
  const DIVIDER_Z = 1.05;   // v1.1.1: 홀/주방을 나누는 낮은 카운터 벽의 z 위치
  const GAP_HALF = 0.95;    // 가운데 열린 통로 반폭 (통로 폭 1.9 m)

  const FONT = "'Noto Sans CJK KR', 'Noto Sans KR', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif";

  /* =====================================================
     작은 유틸
     ===================================================== */
  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function mulberry(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function hexToRgb(hex) { return { r: (hex >> 16) & 255, g: (hex >> 8) & 255, b: hex & 255 }; }
  function lerp3(a, b, c, p, lo, hi) {
    // 0..lo: a→b, hi 이상: b→c
    let ra, rb, rc, g1, g2;
    if (p <= lo) { g1 = p / lo; ra = hexToRgb(a); rb = hexToRgb(b); return { r: ra.r + (rb.r - ra.r) * g1, g: ra.g + (rb.g - ra.g) * g1, b: ra.b + (rb.b - ra.b) * g1 }; }
    if (p <= hi) return hexToRgb(b);
    g2 = clamp((p - hi) / 0.3, 0, 1); rb = hexToRgb(b); rc = hexToRgb(c);
    return { r: rb.r + (rc.r - rb.r) * g2, g: rb.g + (rc.g - rb.g) * g2, b: rb.b + (rc.b - rb.b) * g2 };
  }

  /* =====================================================
     메인 팩토리
     ===================================================== */
  function create(THREE, scene) {
    const D = window.LSK_DATA;

    /* ---------- 캔버스 텍스처 ---------- */
    function canvasTex(w, h, draw) {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      draw(ctx, w, h);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    }

    const floorTex = canvasTex(256, 256, function (ctx, w, h) {
      ctx.fillStyle = '#c8965c'; ctx.fillRect(0, 0, w, h);
      const rows = 4;
      for (let r = 0; r < rows; r++) {
        const y = r * (h / rows);
        const shade = [0, 10, -8, 5][r];
        ctx.fillStyle = 'rgb(' + (201 + shade) + ',' + (151 + shade) + ',' + (93 + shade) + ')';
        ctx.fillRect(0, y, w, h / rows);
        // 판 내부 결
        for (let i = 0; i < 26; i++) {
          ctx.strokeStyle = 'rgba(120,80,40,' + (0.04 + Math.random() * 0.06) + ')';
          ctx.lineWidth = 1;
          const yy = y + 4 + Math.random() * (h / rows - 8);
          ctx.beginPath(); ctx.moveTo(0, yy); ctx.bezierCurveTo(w * 0.3, yy + 2, w * 0.6, yy - 2, w, yy); ctx.stroke();
        }
        ctx.fillStyle = 'rgba(90,58,28,0.55)';
        ctx.fillRect(0, y, w, 2);
        ctx.fillRect(0, y + h / rows - 2, w, 2);
        // 세로 이음매 (엇갈리게)
        const seam = (r % 2) * (w / 2) + w * 0.18;
        ctx.fillRect(seam, y, 2, h / rows);
      }
    });
    floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;

    const tileTex = canvasTex(128, 128, function (ctx, w, h) {
      ctx.fillStyle = '#e9dcc4'; ctx.fillRect(0, 0, w, h);
      const n = 4, s = w / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const v = 250 - ((i * 7 + j * 13) % 5);
        ctx.fillStyle = 'rgb(' + v + ',' + (v - 4) + ',' + (v - 18) + ')';
        ctx.fillRect(i * s + 1.5, j * s + 1.5, s - 3, s - 3);
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.fillRect(i * s + 4, j * s + 4, s - 8, 3);
      }
    });
    tileTex.wrapS = tileTex.wrapT = THREE.RepeatWrapping;
    tileTex.repeat.set(8.2, 1.1);

    /* v1.1.1: 하얀 타일 주방 벽 · 밝은 흰색/연회색 체크 타일 주방 바닥 */
    function drawWhiteTiles(ctx, w, h) {
      ctx.fillStyle = '#c9d3d9'; ctx.fillRect(0, 0, w, h);
      const n = 2, s = w / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const v = 253 - ((i * 5 + j * 9) % 4);
        ctx.fillStyle = 'rgb(' + v + ',' + v + ',' + (v - 1) + ')';
        ctx.fillRect(i * s + 2, j * s + 2, s - 4, s - 4);
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        ctx.fillRect(i * s + 4, j * s + 4, s - 8, 3);
        ctx.fillStyle = 'rgba(168,184,196,0.38)';
        ctx.fillRect(i * s + 4, j * s + s - 7, s - 8, 3);
      }
    }
    const whiteTileTex = canvasTex(128, 128, drawWhiteTiles);
    whiteTileTex.wrapS = whiteTileTex.wrapT = THREE.RepeatWrapping;
    const whiteTileSideTex = canvasTex(128, 128, drawWhiteTiles);
    whiteTileSideTex.wrapS = whiteTileSideTex.wrapT = THREE.RepeatWrapping;
    const kitchenFloorTex = canvasTex(256, 256, function (ctx, w, h) {
      ctx.fillStyle = '#c3ced5'; ctx.fillRect(0, 0, w, h);
      const n = 4, s = w / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const cx = i * s, cy = j * s;
        ctx.fillStyle = ((i + j) % 2 === 0) ? '#f7fafb' : '#e4ecf0';
        ctx.fillRect(cx + 2, cy + 2, s - 4, s - 4);
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.fillRect(cx + 5, cy + 5, s - 10, 4);
        ctx.fillStyle = 'rgba(158,176,188,0.28)';
        ctx.fillRect(cx + 5, cy + s - 9, s - 10, 4);
      }
    });
    kitchenFloorTex.wrapS = kitchenFloorTex.wrapT = THREE.RepeatWrapping;

    const skyTex = canvasTex(64, 256, function (ctx, w, h) {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#78bdf0'); g.addColorStop(0.55, '#bfe3fa'); g.addColorStop(1, '#f4fbff');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    });

    /* ---------- 재질 ---------- */
    const lam = function (c, o) { return new THREE.MeshLambertMaterial(Object.assign({ color: c }, o || {})); };
    const M = {
      floor: new THREE.MeshLambertMaterial({ map: floorTex }),
      wall: lam(0xeedcc0),
      ceil: new THREE.MeshBasicMaterial({ color: 0xf2e5ce }),
      wainscot: lam(0x5f9e8c),
      wood: lam(0xa76f3f),
      woodTop: lam(0xd7a868),
      woodDark: lam(0x7a4c2c),
      cabinet: lam(0xead5ae),
      steel: lam(0xc7d0d5),
      steelDark: lam(0x454b53),
      black: lam(0x2b2e33),
      white: lam(0xfdfdf8),
      tile: new THREE.MeshLambertMaterial({ map: tileTex }),
      whiteTile: new THREE.MeshLambertMaterial({ map: whiteTileTex, emissive: 0x3a3f42, emissiveMap: whiteTileTex }),
      whiteTileSide: new THREE.MeshLambertMaterial({ map: whiteTileSideTex, emissive: 0x3a3f42, emissiveMap: whiteTileSideTex }),
      kitchenFloor: new THREE.MeshLambertMaterial({ map: kitchenFloorTex, emissive: 0x30363a, emissiveMap: kitchenFloorTex }),
      woodWarm: lam(0xb17a45),
      cabinetWhite: lam(0xeef2f2),
      trashBody: lam(0x7e8a93),
      trashDark: lam(0x4f5961),
      fridgeGlow: new THREE.MeshBasicMaterial({ color: 0xe4f5ff }),
      fridgeInner: lam(0xbfe0ef),
      fridgeShelf: new THREE.MeshBasicMaterial({ color: 0xd7effa }),
      doorGlass: new THREE.MeshBasicMaterial({ color: 0xcfeaf7, transparent: true, opacity: 0.24, depthWrite: false }),
      mopStick: lam(0xbe8f57),
      mopHead: lam(0xe3e8ea),
      shard: lam(0xf8fafb),
      messDark: lam(0x6b5138),
      glass: new THREE.MeshBasicMaterial({ color: 0xd4ecf7, transparent: true, opacity: 0.2, depthWrite: false }),
      bulb: new THREE.MeshBasicMaterial({ color: 0xffeeb5 }),
      shade: lam(0xe2674a, { side: THREE.DoubleSide }),
      shade2: lam(0xf0b64c, { side: THREE.DoubleSide }),
      shade3: lam(0x5aa993, { side: THREE.DoubleSide }),
      leaf: lam(0x57a055),
      leaf2: lam(0x79bb68),
      pot: lam(0xd98a5e),
      soil: lam(0x6b4a34),
      rug: lam(0xe2674a),
      rug2: lam(0xf0c06a),
      chair: lam(0x8a5a38),
      chairSeat: lam(0xeedcbd),
      frame: lam(0x6e4526),
      panel: lam(0x94622f),
      slat: lam(0xb98652),
      red: lam(0xd9483b),
      jarA: lam(0xe8a33d),
      jarB: lam(0x6ea3c9),
      crate: lam(0xc79f68),
      flower: lam(0xf29bb5),
      flower2: lam(0xf7d04a),
      road: lam(0x8d9299),
      curb: lam(0xc7c0b2),
      sidewalk: lam(0xd8d1c4),
      grass: lam(0x9ccf86),
      bld1: lam(0xf1c9a8), bld2: lam(0xa9cfe0), bld3: lam(0xf0d98a), bld4: lam(0xc9b6dc), bld5: lam(0xb9d9b0),
      win: lam(0x6d8ea6),
      treeTrunk: lam(0x8a6242),
      treeLeaf: lam(0x5aa85e),
      sky: new THREE.MeshBasicMaterial({ map: skyTex, fog: false }),
      flame: new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0.85 })
    };
    M.steelPot = M.steel.clone(); M.steelPot.side = THREE.DoubleSide;
    M.steelPot.color.set(0xcfd8dc);

    /* ---------- 조명 ---------- */
    const hemi = new THREE.HemisphereLight(0xfff0d8, 0xa5835f, 0.72);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffe8c2, 1.18);
    sun.position.set(8, 14, 20); sun.target.position.set(0, 0.6, 0.5);
    scene.add(sun); scene.add(sun.target);
    const fillN = new THREE.DirectionalLight(0xffe2c6, 0.42);
    fillN.position.set(-5, 7, -10); scene.add(fillN);
    const fillW = new THREE.DirectionalLight(0xffedd8, 0.26);
    fillW.position.set(-12, 6, 6); scene.add(fillW);
    scene.fog = new THREE.Fog(0xeaf4fa, 34, 90);

    /* ---------- 24시간 낮 · 새벽 · 노을 · 밤 (영업 시계에 따라 하늘·햇빛·바깥 풍경 부드럽게 전환) ----------
       05:00–07:00 새벽(밤→새벽→낮) · 07:00–17:00 밝은 낮 · 17:00–19:30 노을 · 19:30–05:00 밤 */
    const OUTDOOR = [
      { mat: M.road, k: 1 }, { mat: M.sidewalk, k: 1 }, { mat: M.grass, k: 1 },
      { mat: M.bld1, k: 0.9 }, { mat: M.bld2, k: 0.9 }, { mat: M.bld3, k: 0.9 }, { mat: M.bld4, k: 0.9 }, { mat: M.bld5, k: 0.9 },
      { mat: M.treeTrunk, k: 1 }, { mat: M.treeLeaf, k: 1 }, { mat: M.win, k: 0.85 }
    ];
    OUTDOOR.forEach(function (o) {
      o.day = o.mat.color.clone();
      o.night = o.mat.color.clone().lerp(new THREE.Color(0x18213c), 0.78);
    });
    // 팔레트 순서: [낮, 새벽, 노을, 밤]
    const DN = {
      sunI:    [1.18, 0.55, 0.80, 0.10],
      sunC:    [0xffe8c2, 0xffc7b0, 0xff9a52, 0x8fa2d8],
      sunY:    [14, 8, 6, 10],
      hemiI:   [0.72, 0.66, 0.66, 0.70],
      hemiSky: [0xfff0d8, 0xffdcd8, 0xffd1a3, 0xffe4bd],
      hemiGnd: [0xa5835f, 0x7a6660, 0x8a6148, 0x5e4c40],
      fillN:   [0.42, 0.48, 0.48, 0.62],
      fillNc:  [0xffe2c6, 0xffd9cc, 0xffcf9c, 0xffd2a0],
      fillW:   [0.26, 0.32, 0.36, 0.46],
      fillWc:  [0xffedd8, 0xffc2c2, 0xffb98a, 0xffc58e],
      skyTint: [0xffffff, 0xc9b6e8, 0xffb27a, 0x2c3768],
      bg:      [0xbfe3fa, 0x8f9fd0, 0xf0a26c, 0x111a33],
      fog:     [0xeaf4fa, 0xaab6dd, 0xf2b184, 0x1a2440],
      glass:   [0xd4ecf7, 0xc7c2ec, 0xffc39a, 0x5b6f9c],
      out:     [0, 0.60, 0.55, 1],
      winE:    [0, 0.45, 0.60, 1]
    };
    const _dnA = new THREE.Color();
    function dnMix(target, hex4, w4) {
      let r = 0, g = 0, b = 0;
      for (let i = 0; i < 4; i++) { _dnA.setHex(hex4[i]); r += _dnA.r * w4[i]; g += _dnA.g * w4[i]; b += _dnA.b * w4[i]; }
      target.setRGB(r, g, b);
    }
    function dnNum(arr, w4) { return arr[0] * w4[0] + arr[1] * w4[1] + arr[2] * w4[2] + arr[3] * w4[3]; }
    function dnSmooth(a, b, x) { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
    let dnLastT = -999;
    let dnInfo = { phase: 'day', weights: { day: 1, dawn: 0, sunset: 0, night: 0 }, sunI: 1.18, hemiI: 0.72, out: 0, winE: 0, bg: '#bfe3fa', skyTint: '#ffffff' };
    function applyTimeOfDay(mins, force) {
      const t = clamp(+mins || 0, 0, 1440);
      if (!force && Math.abs(t - dnLastT) < 0.2) return dnInfo;
      dnLastT = t;
      // 가중치 [낮, 새벽, 노을, 밤]
      let wD = 0, wDa = 0, wS = 0, wN = 0;
      if (t < 300) wN = 1;                                           // 00:00–05:00 밤
      else if (t < 360) { const k = dnSmooth(300, 360, t); wN = 1 - k; wDa = k; }   // 05:00–06:00 밤→새벽
      else if (t < 420) { const k = dnSmooth(360, 420, t); wDa = 1 - k; wD = k; }   // 06:00–07:00 새벽→낮
      else if (t < 1020) wD = 1;                                     // 07:00–17:00 낮
      else if (t < 1080) { const k = dnSmooth(1020, 1080, t); wD = 1 - k; wS = k; } // 17:00–18:00 낮→노을
      else if (t < 1110) wS = 1;                                     // 18:00–18:30 노을
      else if (t < 1170) { const k = dnSmooth(1110, 1170, t); wS = 1 - k; wN = k; } // 18:30–19:30 노을→밤
      else wN = 1;                                                   // 19:30–24:00 밤
      const w4 = [wD, wDa, wS, wN];
      sun.intensity = dnNum(DN.sunI, w4);
      dnMix(sun.color, DN.sunC, w4);
      sun.position.y = dnNum(DN.sunY, w4);
      hemi.intensity = dnNum(DN.hemiI, w4);
      dnMix(hemi.color, DN.hemiSky, w4);
      dnMix(hemi.groundColor, DN.hemiGnd, w4);
      fillN.intensity = dnNum(DN.fillN, w4);
      dnMix(fillN.color, DN.fillNc, w4);
      fillW.intensity = dnNum(DN.fillW, w4);
      dnMix(fillW.color, DN.fillWc, w4);
      dnMix(M.sky.color, DN.skyTint, w4);
      dnMix(scene.background, DN.bg, w4);
      dnMix(scene.fog.color, DN.fog, w4);
      dnMix(M.glass.color, DN.glass, w4);
      const out = dnNum(DN.out, w4), winE = dnNum(DN.winE, w4);
      for (let i = 0; i < OUTDOOR.length; i++) {
        const o = OUTDOOR[i];
        o.mat.color.copy(o.day).lerp(o.night, Math.min(1, out * o.k));
      }
      M.win.emissive.setRGB(1.0 * winE, 0.78 * winE, 0.42 * winE); // 밤에 멀리 건물 창문이 노랗게 불 켜진 느낌
      M.bulb.color.setRGB(1, 0.93 + 0.04 * wN, 0.71 + 0.14 * wN);  // 밤엔 펜던트 전구가 더 따뜻하게
      const names = ['day', 'dawn', 'sunset', 'night'];
      let bi = 0; for (let i = 1; i < 4; i++) if (w4[i] > w4[bi]) bi = i;
      dnInfo = {
        phase: names[bi],
        weights: { day: +wD.toFixed(3), dawn: +wDa.toFixed(3), sunset: +wS.toFixed(3), night: +wN.toFixed(3) },
        sunI: +sun.intensity.toFixed(3), hemiI: +hemi.intensity.toFixed(3), out: +out.toFixed(3), winE: +winE.toFixed(2),
        bg: '#' + scene.background.getHexString(), skyTint: '#' + M.sky.color.getHexString(), glass: '#' + M.glass.color.getHexString()
      };
      return dnInfo;
    }

    /* ---------- 그룹 ---------- */
    const shell = new THREE.Group(); shell.name = 'shell'; scene.add(shell);
    const stageGroup = new THREE.Group(); stageGroup.name = 'stage'; scene.add(stageGroup);
    const labelGroup = new THREE.Group(); labelGroup.name = 'labels'; scene.add(labelGroup);
    const dyn = new THREE.Group(); dyn.name = 'dyn'; scene.add(dyn);
    const fxGroup = new THREE.Group(); fxGroup.name = 'fx'; scene.add(fxGroup);

    /* ---------- 튜토리얼 가이드 비컨 (바닥 링 + 통통 튀는 화살표) ---------- */
    const guideGroup = new THREE.Group(); guideGroup.name = 'guide'; guideGroup.visible = false; scene.add(guideGroup);
    let guideRingA, guideRingB, guideArrow, guideDot, guideTime = 0;
    (function buildGuide() {
      const ringMat = new THREE.MeshBasicMaterial({ color: 0xffc93a, transparent: true, opacity: 0.92, depthWrite: false });
      ringMat.userData.own = true;
      guideRingA = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.038, 8, 40), ringMat);
      guideRingA.rotation.x = Math.PI / 2; guideRingA.position.y = 0.03; guideRingA.renderOrder = 4; guideGroup.add(guideRingA);
      const ring2Mat = new THREE.MeshBasicMaterial({ color: 0xfff1b8, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide });
      ring2Mat.userData.own = true;
      guideRingB = new THREE.Mesh(new THREE.RingGeometry(0.14, 0.21, 28), ring2Mat);
      guideRingB.rotation.x = -Math.PI / 2; guideRingB.position.y = 0.035; guideRingB.renderOrder = 4; guideGroup.add(guideRingB);
      const arrMat = new THREE.MeshBasicMaterial({ color: 0xffc22e });
      arrMat.userData.own = true;
      guideArrow = new THREE.Mesh(new THREE.ConeGeometry(0.115, 0.24, 16), arrMat);
      guideArrow.rotation.x = Math.PI; guideArrow.position.y = 1.9; guideGroup.add(guideArrow);
      guideDot = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), new THREE.MeshBasicMaterial({ color: 0xfff6cf }));
      guideDot.material.userData.own = true;
      guideDot.position.y = 2.07; guideGroup.add(guideDot);
    })();
    const custGroup = new THREE.Group(); custGroup.name = 'customers'; scene.add(custGroup);
    const chefGroup = new THREE.Group(); chefGroup.name = 'chefs'; scene.add(chefGroup); // 멀티플레이 다른 셰프들
    const staffGroup = new THREE.Group(); staffGroup.name = 'staff'; scene.add(staffGroup); // v1.1.1 아르바이트 직원들

    /* =====================================================
       배치(Batch) — 재질별 지오메트리 병합
       ===================================================== */
    function mergeGeos(list) {
      let count = 0;
      for (let i = 0; i < list.length; i++) count += list[i].attributes.position.count;
      const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), uv = new Float32Array(count * 2);
      let o = 0;
      for (let i = 0; i < list.length; i++) {
        const g = list[i];
        pos.set(g.attributes.position.array, o * 3);
        nor.set(g.attributes.normal.array, o * 3);
        if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
        o += g.attributes.position.count;
      }
      const out = new THREE.BufferGeometry();
      out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      out.computeBoundingSphere();
      return out;
    }
    const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
    function Batcher() {
      const buckets = new Map();
      return {
        add: function (mat, geo, x, y, z, rx, ry, rz, sx, sy, sz) {
          const g = geo.index ? geo.toNonIndexed() : geo.clone();
          _e.set(rx || 0, ry || 0, rz || 0);
          _q.setFromEuler(_e);
          _v.set(x || 0, y || 0, z || 0);
          _s.set(sx == null ? 1 : sx, sy == null ? 1 : sy, sz == null ? 1 : sz);
          _m4.compose(_v, _q, _s);
          g.applyMatrix4(_m4);
          if (!buckets.has(mat)) buckets.set(mat, []);
          buckets.get(mat).push(g);
          geo.dispose();
        },
        box: function (mat, w, h, d, x, y, z, ry) { this.add(mat, new THREE.BoxGeometry(w, h, d), x, y, z, 0, ry || 0, 0); },
        cyl: function (mat, rt, rb, h, seg, x, y, z, rx, ry, rz) { this.add(mat, new THREE.CylinderGeometry(rt, rb, h, seg || 12), x, y, z, rx || 0, ry || 0, rz || 0); },
        sph: function (mat, r, ws, hs, x, y, z, sx, sy, sz) { this.add(mat, new THREE.SphereGeometry(r, ws || 10, hs || 8), x, y, z, 0, 0, 0, sx, sy, sz); },
        tor: function (mat, r, tube, x, y, z, rx, ry, rz) { this.add(mat, new THREE.TorusGeometry(r, tube, 8, 20), x, y, z, rx || 0, ry || 0, rz || 0); },
        build: function (parent) {
          buckets.forEach(function (list, mat) {
            const merged = mergeGeos(list);
            const mesh = new THREE.Mesh(merged, mat);
            mesh.matrixAutoUpdate = false;
            parent.add(mesh);
            for (let i = 0; i < list.length; i++) list[i].dispose();
          });
          buckets.clear();
        }
      };
    }

    function clearGroup(g) {
      const kill = [];
      g.traverse(function (o) {
        if (o.isMesh || o.isSprite) {
          kill.push(o);
        }
      });
      for (let i = 0; i < kill.length; i++) {
        const o = kill[i];
        if (o.geometry) o.geometry.dispose();
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (let k = 0; k < mats.length; k++) {
          const m = mats[k];
          if (!m) continue;
          if (m.userData && m.userData.own) {
            if (m.map) m.map.dispose();
            m.dispose();
          }
        }
      }
      while (g.children.length) g.remove(g.children[0]);
    }

    /* =====================================================
       SHELL (바닥 · 벽 · 천장 · 남쪽 유리 전면 · 바깥 거리)
       ===================================================== */
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    let floorMesh, kitchenFloorMesh, ceilMesh, westWall, eastWall, northWall, sWainL, sWainR, sTop, sGlassL, sGlassR;
    let sWainLGeo, sWainRGeo, sTopGeo, sGlassLGeo, sGlassRGeo;
    let W = {
      bounds: Object.assign({}, STAGE_BOUNDS[1]),
      stage: 1, colliders: [], stations: [], stationsById: {}
    };
    W.shopName = (window.LSK_DATA && window.LSK_DATA.SHOP_NAME_DEFAULT) || '저사양 키친';
    W.setTimeOfDay = applyTimeOfDay;
    W.timeInfo = function () { return dnInfo; };
    W.matInfo = function () {
      return {
        tileColor: '#' + M.tile.color.getHexString(), tileMap: !!(M.tile.map && M.tile.map.image), tileVer: M.tile.map ? M.tile.map.version : -1,
        floorColor: '#' + M.floor.color.getHexString(), floorMap: !!(M.floor.map && M.floor.map.image), floorVer: M.floor.map ? M.floor.map.version : -1,
        skyColor: '#' + M.sky.color.getHexString(), sunI: sun.intensity, hemiI: hemi.intensity
      };
    };
    applyTimeOfDay(540, true);

    function mk(geo, mat) { const m = new THREE.Mesh(geo, mat); shell.add(m); return m; }
    floorMesh = mk(new THREE.PlaneGeometry(1, 1), M.floor); floorMesh.rotation.x = -Math.PI / 2; floorMesh.position.y = 0.006;
    kitchenFloorMesh = mk(new THREE.PlaneGeometry(1, 1), M.kitchenFloor); kitchenFloorMesh.rotation.x = -Math.PI / 2; kitchenFloorMesh.position.y = 0.009;
    ceilMesh = mk(new THREE.PlaneGeometry(1, 1), M.ceil); ceilMesh.rotation.x = Math.PI / 2; ceilMesh.position.y = H;
    westWall = mk(unitBox, M.wall);
    eastWall = mk(unitBox, M.wall);
    northWall = mk(unitBox, M.wall);
    sWainL = mk(unitBox, M.woodWarm); sWainR = mk(unitBox, M.woodWarm); sTop = mk(unitBox, M.wall);
    sGlassLGeo = new THREE.PlaneGeometry(1, 1); sGlassLGeo.rotateY(Math.PI);
    sGlassRGeo = new THREE.PlaneGeometry(1, 1); sGlassRGeo.rotateY(Math.PI);
    sGlassL = mk(sGlassLGeo, M.glass); sGlassR = mk(sGlassRGeo, M.glass);
    sGlassL.renderOrder = 2; sGlassR.renderOrder = 2;
    const wainW = mk(unitBox, M.wainscot), wainE = mk(unitBox, M.wainscot), wainN = mk(unitBox, M.wainscot);
    W.wain = { w: wainW, e: wainE, n: wainN };

    // 바깥 거리 (고정)
    (function buildOutside() {
      const O = new Batcher();
      // 바닥(인도·도로·풀밭)
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(90, 60), M.sidewalk);
      ground.rotation.x = -Math.PI / 2; ground.position.set(0, -0.03, 22); shell.add(ground);
      const road = new THREE.Mesh(new THREE.PlaneGeometry(90, 7.5), M.road);
      road.rotation.x = -Math.PI / 2; road.position.set(0, -0.02, 17.2); shell.add(road);
      const grass = new THREE.Mesh(new THREE.PlaneGeometry(90, 5.2), M.grass);
      grass.rotation.x = -Math.PI / 2; grass.position.set(0, -0.021, 10.9); shell.add(grass);
      // 차선 점선
      for (let i = -8; i <= 8; i++) O.box(M.white, 1.6, 0.01, 0.16, i * 4.5, -0.012, 17.2);
      // 건너편 건물들
      const bl = [[-15, 6.2, 7], [-8.2, 5.4, 9], [-1.6, 6.8, 6.4], [5.4, 5.2, 8.4], [12.2, 6.4, 7.2], [19, 5.6, 6.6]];
      const bm = [M.bld1, M.bld2, M.bld3, M.bld4, M.bld5, M.bld2];
      for (let i = 0; i < bl.length; i++) {
        const x = bl[i][0], w = bl[i][1], h = bl[i][2];
        O.box(bm[i], w, h, 3.2, x, h / 2, 27.5);
        O.box(M.woodDark, w + 0.5, 0.35, 3.6, x, h + 0.17, 27.5);
        for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) {
          O.box(M.win, 1.15, 1.35, 0.1, x - w * 0.22 + c * w * 0.44, 2.0 + r * 2.6, 25.85);
        }
      }
      // 가로수
      const tr = [-10.5, -5.2, 4.8, 10.4];
      for (let i = 0; i < tr.length; i++) {
        const x = tr[i];
        O.cyl(M.treeTrunk, 0.18, 0.24, 2.4, 8, x, 1.2, 11.2);
        O.sph(M.treeLeaf, 1.25, 10, 8, x, 3.1, 11.2, 1, 0.92, 1);
        O.sph(M.leaf2, 0.9, 10, 8, x + 0.55, 2.5, 11.5, 1, 0.9, 1);
        O.sph(M.treeLeaf, 0.85, 10, 8, x - 0.5, 2.6, 11.6, 1, 0.9, 1);
      }
      O.build(shell);
      // 하늘
      const sky = new THREE.Mesh(new THREE.PlaneGeometry(110, 34), M.sky);
      sky.position.set(0, 11, 44); sky.rotation.y = Math.PI; shell.add(sky);
      // 인도 연석(도로 경계) + 가게 앞 좌우 울타리(산책 범위 경계)
      O.box(M.curb, 30, 0.14, 0.26, 0, 0.03, 13.55);
      O.box(M.treeLeaf, 0.55, 0.72, 8.9, -7.95, 0.34, 8.65);
      O.box(M.treeLeaf, 0.55, 0.72, 8.9, 7.95, 0.34, 8.65);
      O.box(M.woodDark, 0.6, 0.12, 8.9, -7.95, 0.74, 8.65);
      O.box(M.woodDark, 0.6, 0.12, 8.9, 7.95, 0.74, 8.65);
    })();

    function layoutShell() {
      const b = W.bounds, w = b.x1 - b.x0, d = b.z1 - b.z0, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
      // v1.1.1: 홀(따뜻한 우드 플랭크) / 주방(하얀 타일) 바닥을 z=DIVIDER_Z 로 나눠 각자 영역만 덮는다 (겹침 없음)
      const kdF = DIVIDER_Z - b.z0, hdF = b.z1 - DIVIDER_Z;
      floorMesh.position.set(cx, 0.006, DIVIDER_Z + hdF / 2); floorMesh.scale.set(w, hdF, 1);
      floorTex.repeat.set(w / 1.25, hdF / 1.25);
      kitchenFloorMesh.position.set(cx, 0.009, b.z0 + kdF / 2); kitchenFloorMesh.scale.set(w, kdF, 1);
      kitchenFloorTex.repeat.set(w / 1.15, kdF / 1.15);
      ceilMesh.position.set(cx, H, cz); ceilMesh.scale.set(w, d, 1);
      westWall.position.set(b.x0 - 0.09, H / 2, cz); westWall.scale.set(0.18, H, d + 0.36);
      eastWall.position.set(b.x1 + 0.09, H / 2, cz); eastWall.scale.set(0.18, H, d + 0.36);
      northWall.position.set(cx, H / 2, b.z0 - 0.09); northWall.scale.set(w + 0.36, H, 0.18);
      // 벽 하단 우드그린 웨인스코팅
      W.wain.w.position.set(b.x0 + 0.03, 0.46, cz); W.wain.w.scale.set(0.05, 0.92, d);
      W.wain.e.position.set(b.x1 - 0.03, 0.46, cz); W.wain.e.scale.set(0.05, 0.92, d);
      W.wain.n.position.set(cx, 0.46, b.z0 + 0.03); W.wain.n.scale.set(w, 0.92, 0.05);
      // 남쪽 벽면 (유리 전면)
      const wl = (-DOOR_HALF) - b.x0, wr = b.x1 - DOOR_HALF;
      sWainL.position.set(b.x0 + wl / 2, 0.47, b.z1 + 0.09); sWainL.scale.set(wl, 0.94, 0.18);
      sWainR.position.set(DOOR_HALF + wr / 2, 0.47, b.z1 + 0.09); sWainR.scale.set(wr, 0.94, 0.18);
      sTop.position.set(cx, 2.61, b.z1 + 0.09); sTop.scale.set(w, 0.78, 0.18);
      const gw = Math.max(0.2, wl - 0.1);
      sGlassL.position.set(b.x0 + 0.12 + gw / 2, 1.58, b.z1 + 0.05); sGlassL.scale.set(gw, 1.28, 1);
      const gw2 = Math.max(0.2, wr - 0.1);
      sGlassR.position.set(DOOR_HALF + 0.02 + gw2 / 2, 1.58, b.z1 + 0.05); sGlassR.scale.set(gw2, 1.28, 1);
    }
    layoutShell();

    /* =====================================================
       스테이지(집기 · 가구 · 라벨 · 충돌체 · 스테이션)
       ===================================================== */
    let menuBoard = null, shopSign = null;
    /* v1.1.1 동적 상태 (buildStage 에서 채운다) */
    let doorPivot = null, doorAngle = 0, doorOpenTarget = 0, doorChimeArmed = true, doorWasOpen = false;
    let fridgeGroup = null, fridgeDoorL = null, fridgeDoorR = null, fridgeOpenK = 0, fridgeTarget = 0;
    let plateStackGroup = null, plateStackShown = -1;
    let trashLid = null, trashLidT = 0;
    let mopFloor = null;
    let slotGroup = null, slotMeshes = [null, null, null, null, null, null];
    let sinkDirtyGroup = null, sinkDirtyShown = -1;
    let messGroup = null, messObjs = {}, messSeq = 0;
    let stageDyn = null, staffObjs = { server: null, washer: null };
    let signOutMesh = null;

    function makeMenuTexture(stage) {
      return canvasTex(512, 300, function (ctx, cw, ch) {
        ctx.fillStyle = '#3d4a3c'; ctx.fillRect(0, 0, cw, ch);
        ctx.strokeStyle = '#8a5e38'; ctx.lineWidth = 14; ctx.strokeRect(7, 7, cw - 14, ch - 14);
        ctx.fillStyle = '#fff4dc'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = '900 44px ' + FONT;
        ctx.fillText('오늘의 메뉴', cw / 2, 48);
        ctx.strokeStyle = 'rgba(255,244,220,0.5)'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(70, 76); ctx.lineTo(cw - 70, 76); ctx.stroke();
        ctx.textAlign = 'left'; ctx.font = '700 31px ' + FONT;
        let y = 114;
        D.RECIPES.forEach(function (r) {
          const on = r.unlockStage <= stage;
          ctx.fillStyle = on ? '#fff4dc' : 'rgba(255,244,220,0.3)';
          ctx.fillText(r.icon + ' ' + r.name, 58, y);
          ctx.textAlign = 'right';
          ctx.fillText(on ? ('₩' + r.price.toLocaleString('ko-KR')) : '준비 중', cw - 58, y);
          ctx.textAlign = 'left';
          y += 46;
        });
        if (stage < 3) {
          ctx.fillStyle = 'rgba(255,209,120,0.92)'; ctx.font = '700 23px ' + FONT; ctx.textAlign = 'center';
          ctx.fillText('새 메뉴 계속 추가 예정…', cw / 2, ch - 24);
        }
      });
    }
    /* v1.1.1: 가게 이름을 반영해 간판 캔버스를 다시 그린다 — 모서리는 투명(둥근 사각형 바깥 clearRect) */
    function makeSignTexture(name) {
      const nm = (String(name == null ? '' : name).trim().slice(0, 16)) || D.SHOP_NAME_DEFAULT || '저사양 키친';
      return canvasTex(512, 132, function (ctx, cw, ch) {
        ctx.clearRect(0, 0, cw, ch);
        ctx.fillStyle = '#fff4de'; rr(ctx, 4, 4, cw - 8, ch - 8, 26); ctx.fill();
        ctx.strokeStyle = '#b27d4b'; ctx.lineWidth = 8; rr(ctx, 8, 8, cw - 16, ch - 16, 22); ctx.stroke();
        ctx.fillStyle = '#c9583c'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        let fs = 66;
        ctx.font = '900 ' + fs + 'px ' + FONT;
        while (ctx.measureText(nm).width > cw - 84 && fs > 24) { fs -= 2; ctx.font = '900 ' + fs + 'px ' + FONT; }
        ctx.fillText(nm, cw / 2, 55);
        ctx.fillStyle = '#8a6238'; ctx.font = '800 21px ' + FONT;
        ctx.fillText('L O W - S P E C   K I T C H E N', cw / 2, 106);
      });
    }

    function makeLabelSprite(text, x, y, z, scale) {
      const cw = 256, chh = 64;
      const c = document.createElement('canvas'); c.width = cw; c.height = chh;
      const ctx = c.getContext('2d');
      ctx.clearRect(0, 0, cw, chh);
      ctx.fillStyle = 'rgba(52,34,20,0.86)';
      rr(ctx, 6, 8, cw - 12, chh - 16, 22); ctx.fill();
      ctx.strokeStyle = 'rgba(255,236,205,0.5)'; ctx.lineWidth = 2.5; rr(ctx, 6, 8, cw - 12, chh - 16, 22); ctx.stroke();
      ctx.fillStyle = '#fff5e4'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = '800 30px ' + FONT;
      ctx.fillText(text, cw / 2, chh / 2 + 1);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
      mat.userData.own = true;
      const sp = new THREE.Sprite(mat);
      const sc = scale || 1;
      sp.scale.set(0.78 * sc, 0.195 * sc, 1);
      sp.userData.bs = { x: 0.78 * sc, y: 0.195 * sc };
      sp.position.set(x, y, z);
      sp.renderOrder = 8;
      labelGroup.add(sp);
      labelSprites.push(sp);
      return sp;
    }
    const labelSprites = [];
    function makeTableCard(n, tx, tz) {
      const tex = canvasTex(128, 96, function (ctx, cw, ch) {
        ctx.fillStyle = '#fff6e4'; rr(ctx, 4, 4, cw - 8, ch - 8, 22); ctx.fill();
        ctx.strokeStyle = '#e2674a'; ctx.lineWidth = 8; rr(ctx, 4, 4, cw - 8, ch - 8, 22); ctx.stroke();
        ctx.fillStyle = '#c9583c'; ctx.font = '900 52px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(n), cw / 2, ch / 2 + 2);
      });
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true }); mat.userData.own = true;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.128), mat);
      m.position.set(tx + 0.3, 0.81, tz - 0.3);
      m.rotation.order = 'YXZ'; m.rotation.y = Math.PI; m.rotation.x = 0.3;
      labelGroup.add(m);
    }

    function buildStage(stage, up) {
      W.stage = stage; W.up = up || { speed: 0, interior: 0 };
      const st = D.STAGES[stage];
      clearGroup(stageGroup); clearGroup(labelGroup);
      labelSprites.length = 0;
      menuBoard = null; shopSign = null;
      if (W.menuTex) { W.menuTex.dispose(); W.menuTex = null; }
      if (W.signTex) { W.signTex.dispose(); W.signTex = null; }
      W.bounds = Object.assign({}, STAGE_BOUNDS[stage]);
      // 플레이어가 걷을 수 있는 전체 범위 — 실내 + 문 밖 인도(연석까지). 경계는 collide() 가 사용
      W.walk = { x0: -7.6, x1: 7.6, z0: W.bounds.z0, z1: 13.25 };
      layoutShell();
      const b = W.bounds, w = b.x1 - b.x0, z1 = b.z1;
      const nb = st.burners, nt = st.tables, upg = W.up;

      const K = Batcher();
      /* ---------- 냉장고 몸통 (v1.1.1: 문 2짝은 여닫는 동적 오브젝트로 따로 만든다) ---------- */
      K.box(M.white, 0.88, 2.0, 0.58, -3.12, 1.0, -3.31);   // 몸통 앞면 z = -3.02 (문짝과 10cm 깊이의 안쪽 공간)
      K.box(M.black, 0.86, 0.06, 0.56, -3.12, 0.03, -3.31);
      K.cyl(M.pot, 0.11, 0.085, 0.16, 10, -3.12, 2.09, -3.31);
      K.sph(M.leaf, 0.13, 8, 6, -3.12, 2.26, -3.31, 1, 0.9, 1);

      /* ---------- 뒤쪽 조리대 (하얀 주방 캐비닛 + 우드 상판) ---------- */
      K.box(M.cabinetWhite, 5.25, 0.86, 0.72, 0.075, 0.43, -3.22);
      K.box(M.black, 5.25, 0.09, 0.03, 0.075, 0.045, -2.855);
      K.box(M.woodTop, 5.33, 0.06, 0.78, 0.075, 0.89, -3.215);
      // 서랍 손잡이
      for (let i = 0; i < 5; i++) K.box(M.steel, 0.22, 0.03, 0.03, -2.3 + i * 1.06, 0.66, -2.855);

      /* ---------- v1.1.1: 하얀 타일 주방 벽(북·동·서) + 따뜻한 우드 홀 벽 + 경계 문턱 ---------- */
      const kd = DIVIDER_Z - b.z0, hd = z1 - DIVIDER_Z;
      K.box(M.whiteTile, w, H, 0.012, (b.x0 + b.x1) / 2, H / 2, b.z0 + 0.062);
      K.box(M.whiteTileSide, 0.012, H, kd, b.x0 + 0.062, H / 2, b.z0 + kd / 2);
      K.box(M.whiteTileSide, 0.012, H, kd, b.x1 - 0.062, H / 2, b.z0 + kd / 2);
      // 홀 쪽 벽: 따뜻한 우드 웨인스코팅 + 우드 캡
      K.box(M.woodWarm, 0.012, 0.92, hd, b.x0 + 0.062, 0.46, DIVIDER_Z + hd / 2);
      K.box(M.woodWarm, 0.012, 0.92, hd, b.x1 - 0.062, 0.46, DIVIDER_Z + hd / 2);
      K.box(M.woodDark, 0.02, 0.05, hd, b.x0 + 0.066, 0.945, DIVIDER_Z + hd / 2);
      K.box(M.woodDark, 0.02, 0.05, hd, b.x1 - 0.066, 0.945, DIVIDER_Z + hd / 2);
      // 홀-주방 경계 바닥 문턱 (우드)
      K.box(M.woodDark, w, 0.012, 0.09, (b.x0 + b.x1) / 2, 0.013, DIVIDER_Z);
      // 화구 슬래브
      const slabW = 0.86 + (nb - 1) * BURNER_GAP, slabCx = -2.32 + slabW / 2;
      K.box(M.steelDark, slabW, 0.035, 0.62, slabCx, 0.925, STOVE_Z);
      for (let i = 0; i < nb; i++) {
        const bx = BURNER_X[i];
        K.tor(M.black, 0.158, 0.014, bx, 0.952, STOVE_Z, Math.PI / 2, 0, 0);
        K.box(M.black, 0.34, 0.012, 0.022, bx, 0.95, STOVE_Z);
        K.box(M.black, 0.022, 0.012, 0.34, bx, 0.95, STOVE_Z);
        K.cyl(M.steel, 0.05, 0.06, 0.026, 12, bx, 0.955, STOVE_Z);
        K.cyl(M.steel, 0.032, 0.032, 0.045, 10, bx, 0.845, -2.845, Math.PI / 2);
      }
      // 후드
      const hoodW = 0.92 + (nb - 1) * BURNER_GAP, hoodCx = -1.75 + (nb - 1) * BURNER_GAP / 2;
      K.box(M.steel, hoodW, 0.36, 0.56, hoodCx, 2.16, -3.32);
      K.box(M.steelDark, hoodW * 0.6, 0.05, 0.58, hoodCx, 1.97, -3.31);
      K.box(M.steel, 0.4, 0.62, 0.32, hoodCx, 2.64, -3.4);

      /* ---------- 주방 소품 (벽 선반 위 주전자 · 그릇 · 병) ----------
         뒷 조리대에는 화구·개수대·도마·접시가 나란히 서므로 소품은 벽 선반으로 올렸다. */
      K.box(M.woodTop, 1.14, 0.028, 0.26, 1.24, 1.74, -3.46);
      K.box(M.woodDark, 0.04, 0.12, 0.04, 0.74, 1.68, -3.52);
      K.box(M.woodDark, 0.04, 0.12, 0.04, 1.74, 1.68, -3.52);
      // 주전자 (선반 위)
      K.sph(M.steel, 0.095, 12, 10, 0.94, 1.832, -3.46, 1, 0.82, 1);
      K.cyl(M.black, 0.028, 0.034, 0.03, 8, 0.94, 1.918, -3.46);
      K.box(M.steel, 0.1, 0.03, 0.035, 1.07, 1.822, -3.46, 0.25);
      K.tor(M.black, 0.07, 0.012, 0.94, 1.897, -3.46, 0, 0, 0);
      // 그릇 3개 포갠 것 + 병 (선반 위)
      for (let i = 0; i < 3; i++) K.cyl(M.white, 0.078, 0.06, 0.045, 14, 1.3, 1.784 + i * 0.035, -3.46);
      K.cyl(M.jarA, 0.05, 0.05, 0.15, 10, 1.5, 1.829, -3.46);
      K.cyl(M.jarB, 0.045, 0.045, 0.12, 10, 1.62, 1.814, -3.46);
      K.cyl(M.red, 0.04, 0.04, 0.16, 10, 1.72, 1.834, -3.46);
      // 개수대 옆 소품 (세제 · 수세미) — 테두리와 겹치지 않게 상판 위로
      K.cyl(M.jarB, 0.036, 0.04, 0.13, 10, SINK.x - 0.32, 0.985, -3.55);
      K.cyl(M.white, 0.018, 0.018, 0.05, 8, SINK.x - 0.32, 1.07, -3.55);
      K.box(M.flower, 0.2, 0.03, 0.1, SINK.x - 0.47, 0.935, SINK.z + 0.02, 0.12);
      // 천장 들보
      [0.1, 1.9, 3.7, 5.5, 7.3].forEach(function (bz) {
        if (bz > b.z0 + 0.6 && bz < z1 - 0.6) K.box(M.woodTop, w, 0.08, 0.1, (b.x0 + b.x1) / 2, 2.948, bz);
      });

      /* ---------- 도마 · 접시 매트 · 식재료 선반 (v1.1.1: 지파 제거) ---------- */
      K.box(M.woodTop, 0.64, 0.035, 0.44, BOARD.x, 0.9375, BOARD.z);          // 상판(0.92) 위에 딱: 0.920..0.955
      K.box(M.woodTop, 0.1, 0.03, 0.1, BOARD.x + 0.35, 0.9375, BOARD.z);
      // 접시는 이제 개수에 맞춰 동적으로 쌓는다(W.setPlateStack). 매트만 고정: 0.920..0.932
      K.box(M.woodDark, 0.3, 0.012, 0.3, PLATES.x, 0.926, PLATES.z);
      // 선반 — v1.1.1: 선반 널판 폭을 (1.0 - 옆판 두께*2 - 0.004) = 0.916 으로 줄여, 옆판·뒷판과 같은 평면에 겹치지 않게!
      const shX = 3.32, shZ = -3.38;
      const shInnerW = 1.0 - 0.04 * 2 - 0.004;
      K.box(M.wood, 0.04, 1.92, 0.44, shX - 0.5, 0.96, shZ);
      K.box(M.wood, 0.04, 1.92, 0.44, shX + 0.5, 0.96, shZ);
      K.box(M.cabinet, 1.0, 1.86, 0.03, shX, 0.93, shZ - 0.2);
      [0.14, 0.64, 1.12, 1.62, 1.88].forEach(function (yy) { K.box(M.woodTop, shInnerW, 0.04, 0.44, shX, yy, shZ); });
      // 선반 위 잡화
      K.box(M.crate, 0.3, 0.22, 0.3, shX - 0.25, 0.77, shZ);
      K.cyl(M.jarA, 0.06, 0.06, 0.2, 10, shX + 0.25, 0.76, shZ);
      K.cyl(M.jarB, 0.055, 0.055, 0.16, 10, shX + 0.08, 0.74, shZ + 0.05);
      K.box(M.jarA, 0.28, 0.2, 0.28, shX - 0.25, 1.26, shZ);
      K.cyl(M.red, 0.06, 0.06, 0.18, 10, shX + 0.3, 1.24, shZ);
      K.cyl(M.jarB, 0.07, 0.07, 0.24, 10, shX - 0.22, 1.76, shZ);
      K.box(M.flower2, 0.24, 0.16, 0.24, shX + 0.24, 1.72, shZ);

      /* ---------- v1.1.1: 홀·주방 분리 — 낮은 카운터 벽 + 가운데 넓은 통로 (1.9 m) ---------- */
      const dz = DIVIDER_Z;
      const xL0 = b.x0 + 0.04, xL1 = -GAP_HALF, xR0 = GAP_HALF, xR1 = b.x1 - 0.04;
      function dividerSeg(xa, xb) {
        const sw = xb - xa, sx = (xa + xb) / 2;
        K.box(M.cabinetWhite, sw, 0.87, 0.15, sx, 0.435, dz);                 // 속살 0 ~ 0.87
        K.box(M.whiteTileSide, sw, 0.87, 0.014, sx, 0.435, dz - 0.078);      // 주방 쪽 하얀 타일면 (카운터 너머 손님이 보임)
        K.box(M.woodWarm, sw, 0.87, 0.014, sx, 0.435, dz + 0.078);           // 홀 쪽 따뜻한 우드면
        for (let i = 0; i < Math.floor(sw / 0.62); i++) {                    // 홀 쪽 세로 우드 슬랫
          const px = xa + 0.31 + i * 0.62;
          if (px < xb - 0.2) K.box(M.slat, 0.075, 0.78, 0.022, px, 0.43, dz + 0.092);
        }
        K.box(M.woodTop, sw + 0.04, 0.08, 0.34, sx, 0.913, dz);              // 나무 카운터 상판: 윗면 y=0.953
      }
      dividerSeg(xL0, xL1); dividerSeg(xR0, xR1);
      // 통로 양쪽 끝 기둥 캡
      [xL1, xR0].forEach(function (gx) {
        K.box(M.woodDark, 0.07, 0.95, 0.34, gx, 0.475, dz);
        K.box(M.woodTop, 0.1, 0.05, 0.38, gx, 0.978, dz);
      });
      // 카운터·분리벽 위 펜던트 2개 (홀 쪽에서도 잘 보이게)
      [-2.4, 2.4].forEach(function (px, i) {
        const ppx = clamp(px, b.x0 + 0.9, b.x1 - 0.9);
        K.cyl(M.black, 0.008, 0.008, 0.72, 6, ppx, 2.64, dz);
        K.cyl(i ? M.shade2 : M.shade, 0.045, 0.18, 0.17, 16, ppx, 2.2, dz);
        K.sph(M.bulb, 0.05, 10, 8, ppx, 2.13, dz);
      });

      /* ---------- v1.1.1: 개수대 — 뒷 조리대 (화구와 도마 사이). 상판과 같은 평면을 없앤 분리 단차 ----------
         상판 윗면 y=0.92. 바닥 슬래브(0.923~0.943) · 금속 테두리(0.921~0.957) · 안쪽 어두운 림(0.9435~0.9515)이
         서로 다른 높이로 층을 이뤄 어떤 각도에서도 지파(줄무늬 반짝임)가 생기지 않는다. */
      K.box(M.steelDark, 0.64, 0.02, 0.44, SINK.x, 0.933, SINK.z);                  // 어두운 개수대 바닥(테두리 밑까지 연장)
      // 금속 바깥 테두리 4면 — 높이 0.036 (0.921 ~ 0.957)
      K.box(M.steel, 0.72, 0.036, 0.05, SINK.x, 0.939, SINK.z - 0.225);
      K.box(M.steel, 0.72, 0.036, 0.05, SINK.x, 0.939, SINK.z + 0.225);
      K.box(M.steel, 0.05, 0.036, 0.50, SINK.x - 0.325, 0.939, SINK.z);
      K.box(M.steel, 0.05, 0.036, 0.50, SINK.x + 0.325, 0.939, SINK.z);
      // 안쪽 어두운 림 4면 — 바닥보다 0.5mm 위(0.9435 ~ 0.9515), 테두리보다 낮음
      K.box(M.black, 0.58, 0.008, 0.026, SINK.x, 0.9475, SINK.z - 0.187);
      K.box(M.black, 0.58, 0.008, 0.026, SINK.x, 0.9475, SINK.z + 0.187);
      K.box(M.black, 0.026, 0.008, 0.40, SINK.x - 0.287, 0.9475, SINK.z);
      K.box(M.black, 0.026, 0.008, 0.40, SINK.x + 0.287, 0.9475, SINK.z);
      // 수도꼭지 — 개수대 뒤 상판에 세움
      K.cyl(M.steel, 0.022, 0.026, 0.28, 10, SINK.x, 1.06, SINK.z - 0.34);
      K.box(M.steel, 0.045, 0.045, 0.24, SINK.x, 1.19, SINK.z - 0.23);
      K.cyl(M.steel, 0.018, 0.018, 0.08, 8, SINK.x, 1.13, SINK.z - 0.12);

      /* ---------- v1.1.1: 3D 쓰레기통 · 대걸레 (주방 왼쪽 벽가, 뒷 조리대와 분리벽 사이) ---------- */
      const TRASH_P = { x: b.x0 + 0.26, z: -2.46 };
      const MOP_P = { x: b.x0 + 0.26, z: -1.30 };
      K.cyl(M.trashBody, 0.19, 0.155, 0.52, 16, TRASH_P.x, 0.26, TRASH_P.z);
      K.cyl(M.trashDark, 0.2, 0.2, 0.035, 16, TRASH_P.x, 0.51, TRASH_P.z);
      K.cyl(M.trashDark, 0.16, 0.155, 0.02, 16, TRASH_P.x, 0.022, TRASH_P.z);

      /* ---------- 벽시계 & 메뉴판 프레임 ---------- */
      K.cyl(M.white, 0.17, 0.17, 0.04, 20, 1.17, 2.38, -3.5, Math.PI / 2);
      K.tor(M.woodDark, 0.175, 0.022, 1.17, 2.38, -3.48, 0, 0, 0);
      K.box(M.black, 0.018, 0.12, 0.012, 1.17, 2.42, -3.47, 0);
      K.box(M.black, 0.09, 0.016, 0.012, 1.2, 2.38, -3.47, 0.3);
      K.box(M.frame, 1.44, 0.06, 0.06, 2.16, 2.78, -3.555);
      K.box(M.frame, 1.44, 0.06, 0.06, 2.16, 1.86, -3.555);
      K.box(M.frame, 0.06, 0.98, 0.06, 1.47, 2.32, -3.555);
      K.box(M.frame, 0.06, 0.98, 0.06, 2.85, 2.32, -3.555);

      /* ---------- v1.1.1: 남쪽 유리 전면 기둥 · 깨끗하게 다시 맞춘 문틀 ----------
         남쪽 벽 두께 0.18 (안쪽 면 z1 ~ 바깥 면 z1+0.18). 창틀·문설주·상인방·유리문이 모두 y 구간과 z 중심을 공유해
         서로 삐져나오거나 겹쳐 보이지 않는다. (안쪽 간판은 제거 — 간판은 바깥 정면에만) */
      const zW = z1 + 0.09;     // 남쪽 벽 중심
      const RAIL_B = 0.97;      // 아래 창틀: 0.94 ~ 1.00
      const RAIL_T = 2.21;      // 위 창틀:   2.18 ~ 2.24
      const jambW = 0.10;
      function mullions(xa, xb, n) {
        for (let i = 0; i <= n; i++) {
          const xx = xa + (xb - xa) * (i / n);
          K.box(M.woodDark, 0.07, 1.24, 0.13, xx, 1.59, zW);           // 0.97 ~ 2.21 세로 기둥
        }
        K.box(M.woodDark, xb - xa, 0.06, 0.16, (xa + xb) / 2, RAIL_B, zW);
        K.box(M.woodDark, xb - xa, 0.06, 0.16, (xa + xb) / 2, RAIL_T, zW);
      }
      const mLx = -DOOR_HALF - jambW / 2, mRx = DOOR_HALF + jambW / 2;
      const nL = Math.max(1, Math.round((mLx - (b.x0 + 0.1)) / 1.25));
      mullions(b.x0 + 0.1, mLx, nL);
      const nR = Math.max(1, Math.round(((b.x1 - 0.1) - mRx) / 1.25));
      mullions(mRx, b.x1 - 0.1, nR);
      // 문설주(좌우): x = ±(DOOR_HALF+0.05) 중심, y 0 ~ 2.18 — 위 창틀(2.18) 아래에 딱 맞춤
      K.box(M.woodDark, jambW, 2.18, 0.21, mLx, 1.09, zW);
      K.box(M.woodDark, jambW, 2.18, 0.21, mRx, 1.09, zW);
      // 상인방(헤더): 문설주 위 2.18 ~ 2.32, 좌우 문설주 바깥선까지 — 벽면보다 1.5cm 앞으로 나온 트림
      K.box(M.woodDark, 2 * DOOR_HALF + jambW * 2 + 0.02, 0.14, 0.24, 0, 2.25, zW + 0.005);
      // 낮은 문턱 — 밖으로 걸어 나갈 수 있게 걸림 없음
      K.box(M.woodTop, 2 * DOOR_HALF, 0.025, 0.14, 0, 0.0125, zW);
      // 문 안쪽 위에 브래킷으로 매단 작은 '딩동' 종 — 상인방 아래(2.18 미만)에 떠 있어 문틀을 뚫지 않는다
      K.box(M.steelDark, 0.028, 0.028, 0.12, 0, 2.155, zW - 0.125);
      K.box(M.woodDark, 0.012, 0.06, 0.012, 0, 2.10, zW - 0.175);
      K.cyl(M.jarA, 0.032, 0.055, 0.09, 12, 0, 2.03, zW - 0.175);
      // 창 안쪽 'OPEN' 명패 — 문가 기둥과 겹치지 않는 왼쪽 창 한가운데
      const openX = (b.x0 + 0.1) + (mLx - (b.x0 + 0.1)) * ((nL - 1.5) / nL);
      K.box(M.woodDark, 0.44, 0.17, 0.035, openX, 1.86, zW - 0.078);
      K.box(M.flower2, 0.32, 0.07, 0.012, openX, 1.86, zW - 0.10);
      // 바깥 벽등 2개 — 파사드 바깥면(z1+0.18) 밖에만 장착 (실내로 절대 새어 들어오지 않음)
      [-1.62, 1.62].forEach(function (sx) {
        K.box(M.steelDark, 0.12, 0.2, 0.05, sx, 2.42, z1 + 0.205);     // z 0.18 ~ 0.23
        K.sph(M.bulb, 0.062, 10, 8, sx, 2.42, z1 + 0.275);
      });
      // 바깥 간판 받침 브래킷 (간판은 아래 signOut 메시가 바깥면 z1+0.245 에 그린다)
      [-1.0, 1.0].forEach(function (sx) { K.box(M.woodDark, 0.12, 0.05, 0.06, sx, 2.82, z1 + 0.21); });

      /* ---------- 식당 가구 ---------- */
      const tableList = [];
      for (let t = 0; t < nt; t++) {
        const T = TABLES[t]; tableList.push(T);
        K.cyl(M.woodTop, 0.475, 0.475, 0.06, 24, T.x, 0.72, T.z);
        K.cyl(M.woodDark, 0.055, 0.055, 0.68, 10, T.x, 0.34, T.z);
        K.cyl(M.woodDark, 0.27, 0.29, 0.035, 16, T.x, 0.02, T.z);
        // 의자 (남쪽)
        const cxs = T.x, czs = T.z + 0.82;
        K.box(M.chairSeat, 0.44, 0.05, 0.44, cxs, 0.46, czs);
        K.box(M.chair, 0.44, 0.44, 0.05, cxs, 0.72, czs + 0.2);
        K.box(M.chair, 0.045, 0.45, 0.045, cxs - 0.18, 0.225, czs - 0.18);
        K.box(M.chair, 0.045, 0.45, 0.045, cxs + 0.18, 0.225, czs - 0.18);
        K.box(M.chair, 0.045, 0.45, 0.045, cxs - 0.18, 0.225, czs + 0.18);
        K.box(M.chair, 0.045, 0.45, 0.045, cxs + 0.18, 0.225, czs + 0.18);
        // 테이블 소품
        K.box(M.white, 0.1, 0.075, 0.06, T.x - 0.24, 0.79, T.z - 0.2);
        K.cyl(M.red, 0.024, 0.028, 0.11, 8, T.x + 0.26, 0.8, T.z - 0.2);
        K.cyl(M.white, 0.03, 0.03, 0.012, 8, T.x + 0.26, 0.86, T.z - 0.2);
        // 테이블 펜던트
        K.cyl(M.black, 0.008, 0.008, 0.62, 6, T.x, 2.69, T.z);
        K.cyl(t % 2 ? M.shade2 : M.shade, 0.045, 0.18, 0.17, 16, T.x, 2.3, T.z);
        K.sph(M.bulb, 0.05, 10, 8, T.x, 2.23, T.z);
      }

      /* ---------- 벽면 액자 (양쪽 벽) ---------- */
      const artMats = [M.flower2, M.shade3, M.flower, M.jarB, M.rug2];
      [[b.x1 - 0.045, 1, 2.15], [b.x1 - 0.045, 1, 3.45], [b.x0 + 0.045, 1, 2.15], [b.x0 + 0.045, 1, 3.45]].forEach(function (f, i) {
        if (f[2] > z1 - 0.9) return;
        K.box(M.frame, 0.05, 0.62, 0.82, f[0], 1.82, f[2]);
        K.box(artMats[i % artMats.length], 0.02, 0.48, 0.68, f[0] + (f[0] > 0 ? -0.032 : 0.032), 1.82, f[2]);
      });

      /* ---------- 인테리어 업그레이드 · 3단계 장식 ---------- */
      const plants = [];
      if (upg.interior >= 1) {
        // 입구 러그
        K.box(M.rug, 1.5, 0.012, Math.min(7, z1 - 1.9), 0, 0.012, (1.6 + z1 - 0.3) / 2);
        K.box(M.rug2, 1.2, 0.014, Math.min(7, z1 - 1.9) - 0.3, 0, 0.0125, (1.6 + z1 - 0.3) / 2);
        K.box(M.rug, 0.98, 0.016, Math.min(7, z1 - 1.9) - 0.56, 0, 0.013, (1.6 + z1 - 0.3) / 2);
        // 동남쪽 화분
        plants.push({ x: b.x1 - 0.5, z: z1 - 0.55 });
      }
      if (upg.interior >= 2) {
        tableList.forEach(function (T) {
          K.cyl(M.white, 0.035, 0.045, 0.1, 8, T.x + 0.05, 0.8, T.z + 0.2);
          K.sph(M.flower, 0.055, 8, 6, T.x + 0.05, 0.89, T.z + 0.2);
          K.sph(M.flower2, 0.04, 8, 6, T.x + 0.1, 0.86, T.z + 0.24);
        });
      }
      if (upg.interior >= 3) {
        plants.push({ x: b.x0 + 0.5, z: 0.1 + 0.6 });
        // 색색 전구 줄
        for (let i = 0; i < 9; i++) {
          const px = b.x0 + 0.6 + (b.x1 - b.x0 - 1.2) * (i / 8);
          const mm = [M.shade, M.flower2, M.shade3, M.bulb][i % 4];
          K.sph(mm, 0.055, 8, 6, px, 2.62 + Math.sin(i * 1.3) * 0.06, 1.55);
        }
      }
      if (stage >= 3) {
        // 벽등 2개 — 남쪽 문벽이 아니라 주방 동·서 벽(하얀 타일 위)에
        [b.x0 + 0.092, b.x1 - 0.092].forEach(function (lx) {
          const dir = lx < 0 ? 1 : -1;
          K.box(M.woodDark, 0.05, 0.12, 0.16, lx, 2.02, 0.0);
          K.sph(M.bulb, 0.07, 10, 8, lx + dir * 0.055, 2.02, 0.0);
        });
        plants.push({ x: b.x0 + 0.5, z: z1 - 0.55 });
        // 벽 장식 액자 (동쪽 벽 · 홀 구간)
        K.box(M.frame, 0.06, 0.62, 0.86, b.x1 - 0.04, 1.78, 2.35);
        K.box(M.flower2, 0.02, 0.5, 0.74, b.x1 - 0.075, 1.78, 2.35);
        K.box(M.frame, 0.06, 0.44, 0.6, b.x1 - 0.04, 1.7, 3.5);
        K.box(M.shade3, 0.02, 0.32, 0.48, b.x1 - 0.075, 1.7, 3.5);
      }
      plants.forEach(function (p) {
        K.cyl(M.pot, 0.19, 0.14, 0.34, 12, p.x, 0.17, p.z);
        K.cyl(M.soil, 0.175, 0.175, 0.03, 12, p.x, 0.34, p.z);
        K.cyl(M.woodDark, 0.03, 0.035, 0.45, 8, p.x, 0.56, p.z);
        K.sph(M.leaf, 0.27, 10, 8, p.x, 0.98, p.z, 1, 0.9, 1);
        K.sph(M.leaf2, 0.2, 10, 8, p.x + 0.14, 0.84, p.z + 0.06, 1, 0.9, 1);
        K.sph(M.leaf, 0.19, 10, 8, p.x - 0.13, 0.86, p.z - 0.07, 1, 0.9, 1);
      });

      K.build(stageGroup);

      /* ---------- 텍스처 메시: 메뉴판 · 간판 ---------- */
      W.menuTex = makeMenuTexture(stage);
      const menuMat = new THREE.MeshLambertMaterial({ map: W.menuTex }); menuMat.userData.own = true;
      menuBoard = new THREE.Mesh(new THREE.PlaneGeometry(1.32, 0.86), menuMat);
      menuBoard.position.set(2.16, 2.32, -3.53);
      stageGroup.add(menuBoard);

      // v1.1.1: 실내(문 위) 간판은 제거 — 문틀에 겹치고 검은 모서리가 보이던 원인. 간판은 바깥 정면에만!
      W.signTex = makeSignTexture(W.shopName);
      const signOutMat = new THREE.MeshLambertMaterial({ map: W.signTex, emissive: 0x555555, emissiveMap: W.signTex, transparent: true, alphaTest: 0.35 }); signOutMat.userData.own = true;
      signOutMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.62, 0.66), signOutMat);
      signOutMesh.position.set(0, 2.6, z1 + 0.245);
      signOutMesh.material.depthWrite = true;
      W.signMat = signOutMat;
      stageGroup.add(signOutMesh);

      /* ---------- 충돌체 ---------- */
      const col = [];
      col.push({ x0: -3.64, x1: 3.9, z0: -3.64, z1: -2.84 });       // 냉장고 + 조리대 + 선반
      col.push({ x0: xL0, x1: xL1, z0: dz - 0.17, z1: dz + 0.17 });    // v1.1.1: 왼쪽 낮은 카운터 벽
      col.push({ x0: xR0, x1: xR1, z0: dz - 0.17, z1: dz + 0.17 });    // 오른쪽 낮은 카운터 벽 (가운데 x -0.95~0.95 통로는 열려 있음)
      col.push({ x0: TRASH_P.x - 0.2, x1: TRASH_P.x + 0.2, z0: TRASH_P.z - 0.2, z1: TRASH_P.z + 0.2 }); // 3D 쓰레기통
      // 건물 앞벽(유리 전면 + 문틀) — 가운데 출입문(x -0.575 ~ 0.575)은 열려 있어 밖으로 걸어 나갈 수 있다
      col.push({ x0: -12, x1: -(DOOR_HALF - 0.045), z0: z1 - 0.1, z1: z1 + 0.1 });
      col.push({ x0: DOOR_HALF - 0.045, x1: 12, z0: z1 - 0.1, z1: z1 + 0.1 });
      // 실내 좌·우·뒤 벽 (밖 경계가 넓어졌으니 벽은 충돌체로 막는다)
      col.push({ x0: b.x0 - 0.3, x1: b.x0, z0: b.z0 - 0.3, z1: z1 });
      col.push({ x0: b.x1, x1: b.x1 + 0.3, z0: b.z0 - 0.3, z1: z1 });
      col.push({ x0: b.x0 - 0.3, x1: b.x1 + 0.3, z0: b.z0 - 0.3, z1: b.z0 });
      for (let t = 0; t < nt; t++) {
        const T = TABLES[t];
        col.push({ x0: T.x - 0.5, x1: T.x + 0.5, z0: T.z - 0.5, z1: T.z + 0.5 });
        col.push({ x0: T.x - 0.26, x1: T.x + 0.26, z0: T.z + 0.58, z1: T.z + 1.08 });
      }
      plants.forEach(function (p) { col.push({ x0: p.x - 0.24, x1: p.x + 0.24, z0: p.z - 0.24, z1: p.z + 0.24 }); });
      W.colliders = col;

      /* ---------- 스테이션 + 라벨 ---------- */
      const S = [];
      S.push({ id: 'fridge', kind: 'fridge', x: -3.12, y: 1.15, z: -2.92, range: 1.62, name: '냉장고', icon: '🧊' });
      makeLabelSprite('🧊 냉장고', -3.12, 2.3, -2.98, 1);
      S.push({ id: 'shelf', kind: 'shelf', x: 3.32, y: 1.2, z: -3.16, range: 1.62, name: '식재료 선반', icon: '🧺' });
      makeLabelSprite('🧺 식재료 선반', 3.32, 2.12, -3.22, 1.05);
      for (let i = 0; i < nb; i++) {
        S.push({ id: 'stove' + i, kind: 'stove', idx: i, x: BURNER_X[i], y: 0.95, z: STOVE_Z, range: 1.55, name: '화구 ' + (i + 1), icon: '🔥' });
        makeLabelSprite('🔥 화구 ' + (i + 1), BURNER_X[i], 1.82, -2.98, 0.9);
      }
      S.push({ id: 'board', kind: 'board', x: BOARD.x, y: 0.96, z: BOARD.z, range: 1.5, name: '도마', icon: '🔪' });
      makeLabelSprite('🔪 도마', BOARD.x - 0.14, 1.46, -3.1, 0.82);
      S.push({ id: 'plates', kind: 'plates', x: PLATES.x, y: 0.96, z: PLATES.z, range: 1.45, name: '접시', icon: '🍽️' });
      makeLabelSprite('🍽️ 접시', PLATES.x - 0.08, 1.36, -3.03, 0.76);
      S.push({ id: 'sink', kind: 'sink', x: SINK.x, y: 0.95, z: SINK.z, range: 1.6, name: '개수대', icon: '🚰' });
      makeLabelSprite('🚰 개수대', SINK.x, 1.56, -2.88, 0.82);
      // v1.1.1: 카운터 임시 자리 6곳 (이름표 없음 — 배식대 아님) · 3D 쓰레기통 · 대걸레
      for (let si = 0; si < 6; si++) {
        const segA = si < 3 ? xL0 : xR0, segB = si < 3 ? xL1 : xR1, k = (si % 3);
        const sxp = segA + (segB - segA) * ((k + 0.5) / 3);
        S.push({ id: 'slot' + si, kind: 'slot', idx: si, x: sxp, y: 0.953, z: dz, range: 1.2, name: '카운터', icon: '🍽️' });
      }
      S.push({ id: 'trash', kind: 'trash', x: TRASH_P.x, y: 0.52, z: TRASH_P.z, range: 1.3, name: '쓰레기통', icon: '🗑' });
      S.push({ id: 'mop', kind: 'mop', x: MOP_P.x, y: 0.6, z: MOP_P.z, range: 1.25, name: '대걸레', icon: '🧹' });
      for (let t = 0; t < nt; t++) {
        const T = TABLES[t];
        S.push({ id: 'table' + t, kind: 'table', idx: t, x: T.x, y: 0.8, z: T.z, range: 1.42, name: '테이블 ' + (t + 1), icon: '🪑' });
        makeTableCard(t + 1, T.x, T.z);
      }
      W.stations = S;
      W.stationsById = {};
      for (let i = 0; i < S.length; i++) W.stationsById[S[i].id] = S[i];
      W.tableCount = nt; W.burnerCount = nb;

      // 화구 동적 오브젝트 표시/숨김
      for (let i = 0; i < 3; i++) burnerObjs[i].group.visible = i < nb;
      // 테이블 접시 정리
      for (let t = 0; t < 6; t++) { if (tableDish[t]) { tableDish[t].parent && tableDish[t].parent.remove(tableDish[t]); tableDish[t] = null; } }

      /* =====================================================
         v1.1.1: 스테이지별 동적 오브젝트 (문 · 냉장고 문 · 접시 더미 · 쓰레기 뚜껑 · 대걸레 · 카운터 자리 · 개수대 더러운 접시 · 얼룩)
         모두 stageDyn 에 담아 buildStage 때 함께 정리된다.
         ===================================================== */
      clearGroup(staffGroup);
      staffObjs = { server: null, washer: null };
      stageDyn = new THREE.Group(); stageDyn.name = 'stageDyn'; stageGroup.add(stageDyn);
      W.zones = {
        dividerZ: dz, gapHalf: GAP_HALF, wall: z1,
        trash: { x: TRASH_P.x, z: TRASH_P.z }, mop: { x: MOP_P.x, z: MOP_P.z },
        slots: []
      };
      for (let si = 0; si < 6; si++) W.zones.slots.push(W.stationsById['slot' + si] ? { x: W.stationsById['slot' + si].x, z: dz } : null);

      // --- 여닫는 유리문 (경첩은 왼쪽 문설주 안쪽) ---
      doorPivot = new THREE.Group();
      doorPivot.position.set(-DOOR_HALF, 0, zW);
      const leafW = DOOR_HALF * 2 - 0.02, leafH = 2.14;
      (function buildDoorLeaf() {
        const fm = M.woodDark;
        const stile = new THREE.BoxGeometry(0.075, leafH, 0.045);
        const l1 = new THREE.Mesh(stile, fm); l1.position.set(0.0375, leafH / 2 + 0.02, 0); doorPivot.add(l1);
        const l2 = new THREE.Mesh(stile, fm); l2.position.set(leafW - 0.0375, leafH / 2 + 0.02, 0); doorPivot.add(l2);
        const railT = new THREE.Mesh(new THREE.BoxGeometry(leafW, 0.085, 0.045), fm); railT.position.set(leafW / 2, leafH + 0.02 - 0.0425, 0); doorPivot.add(railT);
        const railB = new THREE.Mesh(new THREE.BoxGeometry(leafW, 0.13, 0.045), fm); railB.position.set(leafW / 2, 0.02 + 0.065, 0); doorPivot.add(railB);
        const glass = new THREE.Mesh(new THREE.BoxGeometry(leafW - 0.15, leafH - 0.21, 0.012), M.doorGlass);
        glass.position.set(leafW / 2, 0.02 + 0.13 + (leafH - 0.21) / 2, 0); glass.renderOrder = 3; doorPivot.add(glass);
        // 양쪽 손잡이 (문 안·밖)
        [0.034, -0.034].forEach(function (hz) {
          const h = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.5, 0.028), M.steel); h.position.set(leafW - 0.095, 1.12, hz); doorPivot.add(h);
        });
      })();
      stageDyn.add(doorPivot);
      doorAngle = 0; doorOpenTarget = 0; doorChimeArmed = true; doorWasOpen = false;

      // --- 여닫는 냉장고 문 2짝 + 차가운 안쪽(빛·선반·식재료) ---
      fridgeGroup = new THREE.Group(); stageDyn.add(fridgeGroup);
      (function buildFridgeInside() {
        const glow = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 1.86), M.fridgeGlow); glow.position.set(-3.12, 1.05, -3.014); fridgeGroup.add(glow);
        for (let i = 0; i < 4; i++) {
          const sh = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.022, 0.07), M.fridgeShelf); sh.position.set(-3.12, 0.42 + i * 0.47, -2.985); fridgeGroup.add(sh);
        }
        // 식재료 소품 (차가운 안쪽)
        const milk = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.2, 0.05), M.white); milk.position.set(-3.36, 0.53, -2.98); fridgeGroup.add(milk);
        const carton = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.07, 0.08), M.flower2); carton.position.set(-3.0, 1.0, -2.98); fridgeGroup.add(carton);
        const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.14, 10), M.jarB); jar.position.set(-3.38, 1.48, -2.98); fridgeGroup.add(jar);
        const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.05, 0.08, 12), M.red); bowl.position.set(-2.98, 1.45, -2.98); fridgeGroup.add(bowl);
      })();
      function buildFridgeDoor(hx, side) {
        const g = new THREE.Group(); g.position.set(hx, 0, -2.92);
        const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.43, 1.92, 0.045), M.steel); leaf.position.set(side * 0.215, 1.02, 0); g.add(leaf);
        const inner = new THREE.Mesh(new THREE.BoxGeometry(0.36, 1.84, 0.008), M.fridgeInner); inner.position.set(side * 0.215, 1.02, -0.0265); g.add(inner);
        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.5, 0.05), M.steelDark); handle.position.set(side * 0.385, 1.22, 0.045); g.add(handle);
          const mag1 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.01), M.flower2); mag1.position.set(side * 0.28, 1.62, 0.026); g.add(mag1);
        const mag2 = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.1, 0.01), M.flower); mag2.position.set(side * 0.14, 1.48, 0.026); g.add(mag2);
        return g;
      }
      fridgeDoorL = buildFridgeDoor(-3.56, 1); stageDyn.add(fridgeDoorL);
      fridgeDoorR = buildFridgeDoor(-2.68, -1); stageDyn.add(fridgeDoorR);
      fridgeOpenK = 0; fridgeTarget = 0;

      // --- 3D 접시 더미 (개수만큼 실제로 쌓임) ---
      plateStackGroup = new THREE.Group(); stageDyn.add(plateStackGroup);
      for (let i = 0; i < 10; i++) {
        const pg = new THREE.Group();
        const pl = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.1, 0.014, 20), M.white); pg.add(pl);
        const rm = new THREE.Mesh(new THREE.TorusGeometry(0.108, 0.007, 5, 22), M.steel); rm.rotation.x = Math.PI / 2; rm.position.y = 0.006; pg.add(rm);
        pg.position.set(PLATES.x, 0.939 + i * 0.0165, PLATES.z);
        pg.visible = false; plateStackGroup.add(pg);
      }
      plateStackShown = -1;

      // --- 쓰레기통 뚜껑 (열썸 열림 애니메이션) ---
      trashLid = new THREE.Group(); trashLid.position.set(TRASH_P.x, 0.53, TRASH_P.z); stageDyn.add(trashLid);
      (function () {
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.035, 18), M.trashDark); cap.position.y = 0.01; trashLid.add(cap);
        const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.05, 10), M.steel); knob.position.y = 0.05; trashLid.add(knob);
      })();
      trashLidT = 0;

      // --- 대걸레 (바닥에 기대 둔 모습 · 들면 숨김) ---
      mopFloor = new THREE.Group(); mopFloor.position.set(MOP_P.x, 0, MOP_P.z); stageDyn.add(mopFloor);
      (function () {
        const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.15, 8), M.mopStick); stick.position.set(0.05, 0.63, 0.03); stick.rotation.z = -0.16; mopFloor.add(stick);
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.09, 0.14), M.mopHead); head.position.set(0.16, 0.075, 0.05); mopFloor.add(head);
        const neck = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.07, 0.07), M.mopStick); neck.position.set(0.14, 0.14, 0.05); mopFloor.add(neck);
      })();
      mopFloor.visible = true;

      // --- 카운터 임시 자리 · 개수대 더러운 접시 더미 · 얼룩 그룹 ---
      slotGroup = new THREE.Group(); stageDyn.add(slotGroup); slotMeshes = [null, null, null, null, null, null];
      sinkDirtyGroup = new THREE.Group(); stageDyn.add(sinkDirtyGroup); sinkDirtyShown = -1;
      messGroup = new THREE.Group(); stageDyn.add(messGroup); messObjs = {}; messSeq = 0;
    }

    /* =====================================================
       음식 · 아이템 메시
       ===================================================== */
    const FOOD_COLORS = {
      fried_egg: { main: [0xf2ecdd, 0xffffff, 0x5b3b22], yolk: [0xf0d276, 0xf7b500, 0x3f2a18] },
      fried_rice: { main: [0xd8c39d, 0xb46f33, 0x4a2f1a], accent: [0xf2d27a, 0xf6c23e, 0x4a2f1a], veg: [0x7db35c, 0x4f9a3a, 0x3a2a16] },
      ramen: { main: [0xecd9a8, 0xe4883a, 0x5c3a1e], noodle: [0xf3dd9a, 0xf6d17a, 0x4a3218], veg: [0x7db35c, 0x4f9a3a, 0x3a2a16], accent: [0xf2d27a, 0xf6c23e, 0x4a2f1a] }
    };
    function buildFood(recipeId, cooker) {
      const g = new THREE.Group();
      const col = FOOD_COLORS[recipeId] || FOOD_COLORS.fried_egg;
      function mkMat(part) {
        const m = new THREE.MeshLambertMaterial({ color: col[part] ? col[part][1] : 0xffffff });
        m.userData.part = part; m.userData.own = true;
        return m;
      }
      if (recipeId === 'fried_egg') {
        const base = new THREE.Mesh(new THREE.SphereGeometry(0.105, 14, 10), mkMat('main'));
        base.scale.set(1, 0.2, 1); base.position.y = 0.018; g.add(base);
        const yolk = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 8), mkMat('yolk'));
        yolk.scale.set(1, 0.55, 1); yolk.position.set(0.012, 0.036, -0.01); g.add(yolk);
      } else if (recipeId === 'fried_rice') {
        const mound = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), mkMat('main'));
        mound.scale.set(1, 0.42, 1); mound.position.y = 0.028; g.add(mound);
        const pA = [[0.04, 0.055, 0.03], [-0.05, 0.05, 0.02], [0.0, 0.06, -0.05], [-0.03, 0.05, 0.06]];
        pA.forEach(function (p) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), mkMat('accent')); m.position.set(p[0], p[1], p[2]); g.add(m); });
        const pV = [[0.06, 0.05, -0.02], [-0.06, 0.048, -0.03], [0.01, 0.056, 0.05], [-0.02, 0.06, -0.06]];
        pV.forEach(function (p) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.014, 0.028), mkMat('veg')); m.position.set(p[0], p[1], p[2]); g.add(m); });
      } else {
        // ramen
        const broth = new THREE.Mesh(new THREE.CylinderGeometry(0.132, 0.132, 0.024, 18), mkMat('main'));
        broth.position.y = 0.036; g.add(broth);
        [0.075, 0.05].forEach(function (r, i) {
          const n = new THREE.Mesh(new THREE.TorusGeometry(r, 0.017, 6, 16), mkMat('noodle'));
          n.rotation.x = Math.PI / 2; n.position.y = 0.05 + i * 0.006; g.add(n);
        });
        const pV = [[0.05, 0.055, 0.04], [-0.06, 0.055, 0.02], [0.0, 0.058, -0.07], [-0.04, 0.054, -0.04], [0.07, 0.054, -0.03]];
        pV.forEach(function (p) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.014, 0.03), mkMat('veg')); m.position.set(p[0], p[1], p[2]); g.add(m); });
        const egg = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.02, 12), mkMat('accent'));
        egg.position.set(-0.055, 0.058, 0.055); g.add(egg);
      }
      if (!cooker) {
        // 품질별 색 고정
        g.traverse(function (o) { if (o.isMesh) o.material.color.setHex(col[o.material.userData.part][1]); });
      }
      return g;
    }

    const IM = {
      egg: lam(0xfff0d2), eggShadow: lam(0xe6cfa6),
      onionW: lam(0xf6f3e3), onionG: lam(0x63b04c), onionG2: lam(0x3f8f36),
      plate: lam(0xffffff), plateRim: lam(0xe9e6dc), plateDirty: lam(0xe6d8bf), smudge: lam(0xb98c5a),
      bowl: lam(0xf6f1e4), bowlBand: lam(0xd9483b), bowlDirty: lam(0xd9c9ac),
      rice: lam(0xfffaf0), noodleBlock: lam(0xf3d879),
      pack: lam(0xd9483b), packLabel: lam(0xfff3d6), packYellow: lam(0xf2c14e),
      dirt: lam(0x8f6a43)
    };
    let ramenTex = null;
    function ramenPackMat() {
      if (!ramenTex) {
        ramenTex = canvasTex(128, 128, function (ctx, w, h) {
          ctx.fillStyle = '#d9483b'; ctx.fillRect(0, 0, w, h);
          ctx.fillStyle = '#f2c14e'; rr(ctx, 10, 10, w - 20, h - 20, 14); ctx.fill();
          ctx.fillStyle = '#fff8e8'; rr(ctx, 16, 44, w - 32, 44, 10); ctx.fill();
          ctx.fillStyle = '#c93b2f'; ctx.font = '900 34px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText('라면', w / 2, 67);
          ctx.strokeStyle = '#c93b2f'; ctx.lineWidth = 5;
          ctx.beginPath(); ctx.arc(w / 2, 28, 10, 0, Math.PI); ctx.stroke();
        });
      }
      const m = new THREE.MeshLambertMaterial({ map: ramenTex });
      return m;
    }

    /* 완성 접시/그릇 (음식 포함) */
    function buildDishMesh(recipeId, quality) {
      const g = new THREE.Group();
      const isRamen = recipeId === 'ramen';
      const burnt = quality === 'burnt';
      const raw = quality === 'raw';
      if (isRamen) {
        const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.075, 0.075, 20, 1, true), M.steelPot);
        bowl.material = IM.bowl; bowl.position.y = 0.04;
        // 열린 그릇 → 안쪽이 보이도록 DoubleSide 재질 사용
        bowl.material = bowlMat(); g.add(bowl);
        const bottom = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.07, 0.012, 18), IM.bowl); bottom.position.y = 0.008; g.add(bottom);
        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.111, 0.105, 0.018, 20, 1, true), bowlBandMat()); band.position.y = 0.062; g.add(band);
        const food = buildFood('ramen', true); food.position.y = 0.02; g.add(food);
        tintFood(food, 'ramen', quality === 'perfect' ? 0.62 : quality === 'good' ? 0.98 : quality === 'raw' ? 0.24 : 1.3);
      } else {
        const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.09, 0.016, 22), IM.plate); plate.position.y = 0.008; g.add(plate);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.108, 0.009, 6, 24), IM.plateRim);
        rim.rotation.x = Math.PI / 2; rim.position.y = 0.016; g.add(rim);
        const food = buildFood(recipeId, true); food.position.y = 0.012; g.add(food);
        tintFood(food, recipeId, quality === 'perfect' ? 0.62 : quality === 'good' ? 0.98 : quality === 'raw' ? 0.24 : 1.3);
      }
      return g;
    }
    let _bowlMat = null, _bowlBandMat = null;
    function bowlMat() { if (!_bowlMat) { _bowlMat = new THREE.MeshLambertMaterial({ color: 0xf6f1e4, side: THREE.DoubleSide }); } return _bowlMat; }
    function bowlBandMat() { if (!_bowlBandMat) { _bowlBandMat = new THREE.MeshLambertMaterial({ color: 0xd9483b, side: THREE.DoubleSide }); } return _bowlBandMat; }

    function tintFood(foodGroup, recipeId, p) {
      const col = FOOD_COLORS[recipeId];
      foodGroup.traverse(function (o) {
        if (o.isMesh && o.material.userData && o.material.userData.part) {
          const part = o.material.userData.part;
          const c = col[part]; if (!c) return;
          const v = lerp3(c[0], c[1], c[2], p, D.THRESH.RAW_END, D.THRESH.PERFECT_END);
          o.material.color.setRGB(v.r / 255, v.g / 255, v.b / 255);
        }
      });
    }

    /* 손에 들거나 접시·테이블에 놓는 아이템 메시 */
    function buildItemMesh(item) {
      const g = new THREE.Group();
      if (!item) return g;
      const id = item.id;
      if (id === 'egg') {
        const e = new THREE.Mesh(new THREE.SphereGeometry(0.042, 14, 10), IM.egg);
        e.scale.set(0.82, 1.12, 0.82); e.position.y = 0.05; g.add(e);
        const e2 = new THREE.Mesh(new THREE.SphereGeometry(0.034, 12, 8), IM.egg);
        e2.scale.set(0.82, 1.12, 0.82); e2.position.set(0.06, 0.04, 0.02); g.add(e2);
      } else if (id === 'ramen') {
        const mat = ramenPackMat();
        const mats = [IM.pack, IM.pack, IM.packYellow, IM.pack, mat, mat];
        const b = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.19, 0.045), mats);
        b.position.y = 0.095; g.add(b);
      } else if (id === 'green_onion') {
        const w = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.024, 0.18, 8), IM.onionW); w.rotation.z = Math.PI / 2; w.position.set(-0.06, 0.03, 0); g.add(w);
        const gr = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.02, 0.2, 8), IM.onionG); gr.rotation.z = Math.PI / 2; gr.position.set(0.13, 0.03, 0); g.add(gr);
        const gr2 = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.16, 8), IM.onionG2); gr2.rotation.z = Math.PI / 2; gr2.position.set(0.11, 0.04, 0.035); gr2.rotation.y = 0.2; g.add(gr2);
      } else if (id === 'chopped_onion') {
        // 작은 더미 (병합 없이 소수만)
        const cols = [IM.onionG, IM.onionW, IM.onionG2];
        const geo = new THREE.CylinderGeometry(0.014, 0.014, 0.012, 7);
        for (let i = 0; i < 12; i++) {
          const m = new THREE.Mesh(geo, cols[i % 3]);
          const a = i * 2.4, r = 0.018 + (i % 4) * 0.017;
          m.position.set(Math.cos(a) * r, 0.012 + (i % 3) * 0.008, Math.sin(a) * r);
          m.rotation.set((i % 5) * 0.3, i * 1.1, (i % 3) * 0.3);
          g.add(m);
        }
      } else if (id === 'rice') {
        const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.052, 0.06, 16, 1, true), bowlMat()); bowl.position.y = 0.03; g.add(bowl);
        const dome = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), IM.rice); dome.scale.y = 0.55; dome.position.y = 0.06; g.add(dome);
      } else if (id === 'plate') {
        const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.09, 0.016, 22), IM.plate); plate.position.y = 0.012; g.add(plate);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.108, 0.009, 6, 24), IM.plateRim); rim.rotation.x = Math.PI / 2; rim.position.y = 0.02; g.add(rim);
      } else if (id === 'dirty_plate') {
        const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.09, 0.016, 22), IM.plateDirty); plate.position.y = 0.012; g.add(plate);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.108, 0.009, 6, 24), IM.smudge); rim.rotation.x = Math.PI / 2; rim.position.y = 0.02; g.add(rim);
        for (let i = 0; i < 4; i++) {
          const s = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 6), IM.smudge);
          s.scale.y = 0.2; s.position.set(Math.cos(i * 1.7) * 0.05, 0.024, Math.sin(i * 1.7) * 0.05); g.add(s);
        }
        const fork = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.008, 0.17), IM.plateRim); fork.position.set(0.11, 0.022, 0); fork.rotation.y = 0.5; g.add(fork);
      } else if (id === 'mop') {
        const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.95, 8), M.mopStick); stick.position.set(0, 0.16, 0); stick.rotation.z = 0.28; g.add(stick);
        const neck = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.06), M.mopStick); neck.position.set(0.13, -0.24, 0); g.add(neck);
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.08, 0.12), M.mopHead); head.position.set(0.16, -0.3, 0); g.add(head);
      } else if (id.indexOf('dish_') === 0) {
        const rid = item.recipe || id.slice(5);
        const d = buildDishMesh(rid, item.quality || 'perfect');
        g.add(d);
      }
      return g;
    }

    /* =====================================================
       동적 오브젝트: 화구 3개
       ===================================================== */
    const burnerObjs = [];
    for (let i = 0; i < 3; i++) {
      const g = new THREE.Group();
      g.position.set(BURNER_X[i], 0.955, STOVE_Z);
      g.visible = false;
      dyn.add(g);
      // 프라이팬
      const pan = new THREE.Group();
      const panBody = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.15, 0.04, 22), M.black); panBody.position.y = 0.03; pan.add(panBody);
      const panInner = new THREE.Mesh(new THREE.CircleGeometry(0.165, 22), lam(0x3a3d42)); panInner.rotation.x = -Math.PI / 2; panInner.position.y = 0.052; pan.add(panInner);
      const panRim = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.012, 6, 26), M.black); panRim.rotation.x = Math.PI / 2; panRim.position.y = 0.052; pan.add(panRim);
      const panHandle = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.026, 0.04), M.woodDark); panHandle.position.set(0.3, 0.055, 0); pan.add(panHandle);
      g.add(pan);
      // 냄비
      const pot = new THREE.Group();
      const potBody = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.15, 0.17, 20, 1, true), M.steelPot); potBody.position.y = 0.085; pot.add(potBody);
      const potBottom = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.014, 20), M.steel); potBottom.position.y = 0.01; pot.add(potBottom);
      const potRim = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.011, 6, 24), M.steel); potRim.rotation.x = Math.PI / 2; potRim.position.y = 0.17; pot.add(potRim);
      [-1, 1].forEach(function (s) { const h = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.022, 0.035), M.steel); h.position.set(s * 0.2, 0.13, 0); pot.add(h); });
      g.add(pot); pot.visible = false;
      // 불꽃 링
      const flame = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.02, 6, 20), M.flame);
      flame.rotation.x = Math.PI / 2; flame.position.y = 0.006; flame.visible = false; g.add(flame);
      // 음식
      const foods = {};
      D.RECIPES.forEach(function (r) {
        const f = buildFood(r.id, true); f.visible = false; f.position.y = 0.04; g.add(f); foods[r.id] = f;
      });
      // 진행 링 스프라이트
      const rc = document.createElement('canvas'); rc.width = 200; rc.height = 200;
      const rtex = new THREE.CanvasTexture(rc); rtex.colorSpace = THREE.SRGBColorSpace;
      const rmat = new THREE.SpriteMaterial({ map: rtex, transparent: true, depthWrite: false }); rmat.userData.own = true;
      const ring = new THREE.Sprite(rmat); ring.scale.set(0.52, 0.52, 1);
      ring.position.set(BURNER_X[i], 1.42, STOVE_Z + 0.06); ring.renderOrder = 9; ring.visible = false;
      fxGroup.add(ring);
      burnerObjs.push({ i: i, group: g, pan: pan, pot: pot, flame: flame, foods: foods, ring: ring, rc: rc, rctx: rc.getContext('2d'), rtex: rtex, lastKey: '', smokeT: 0 });
    }

    function drawRing(b, info) {
      const ctx = b.rctx, w = 200, h = 200;
      ctx.clearRect(0, 0, w, h);
      if (info.phase === 'prep') {
        const lines = String(info.missing || '').split(' / ').slice(0, 2);
        const boxH = lines.length > 1 ? 100 : 84;
        const boxY = 100 - boxH / 2;
        ctx.fillStyle = 'rgba(58,38,24,0.88)'; rr(ctx, 8, boxY, 184, boxH, 20); ctx.fill();
        ctx.strokeStyle = 'rgba(255,220,160,0.8)'; ctx.lineWidth = 3; rr(ctx, 8, boxY, 184, boxH, 20); ctx.stroke();
        ctx.fillStyle = '#ffe9c4'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = '800 22px ' + FONT; ctx.fillText('재료가 더 필요해요', w / 2, boxY + 24);
        ctx.fillStyle = '#ffd27a';
        lines.forEach(function (ln, li) {
          let fs = 25;
          ctx.font = '800 ' + fs + 'px ' + FONT;
          while (ctx.measureText(ln).width > 166 && fs > 15) { fs -= 1; ctx.font = '800 ' + fs + 'px ' + FONT; }
          ctx.fillText(ln, w / 2, boxY + (lines.length > 1 ? 52 + li * 26 : 60));
        });
        b.rtex.needsUpdate = true;
        return;
      }
      const cx = 100, cy = 86, R = 62;
      const p = info.progress;
      const maxP = (D.THRESH.MAX_PROGRESS || 1.6) + 0.02;
      // v1.1.1: 타기 직전(경고 구간)이면 게이지 전체가 붉게 맥동한다
      const warning = (p >= D.THRESH.WARN_AT && p < D.THRESH.RISKY_END);
      if (warning) {
        const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.02);
        const glow = ctx.createRadialGradient(cx, cy, 20, cx, cy, 98);
        glow.addColorStop(0, 'rgba(255,120,60,' + (0.14 + pulse * 0.26).toFixed(3) + ')');
        glow.addColorStop(0.72, 'rgba(217,72,59,' + (0.1 + pulse * 0.24).toFixed(3) + ')');
        glow.addColorStop(1, 'rgba(217,72,59,0)');
        ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(cx, cy, 98, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(255,' + Math.round(96 + pulse * 120) + ',62,' + (0.55 + pulse * 0.45).toFixed(2) + ')';
        ctx.lineWidth = 7 + pulse * 6; ctx.beginPath(); ctx.arc(cx, cy, 88, 0, Math.PI * 2); ctx.stroke();
      }
      // 구역 밴드
      const zones = [[0, D.THRESH.RAW_END, '#e8b04a'], [D.THRESH.RAW_END, D.THRESH.PERFECT_END, '#4fc27f'], [D.THRESH.PERFECT_END, D.THRESH.RISKY_END, warning ? '#d9483b' : '#f08a4a'], [D.THRESH.RISKY_END, maxP, '#8e241c']];
      ctx.lineWidth = 10; ctx.lineCap = 'butt';
      zones.forEach(function (z) {
        ctx.strokeStyle = z[2]; ctx.beginPath();
        ctx.arc(cx, cy, R, -Math.PI / 2 + (z[0] / maxP) * Math.PI * 2, -Math.PI / 2 + (Math.min(z[1], maxP) / maxP) * Math.PI * 2);
        ctx.stroke();
      });
      // 바늘
      const a = -Math.PI / 2 + (Math.min(p, maxP) / maxP) * Math.PI * 2;
      ctx.strokeStyle = '#3a2618'; ctx.lineWidth = 6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * (R - 4), cy + Math.sin(a) * (R - 4)); ctx.stroke();
      ctx.fillStyle = '#3a2618'; ctx.beginPath(); ctx.arc(cx, cy, 7, 0, Math.PI * 2); ctx.fill();
      // 상태 텍스트
      const st = D.cookStatus(p);
      ctx.fillStyle = warning ? 'rgba(150,32,22,0.94)' : 'rgba(58,38,24,0.86)'; rr(ctx, 20, 156, 160, 36, 16); ctx.fill();
      ctx.fillStyle = st.color === '#e8b04a' ? '#ffd27a' : (st.color === '#3fa66a' ? '#7cf0a8' : (st.color === '#e2674a' ? '#ffb08c' : '#ff8f80'));
      ctx.font = '900 24px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(st.text, w / 2, 175);
      b.rtex.needsUpdate = true;
    }

    /* =====================================================
       도마 · 테이블 접시 · 손에 든 아이템
       ===================================================== */
    const boardGroup = new THREE.Group();
    boardGroup.position.set(BOARD.x, 0.9625, BOARD.z); // 도마 윗면과 정확히 같은 높이
    dyn.add(boardGroup);
    const boardRaw = buildItemMesh({ id: 'green_onion' }); boardRaw.position.set(-0.04, 0.0, 0.04); boardRaw.rotation.y = 0.35; boardRaw.visible = false; boardGroup.add(boardRaw);
    const boardChop = buildItemMesh({ id: 'chopped_onion' }); boardChop.position.set(0, 0.005, 0); boardChop.scale.set(1.5, 1.4, 1.5); boardChop.visible = false; boardGroup.add(boardChop);
    /* 도마 칼 — 칼날 평면이 세로(XY)이고 날(아래 모서리)이 도마 쪽을 향한다.
       낮은 자세: 칼날 밑동이 도마 윗면에 닿아 있고, 썰 때는 위로 들었다가 내려찍는다. */
    const KNIFE_REST_Y = 0.0; // 칼날 아래 모서리가 도마 윗면에 딱 닿는 높이
    const knife = new THREE.Group();
    (function buildKnife() {
      const shp = new THREE.Shape();
      shp.moveTo(0.07, 0);        // 손잡이 쪽 날 밑동
      shp.lineTo(-0.07, 0);       // 날 (도마에 닿는 아랫면)
      shp.lineTo(-0.108, 0.028);  // 뾰족한 칼끝
      shp.lineTo(-0.075, 0.048);
      shp.lineTo(0.07, 0.075);    // 등날
      shp.closePath();
      const bladeGeo = new THREE.ExtrudeGeometry(shp, { depth: 0.006, bevelEnabled: false });
      bladeGeo.translate(0, 0, -0.003);
      const blade = new THREE.Mesh(bladeGeo, M.steel);
      knife.add(blade);
      // 칼날 밑동(날)을 강조하는 얇은 선
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.008, 0.009), lam(0xdfe6ea));
      edge.position.set(-0.005, 0.004, 0); knife.add(edge);
      // 손잡이 — 등날 쪽에 나란히, 세로로 선 칼날과 같은 평면
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.032, 0.024), M.woodDark);
      handle.position.set(0.118, 0.036, 0); knife.add(handle);
      const bolster = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.05, 0.02), M.steelDark);
      bolster.position.set(0.066, 0.03, 0); knife.add(bolster);
    })();
    knife.position.set(0.03, KNIFE_REST_Y, -0.02);
    boardGroup.add(knife);
    let chopAnim = 0;

    const tableDish = [null, null, null, null, null, null];

    // 손에 든 아이템 리그 (카메라에 부착)
    const heldRoot = new THREE.Group();
    heldRoot.position.set(0.27, -0.235, -0.5);
    heldRoot.rotation.set(-0.22, -0.34, 0.04);
    const heldPivot = new THREE.Group(); heldRoot.add(heldPivot);
    const heldCache = {};
    let heldKey = '';

    /* =====================================================
       손님
       ===================================================== */
    const PAL = {
      shirt: [0xe2674a, 0x3f9d8c, 0xf0b64c, 0x5b8fd6, 0x9a6fc0, 0x6aa06a, 0xe58a3a, 0x38496b, 0xd96a8a, 0x4f7f9e],
      inner: [0xfff3dc, 0xf7e3c4, 0xe8f1f5, 0xfbe0d2, 0xe9f6e6],
      hair: [0x2b2320, 0x4a3423, 0x1c1a18, 0x6b4a2c, 0x8c8c8c, 0x3a2b22, 0x5a3a28],
      skin: [0xf6d3b3, 0xf0c39d, 0xe8b48a, 0xfadfc4, 0xd9a878],
      pants: [0x3f4a5a, 0x5a4636, 0x2f3a33, 0x4a3f52, 0x2f4460],
      hat: [0x394a6b, 0x8a3f3a, 0x3f6b52, 0xb3703a, 0x555b6e, 0x6d4b8a]
    };
    const colMatCache = {};
    function colMat(c) {
      if (!colMatCache[c]) colMatCache[c] = new THREE.MeshLambertMaterial({ color: c });
      return colMatCache[c];
    }
    function hexMul(hex, f) {
      const r = Math.round(((hex >> 16) & 255) * f), g = Math.round(((hex >> 8) & 255) * f), b = Math.round((hex & 255) * f);
      return (r << 16) | (g << 8) | b;
    }
    function hexCss(hex) { return '#' + ('000000' + hex.toString(16)).slice(-6); }
    const cGeo = {
      body: new THREE.CapsuleGeometry(0.185, 0.34, 4, 10),
      chest: new THREE.BoxGeometry(0.115, 0.2, 0.03),
      collar: new THREE.TorusGeometry(0.085, 0.022, 6, 14),
      neck: new THREE.CylinderGeometry(0.05, 0.058, 0.09, 10),
      head: new THREE.SphereGeometry(0.165, 14, 10),
      hair: new THREE.SphereGeometry(0.176, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.56),
      bob: new THREE.SphereGeometry(0.172, 12, 8),
      quiff: new THREE.SphereGeometry(0.07, 10, 8),
      beanie: new THREE.SphereGeometry(0.18, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.42),
      brim: new THREE.BoxGeometry(0.27, 0.035, 0.11),
      arm: new THREE.CapsuleGeometry(0.048, 0.2, 3, 8),
      hand: new THREE.SphereGeometry(0.045, 10, 8),
      leg: new THREE.CylinderGeometry(0.06, 0.052, 0.32, 8),
      shoe: new THREE.BoxGeometry(0.11, 0.07, 0.19)
    };

    function drawBubble(cust, o) {
      const ctx = cust.bctx, w = 256, h = 148;
      ctx.clearRect(0, 0, w, h);
      if (!o) { cust.btex.needsUpdate = true; return; }
      const tone = o.tone || 'coral';
      const tones = { coral: ['#e2674a', '#fffaf0'], teal: ['#3f9d8c', '#f4fffb'], gold: ['#e0a12e', '#fffaf0'], gray: ['#8a8a8a', '#f6f6f6'] };
      const tn = tones[tone] || tones.coral;
      if (o.mode === 'reaction') {
        ctx.fillStyle = 'rgba(255,250,240,0.96)'; rr(ctx, 8, 4, w - 16, h - 12, 30); ctx.fill();
        ctx.strokeStyle = tn[0]; ctx.lineWidth = 6; rr(ctx, 8, 4, w - 16, h - 12, 30); ctx.stroke();
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = '56px ' + FONT; ctx.fillText(o.icon || '😊', w / 2, 52);
        ctx.fillStyle = '#5a3a22'; ctx.font = '900 28px ' + FONT; ctx.fillText(o.text || '', w / 2, 112, w - 34);
      } else {
        ctx.fillStyle = 'rgba(255,250,240,0.96)'; rr(ctx, 8, 4, w - 16, h - 12, 28); ctx.fill();
        ctx.strokeStyle = tn[0]; ctx.lineWidth = 6; rr(ctx, 8, 4, w - 16, h - 12, 28); ctx.stroke();
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = '46px ' + FONT; ctx.fillText(o.icon || '🍳', 52, 58);
        ctx.fillStyle = '#4a2e1a'; ctx.font = '900 29px ' + FONT; ctx.textAlign = 'left';
        ctx.fillText(o.text || '', 92, 48, w - 108);
        ctx.font = '700 19px ' + FONT;
        ctx.fillStyle = tone === 'coral' ? '#c9583c' : (tone === 'teal' ? '#2f8575' : '#8a6a2c');
        ctx.fillText(o.sub || '', 92, 78, w - 108);
        // 인내심 바
        const bw = w - 48, bx = 24, by = 104, bh = 14;
        ctx.fillStyle = '#eadfcd'; rr(ctx, bx, by, bw, bh, 7); ctx.fill();
        const p = clamp(o.patience == null ? 1 : o.patience, 0, 1);
        ctx.fillStyle = p > 0.5 ? '#4fc27f' : (p > 0.25 ? '#f0a83c' : '#e2533f');
        rr(ctx, bx, by, Math.max(10, bw * p), bh, 7); ctx.fill();
      }
      cust.btex.needsUpdate = true;
    }

    /* 얼굴 그리기 — 머리 구체 UV(u=0.25 정면)에 맞춰 캔버스에 직접 코드로 표정을 그린다.
       mood: normal | happy | impatient, blinking: 눈감김 */
    function drawFaceHead(c, mood, blinking) {
      const ctx = c.fctx, w = 256, h = 128, cx = 64;
      ctx.fillStyle = c.skinCss; ctx.fillRect(0, 0, w, h);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      // 볼터치
      ctx.fillStyle = 'rgba(238,118,104,0.30)';
      ctx.beginPath(); ctx.ellipse(cx - 24, 86, 9, 5.5, 0, 0, 6.283); ctx.fill();
      ctx.beginPath(); ctx.ellipse(cx + 24, 86, 9, 5.5, 0, 0, 6.283); ctx.fill();
      // 눈썹
      ctx.strokeStyle = '#4a3426'; ctx.lineWidth = 4.2;
      if (mood === 'impatient') {
        ctx.beginPath(); ctx.moveTo(cx - 21, 53); ctx.lineTo(cx - 7, 59); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx + 21, 53); ctx.lineTo(cx + 7, 59); ctx.stroke();
      } else if (mood === 'happy') {
        ctx.beginPath(); ctx.moveTo(cx - 20, 57); ctx.quadraticCurveTo(cx - 14, 51, cx - 7, 55); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx + 20, 57); ctx.quadraticCurveTo(cx + 14, 51, cx + 7, 55); ctx.stroke();
      } else {
        ctx.beginPath(); ctx.moveTo(cx - 20, 57); ctx.quadraticCurveTo(cx - 14, 54, cx - 7, 57); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx + 20, 57); ctx.quadraticCurveTo(cx + 14, 54, cx + 7, 57); ctx.stroke();
      }
      // 눈
      if (mood === 'happy') {
        ctx.strokeStyle = '#3a2a22'; ctx.lineWidth = 4.6;
        ctx.beginPath(); ctx.arc(cx - 13, 71, 7, Math.PI * 1.12, Math.PI * 1.88); ctx.stroke();
        ctx.beginPath(); ctx.arc(cx + 13, 71, 7, Math.PI * 1.12, Math.PI * 1.88); ctx.stroke();
      } else if (blinking) {
        ctx.strokeStyle = '#3a2a22'; ctx.lineWidth = 4.2;
        ctx.beginPath(); ctx.moveTo(cx - 20, 71); ctx.lineTo(cx - 6, 71); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx + 6, 71); ctx.lineTo(cx + 20, 71); ctx.stroke();
      } else {
        const er = mood === 'impatient' ? 6 : 7.4;
        ctx.fillStyle = '#3a2a22';
        ctx.beginPath(); ctx.ellipse(cx - 13, 71, er, er * 1.12, 0, 0, 6.283); ctx.fill();
        ctx.beginPath(); ctx.ellipse(cx + 13, 71, er, er * 1.12, 0, 0, 6.283); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(cx - 10.8, 68, 2.5, 0, 6.283); ctx.fill();
        ctx.beginPath(); ctx.arc(cx + 15.2, 68, 2.5, 0, 6.283); ctx.fill();
      }
      // 코
      ctx.strokeStyle = 'rgba(120,70,50,0.5)'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(cx, 74); ctx.quadraticCurveTo(cx + 2.6, 81, cx - 1.6, 82); ctx.stroke();
      // 입
      if (mood === 'happy') {
        ctx.fillStyle = '#8c3a2e';
        ctx.beginPath(); ctx.moveTo(cx - 12, 93); ctx.quadraticCurveTo(cx, 99, cx + 12, 93); ctx.quadraticCurveTo(cx, 113, cx - 12, 93); ctx.fill();
        ctx.fillStyle = '#e8735f';
        ctx.beginPath(); ctx.ellipse(cx, 102, 6.5, 3.6, 0, 0, 6.283); ctx.fill();
      } else if (mood === 'impatient') {
        ctx.strokeStyle = '#7a3b2c'; ctx.lineWidth = 3.8;
        ctx.beginPath(); ctx.moveTo(cx - 11, 99); ctx.quadraticCurveTo(cx - 4, 93, cx, 97); ctx.quadraticCurveTo(cx + 4, 101, cx + 11, 95); ctx.stroke();
      } else {
        ctx.strokeStyle = '#7a3b2c'; ctx.lineWidth = 3.8;
        ctx.beginPath(); ctx.moveTo(cx - 10, 95); ctx.quadraticCurveTo(cx, 104, cx + 10, 95); ctx.stroke();
      }
      c.ftex.needsUpdate = true;
    }
    function approachVal(cur, target, k) { return cur + (target - cur) * Math.min(1, k); }

    let custSeq = 0;
    function createCustomer() {
      const seed = (++custSeq) * 7919 + 13;
      const rnd = mulberry(seed);
      function pick(a) { return a[Math.floor(rnd() * a.length)]; }
      const shirtHex = pick(PAL.shirt), hairHex = pick(PAL.hair), skinHex = pick(PAL.skin), pantsHex = pick(PAL.pants), innerHex = pick(PAL.inner), hatHex = pick(PAL.hat);
      const shirtM = colMat(shirtHex), collarM = colMat(hexMul(shirtHex, 0.68)), innerM = colMat(innerHex);
      const pantsM = colMat(pantsHex), shoeM = colMat(hexMul(pantsHex, 0.5));
      const skinM = colMat(skinHex), hairM = colMat(hairHex), hatM = colMat(hatHex);
      const g = new THREE.Group();
      // 몸통(둥근 어깨 자켓/셔츠) · 안쪽 셔츠 · 깃 · 목
      const body = new THREE.Mesh(cGeo.body, shirtM); body.position.y = 0.67; g.add(body);
      const chest = new THREE.Mesh(cGeo.chest, innerM); chest.position.set(0, 0.8, 0.162); g.add(chest);
      const collar = new THREE.Mesh(cGeo.collar, collarM); collar.rotation.x = Math.PI / 2; collar.position.y = 1.02; g.add(collar);
      const neck = new THREE.Mesh(cGeo.neck, skinM); neck.position.y = 1.065; g.add(neck);
      // 머리 (캔버스 얼굴 텍스처)
      const fc = document.createElement('canvas'); fc.width = 256; fc.height = 128;
      const fctx = fc.getContext('2d');
      const ftex = new THREE.CanvasTexture(fc); ftex.colorSpace = THREE.SRGBColorSpace;
      const headMat = new THREE.MeshLambertMaterial({ map: ftex });
      const head = new THREE.Mesh(cGeo.head, headMat); head.position.y = 1.22; g.add(head);
      // 헤어스타일 4종: 짧은 머리 · 뱅헤어(보브) · 옆가르마 · 모자(비니/캡)
      const style = Math.floor(rnd() * 4);
      const hm = new THREE.Mesh(cGeo.hair, hairM); hm.position.y = 1.235; hm.rotation.x = -0.5; g.add(hm);
      if (style === 1) {
        const bob = new THREE.Mesh(cGeo.bob, hairM); bob.scale.set(1.06, 0.98, 0.92); bob.position.set(0, 1.205, -0.045); g.add(bob);
      } else if (style === 2) {
        hm.rotation.z = 0.14;
        const qf = new THREE.Mesh(cGeo.quiff, hairM); qf.scale.set(1.35, 0.72, 1.0); qf.position.set(0.055, 1.36, 0.07); g.add(qf);
      } else if (style === 3) {
        hm.visible = false;
        const bn = new THREE.Mesh(cGeo.beanie, hatM); bn.position.y = 1.245; bn.rotation.x = -0.14; g.add(bn);
        const br = new THREE.Mesh(cGeo.brim, hatM); br.position.set(0, 1.275, 0.14); br.rotation.x = -0.12; g.add(br);
      }
      // 팔(어깨 피벗) + 손
      const arms = [];
      [-1, 1].forEach(function (s) {
        const pivot = new THREE.Group(); pivot.position.set(s * 0.212, 0.935, 0);
        const arm = new THREE.Mesh(cGeo.arm, shirtM); arm.position.y = -0.155; pivot.add(arm);
        const hand = new THREE.Mesh(cGeo.hand, skinM); hand.position.y = -0.322; pivot.add(hand);
        pivot.rotation.z = s * 0.14;
        g.add(pivot); arms.push(pivot);
      });
      // 다리(엉덩이 피벗) + 신발
      const legs = [];
      [-1, 1].forEach(function (s) {
        const pivot = new THREE.Group(); pivot.position.set(s * 0.088, 0.4, 0);
        const leg = new THREE.Mesh(cGeo.leg, pantsM); leg.position.y = -0.17; pivot.add(leg);
        const shoe = new THREE.Mesh(cGeo.shoe, shoeM); shoe.position.set(0, -0.36, 0.035); pivot.add(shoe);
        g.add(pivot); legs.push(pivot);
      });
      // 말풍선
      const bc = document.createElement('canvas'); bc.width = 256; bc.height = 148;
      const btex = new THREE.CanvasTexture(bc); btex.colorSpace = THREE.SRGBColorSpace;
      const bmat = new THREE.SpriteMaterial({ map: btex, transparent: true, depthWrite: false }); bmat.userData.own = true;
      const bubble = new THREE.Sprite(bmat); bubble.scale.set(0.58, 0.335, 1); bubble.position.y = 1.66; bubble.visible = false; bubble.renderOrder = 10;
      g.add(bubble);
      custGroup.add(g);
      const c = {
        g: g, group: g, bubble: bubble, bctx: bc.getContext('2d'), btex: btex, style: style, legs: legs,
        armL: arms[0], armR: arms[1], legL: legs[0], legR: legs[1], head: head,
        fctx: fctx, ftex: ftex, skinCss: hexCss(skinHex), mood: 'normal', blinking: false, blinkNext: 1.2 + rnd() * 2.5, blinkUntil: 0,
        h: 0.55 + rnd() * 0.12, t: rnd() * 6, seed: seed, hp: 1
      };
      c.drawFace = function () { drawFaceHead(c, c.mood || 'normal', !!c.blinking); };
      c.drawFace();
      c.setMood = function (m) { if (c.mood === m) return; c.mood = m; c.drawFace(); };
      c.animate = function (dt, walking) {
        if (c.t > c.blinkNext) { c.blinkNext = c.t + 2.2 + (c.seed % 7) * 0.31 + Math.random() * 1.5; c.blinkUntil = c.t + 0.13; }
        const bl = c.t < c.blinkUntil;
        if (bl !== c.blinking) { c.blinking = bl; c.drawFace(); }
        if (c.phase === 'seated') {
          // 앉으면 다리 숨기고 팔을 테이블 쪽으로 자연스럽게
          c.armL.rotation.x = approachVal(c.armL.rotation.x, -1.0, dt * 8);
          c.armR.rotation.x = approachVal(c.armR.rotation.x, -1.0, dt * 8);
          c.armL.rotation.z = approachVal(c.armL.rotation.z, 0.2, dt * 8);
          c.armR.rotation.z = approachVal(c.armR.rotation.z, -0.2, dt * 8);
          c.head.rotation.x = c.mood === 'happy' ? Math.sin(c.t * 7) * 0.055 : approachVal(c.head.rotation.x, 0, dt * 6);
        } else if (walking) {
          const sw = Math.sin(c.t * 9.5);
          c.legL.rotation.x = sw * 0.55; c.legR.rotation.x = -sw * 0.55;
          c.armL.rotation.x = -sw * 0.5; c.armR.rotation.x = sw * 0.5;
          c.armL.rotation.z = approachVal(c.armL.rotation.z, 0.14, dt * 8);
          c.armR.rotation.z = approachVal(c.armR.rotation.z, -0.14, dt * 8);
        } else {
          c.legL.rotation.x = approachVal(c.legL.rotation.x, 0, dt * 10);
          c.legR.rotation.x = approachVal(c.legR.rotation.x, 0, dt * 10);
          c.armL.rotation.x = approachVal(c.armL.rotation.x, 0, dt * 6);
          c.armR.rotation.x = approachVal(c.armR.rotation.x, 0, dt * 6);
        }
      };
      c.setBubble = function (o) { c.bub = o || null; if (!o) { bubble.visible = false; return; } bubble.visible = true; drawBubble(c, o); };
      c.dispose = function () { custGroup.remove(g); bmat.dispose(); btex.dispose(); ftex.dispose(); headMat.dispose(); };
      return c;
    }

    /* =====================================================
       👥 멀티플레이 셰프 아바타 (요리사 모자 · 앞치마 · 색깔 옷 · @아이디 태그 · 손에 든 3D 아이템)
       ===================================================== */
    const CHEF_COLORS = [0xe2674a, 0x3f9d8c, 0x4a7fb5, 0x8a63c7, 0xd98f38, 0x4f9a57, 0xc0577a, 0x3a8f9c];
    const chefGeo = {
      apron: new THREE.BoxGeometry(0.27, 0.34, 0.03),
      apronTop: new THREE.BoxGeometry(0.17, 0.14, 0.028),
      waist: new THREE.TorusGeometry(0.19, 0.027, 6, 16),
      scarf: new THREE.TorusGeometry(0.085, 0.026, 6, 14),
      hatBand: new THREE.CylinderGeometry(0.128, 0.138, 0.13, 16),
      hatPuff: new THREE.SphereGeometry(0.165, 14, 10),
      hatTop: new THREE.SphereGeometry(0.09, 10, 8)
    };
    const whiteMat = new THREE.MeshLambertMaterial({ color: 0xfffaf0 });
    const whiteShadeMat = new THREE.MeshLambertMaterial({ color: 0xf0e6d2 });
    let chefSeq = 0;
    function hashCodeStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

    function createChef(info) {
      info = info || {};
      const uid = String(info.uid || ('c' + (++chefSeq)));
      const seed = hashCodeStr(uid) + 17;
      const rnd = mulberry(seed);
      function pick(a) { return a[Math.floor(rnd() * a.length)]; }
      const outfitHex = (info.color != null) ? (info.color | 0) : CHEF_COLORS[seed % CHEF_COLORS.length];
      const shirtM = colMat(outfitHex), sleeveM = colMat(hexMul(outfitHex, 0.8));
      const skinHex = pick(PAL.skin), hairHex = pick(PAL.hair), pantsHex = pick(PAL.pants);
      const skinM = colMat(skinHex), hairM = colMat(hairHex), pantsM = colMat(pantsHex), shoeM = colMat(hexMul(pantsHex, 0.5));

      const g = new THREE.Group();
      // 몸통 · 앞치마 · 스카프 · 목
      const body = new THREE.Mesh(cGeo.body, shirtM); body.position.y = 0.67; g.add(body);
      const apron = new THREE.Mesh(chefGeo.apron, whiteMat); apron.position.set(0, 0.63, 0.166); g.add(apron);
      const apronTop = new THREE.Mesh(chefGeo.apronTop, whiteShadeMat); apronTop.position.set(0, 0.845, 0.158); g.add(apronTop);
      const waist = new THREE.Mesh(chefGeo.waist, whiteShadeMat); waist.rotation.x = Math.PI / 2; waist.position.y = 0.81; g.add(waist);
      const scarf = new THREE.Mesh(chefGeo.scarf, colMat(0xe2674a)); scarf.rotation.x = Math.PI / 2; scarf.position.y = 1.03; g.add(scarf);
      const neck = new THREE.Mesh(cGeo.neck, skinM); neck.position.y = 1.065; g.add(neck);
      // 머리(웃는 얼굴)
      const fc = document.createElement('canvas'); fc.width = 256; fc.height = 128;
      const fctx = fc.getContext('2d');
      const ftex = new THREE.CanvasTexture(fc); ftex.colorSpace = THREE.SRGBColorSpace;
      const headMat = new THREE.MeshLambertMaterial({ map: ftex });
      const head = new THREE.Mesh(cGeo.head, headMat); head.position.y = 1.22; g.add(head);
      const faceOwner = { fctx: fctx, ftex: ftex, skinCss: hexCss(skinHex), mood: 'happy', blinking: false };
      drawFaceHead(faceOwner, 'happy', false);
      // 머리카락(모자 아래)
      const hm = new THREE.Mesh(cGeo.hair, hairM); hm.position.y = 1.225; hm.rotation.x = -0.32; g.add(hm);
      // 요리사 모자 (흰 토크)
      const hatBand = new THREE.Mesh(chefGeo.hatBand, whiteMat); hatBand.position.y = 1.405; g.add(hatBand);
      const hatPuff = new THREE.Mesh(chefGeo.hatPuff, whiteMat); hatPuff.scale.set(1.12, 0.72, 1.12); hatPuff.position.y = 1.52; g.add(hatPuff);
      const hatPuff2 = new THREE.Mesh(chefGeo.hatTop, whiteMat); hatPuff2.position.set(0.075, 1.565, 0.03); g.add(hatPuff2);
      // 팔(어깨 피벗) + 손
      const arms = [];
      [-1, 1].forEach(function (s) {
        const pivot = new THREE.Group(); pivot.position.set(s * 0.212, 0.935, 0);
        const arm = new THREE.Mesh(cGeo.arm, sleeveM); arm.position.y = -0.155; pivot.add(arm);
        const hand = new THREE.Mesh(cGeo.hand, skinM); hand.position.y = -0.322; pivot.add(hand);
        pivot.rotation.z = s * 0.14;
        g.add(pivot); arms.push(pivot);
      });
      // 다리(엉덩이 피벗) + 신발
      const legs = [];
      [-1, 1].forEach(function (s) {
        const pivot = new THREE.Group(); pivot.position.set(s * 0.088, 0.4, 0);
        const leg = new THREE.Mesh(cGeo.leg, pantsM); leg.position.y = -0.17; pivot.add(leg);
        const shoe = new THREE.Mesh(cGeo.shoe, shoeM); shoe.position.set(0, -0.36, 0.035); pivot.add(shoe);
        g.add(pivot); legs.push(pivot);
      });
      // 손에 든 3D 아이템 (앞쪽으로 들고 있음)
      const handHeld = new THREE.Group(); handHeld.position.set(0.02, 0.78, 0.28); g.add(handHeld);
      let heldKey = '';
      const heldCacheLocal = {};
      // 이름표 스프라이트 (@아이디)
      const tc = document.createElement('canvas'); tc.width = 320; tc.height = 88;
      const tagTex = new THREE.CanvasTexture(tc); tagTex.colorSpace = THREE.SRGBColorSpace;
      const tagMat = new THREE.SpriteMaterial({ map: tagTex, transparent: true, depthWrite: false }); tagMat.userData.own = true;
      const tag = new THREE.Sprite(tagMat); tag.scale.set(0.98, 0.27, 1); tag.position.y = 2.06; tag.renderOrder = 10; g.add(tag);
      const outfitCss = hexCss(outfitHex);
      function drawTag(name) {
        const ctx = tc.getContext('2d');
        ctx.clearRect(0, 0, 320, 88);
        ctx.fillStyle = 'rgba(44,28,16,0.88)'; rr(ctx, 6, 8, 308, 72, 26); ctx.fill();
        ctx.strokeStyle = outfitCss; ctx.lineWidth = 5; rr(ctx, 6, 8, 308, 72, 26); ctx.stroke();
        ctx.fillStyle = '#fff6e4'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        let fs = 38;
        ctx.font = '900 ' + fs + 'px ' + FONT;
        while (ctx.measureText(name).width > 280 && fs > 16) { fs -= 2; ctx.font = '900 ' + fs + 'px ' + FONT; }
        ctx.fillText(name, 160, 45, 292);
        tagTex.needsUpdate = true;
      }
      drawTag(info.name || '@셰프');

      chefGroup.add(g);
      const c = {
        uid: uid, g: g, name: info.name || '@셰프', color: outfitHex,
        tx: info.x == null ? 0 : info.x, tz: info.z == null ? 3 : info.z, tyaw: info.yaw || 0,
        hasTarget: false, moving: false, walk: rnd() * 6, held: null, arms: arms, legs: legs
      };
      c.setTarget = function (x, z, yaw, moving, held) {
        if (c.tx !== x || c.tz !== z) { c.tx = x; c.tz = z; }
        if (yaw != null) c.tyaw = yaw;
        c.moving = !!moving;
        const hk = held ? (held.id + '|' + (held.quality || '') + '|' + (held.recipe || '')) : '';
        if (hk !== heldKey) {
          heldKey = hk;
          while (handHeld.children.length) handHeld.remove(handHeld.children[0]);
          c.held = held || null;
          if (held) {
            const item = { id: held.id, quality: held.quality, recipe: held.recipe };
            if (!heldCacheLocal[hk]) heldCacheLocal[hk] = buildItemMesh(item);
            const m = heldCacheLocal[hk];
            m.position.set(0, 0, 0);
            handHeld.add(m);
          }
        }
      };
      c.setName = function (name) { if (name && name !== c.name) { c.name = name; drawTag(name); } };
      c.update = function (dt) {
        const dx = c.tx - g.position.x, dz = c.tz - g.position.z;
        const d = Math.hypot(dx, dz);
        if (c.hasTarget) {
          const k = Math.min(1, dt * 12);
          g.position.x += dx * k; g.position.z += dz * k;
          g.rotation.y = lerpAngleLocal(g.rotation.y, c.tyaw, Math.min(1, dt * 11));
        } else {
          g.position.x = c.tx; g.position.z = c.tz; g.rotation.y = c.tyaw; c.hasTarget = true;
        }
        const walk = c.moving || d > 0.08;
        if (walk) {
          c.walk += dt * 10.5;
          const sw = Math.sin(c.walk);
          c.legs[0].rotation.x = sw * 0.55; c.legs[1].rotation.x = -sw * 0.55;
          c.arms[0].rotation.x = -sw * 0.42; c.arms[1].rotation.x = sw * 0.42;
          g.position.y = Math.abs(Math.sin(c.walk)) * 0.03;
        } else {
          const kk = Math.min(1, dt * 9);
          c.legs[0].rotation.x += (0 - c.legs[0].rotation.x) * kk; c.legs[1].rotation.x += (0 - c.legs[1].rotation.x) * kk;
          c.arms[0].rotation.x += (-0.32 - c.arms[0].rotation.x) * kk; c.arms[1].rotation.x += (-0.32 - c.arms[1].rotation.x) * kk;
          g.position.y += (0 - g.position.y) * kk;
        }
        // 들고 있는 아이템 살짝 흔들기
        if (handHeld.children.length) handHeld.rotation.z = Math.sin(c.walk * 0.5) * 0.04;
      };
      c.dispose = function () { chefGroup.remove(g); tagMat.dispose(); tagTex.dispose(); ftex.dispose(); headMat.dispose(); };
      c.setTarget(c.tx, c.tz, c.tyaw, false, info.held || null);
      g.position.set(c.tx, 0, c.tz); g.rotation.y = c.tyaw; c.hasTarget = true;
      return c;
    }
    function lerpAngleLocal(a, b, t) {
      let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
      return a + d * t;
    }
    W.createChef = createChef;
    W.chefCount = function () { return chefGroup.children.length; };

    /* =====================================================
       v1.1.1: 🧑‍🍳 아르바이트 직원 3D 캐릭터 (앞치마 · 이름표 · 걷기 애니메이션 · 손에 든 아이템)
       ===================================================== */
    function createStaff(role) {
      const isW = role === 'washer';
      const def = (D.STAFF && D.STAFF[role]) || { name: isW ? '설거지 알바' : '서빙 알바' };
      const shirtHex = isW ? 0x4a90b8 : 0xe2674a;
      const apronHex = isW ? 0x2f6f8c : 0xfffaf0;
      const shirtM = colMat(shirtHex), sleeveM = colMat(hexMul(shirtHex, 0.82));
      const apronM = colMat(apronHex);
      const skinHex = isW ? PAL.skin[1] : PAL.skin[3], hairHex = isW ? PAL.hair[3] : PAL.hair[0], pantsHex = isW ? PAL.pants[0] : PAL.pants[1];
      const skinM = colMat(skinHex), hairM = colMat(hairHex), pantsM = colMat(pantsHex), shoeM = colMat(hexMul(pantsHex, 0.5));
      const g = new THREE.Group();
      const body = new THREE.Mesh(cGeo.body, shirtM); body.position.y = 0.67; g.add(body);
      const apron = new THREE.Mesh(chefGeo.apron, apronM); apron.position.set(0, 0.63, 0.166); g.add(apron);
      const apronTop = new THREE.Mesh(chefGeo.apronTop, apronM); apronTop.position.set(0, 0.845, 0.158); g.add(apronTop);
      const waist = new THREE.Mesh(chefGeo.waist, colMat(hexMul(apronHex, 0.86))); waist.rotation.x = Math.PI / 2; waist.position.y = 0.81; g.add(waist);
      const neck = new THREE.Mesh(cGeo.neck, skinM); neck.position.y = 1.065; g.add(neck);
      const fc = document.createElement('canvas'); fc.width = 256; fc.height = 128;
      const fctx = fc.getContext('2d');
      const ftex = new THREE.CanvasTexture(fc); ftex.colorSpace = THREE.SRGBColorSpace;
      const headMat = new THREE.MeshLambertMaterial({ map: ftex });
      const head = new THREE.Mesh(cGeo.head, headMat); head.position.y = 1.22; g.add(head);
      drawFaceHead({ fctx: fctx, ftex: ftex, skinCss: hexCss(skinHex) }, 'happy', false);
      const hm = new THREE.Mesh(cGeo.hair, hairM); hm.position.y = 1.225; hm.rotation.x = -0.32; g.add(hm);
      if (isW) {
        const band = new THREE.Mesh(cGeo.beanie, colMat(0x2f6f8c)); band.scale.set(1.0, 0.42, 1.0); band.position.y = 1.30; band.rotation.x = -0.1; g.add(band);
      } else {
        const cap = new THREE.Mesh(cGeo.beanie, colMat(0xe2674a)); cap.scale.set(1.04, 0.62, 1.04); cap.position.y = 1.30; cap.rotation.x = -0.12; g.add(cap);
        const brim = new THREE.Mesh(cGeo.brim, colMat(0xc65338)); brim.position.set(0, 1.30, 0.15); brim.rotation.x = -0.1; g.add(brim);
      }
      const arms = [];
      [-1, 1].forEach(function (s) {
        const pivot = new THREE.Group(); pivot.position.set(s * 0.212, 0.935, 0);
        const arm = new THREE.Mesh(cGeo.arm, sleeveM); arm.position.y = -0.155; pivot.add(arm);
        const hand = new THREE.Mesh(cGeo.hand, skinM); hand.position.y = -0.322; pivot.add(hand);
        pivot.rotation.z = s * 0.14;
        g.add(pivot); arms.push(pivot);
      });
      const legs = [];
      [-1, 1].forEach(function (s) {
        const pivot = new THREE.Group(); pivot.position.set(s * 0.088, 0.4, 0);
        const leg = new THREE.Mesh(cGeo.leg, pantsM); leg.position.y = -0.17; pivot.add(leg);
        const shoe = new THREE.Mesh(cGeo.shoe, shoeM); shoe.position.set(0, -0.36, 0.035); pivot.add(shoe);
        g.add(pivot); legs.push(pivot);
      });
      const handHeld = new THREE.Group(); handHeld.position.set(0.02, 0.78, 0.28); g.add(handHeld);
      let hKey = '';
      const hCache = {};
      const tc = document.createElement('canvas'); tc.width = 320; tc.height = 88;
      const tagTex = new THREE.CanvasTexture(tc); tagTex.colorSpace = THREE.SRGBColorSpace;
      const tagMat = new THREE.SpriteMaterial({ map: tagTex, transparent: true, depthWrite: false }); tagMat.userData.own = true;
      const tag = new THREE.Sprite(tagMat); tag.scale.set(0.96, 0.264, 1); tag.position.y = 1.94; tag.renderOrder = 10; g.add(tag);
      (function drawTag() {
        const ctx = tc.getContext('2d');
        ctx.clearRect(0, 0, 320, 88);
        ctx.fillStyle = 'rgba(44,28,16,0.9)'; rr(ctx, 6, 8, 308, 72, 26); ctx.fill();
        ctx.strokeStyle = isW ? '#5bb3d6' : '#ffb04a'; ctx.lineWidth = 5; rr(ctx, 6, 8, 308, 72, 26); ctx.stroke();
        ctx.fillStyle = '#fff6e4'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = '900 38px ' + FONT; ctx.fillText(def.name, 160, 45, 292);
        tagTex.needsUpdate = true;
      })();
      staffGroup.add(g);
      const st = { role: role, g: g, name: def.name, arms: arms, legs: legs, walk: Math.random() * 6, moving: false, tx: 0, tz: 0, tyaw: 0, hasTarget: false };
      st.setPose = function (x, z, yaw, moving, held) {
        st.tx = x; st.tz = z; st.moving = !!moving;
        if (yaw != null) st.tyaw = yaw;
        const hk = held ? (held.id + '|' + (held.quality || '') + '|' + (held.recipe || '')) : '';
        if (hk !== hKey) {
          hKey = hk;
          while (handHeld.children.length) handHeld.remove(handHeld.children[0]);
          if (held) { if (!hCache[hk]) hCache[hk] = buildItemMesh({ id: held.id, quality: held.quality, recipe: held.recipe }); const m = hCache[hk]; m.position.set(0, 0, 0); handHeld.add(m); }
        }
      };
      st.update = function (dt) {
        const dx = st.tx - g.position.x, dz = st.tz - g.position.z;
        const d = Math.hypot(dx, dz);
        if (st.hasTarget) { const k = Math.min(1, dt * 10); g.position.x += dx * k; g.position.z += dz * k; g.rotation.y = lerpAngleLocal(g.rotation.y, st.tyaw, Math.min(1, dt * 10)); }
        else { g.position.x = st.tx; g.position.z = st.tz; g.rotation.y = st.tyaw; st.hasTarget = true; }
        const walking = st.moving || d > 0.06;
        if (walking) {
          st.walk += dt * 10.5; const sw = Math.sin(st.walk);
          legs[0].rotation.x = sw * 0.55; legs[1].rotation.x = -sw * 0.55;
          arms[0].rotation.x = -sw * 0.42; arms[1].rotation.x = sw * 0.42;
          g.position.y = Math.abs(Math.sin(st.walk)) * 0.03;
        } else {
          const kk = Math.min(1, dt * 9);
          legs[0].rotation.x += (0 - legs[0].rotation.x) * kk; legs[1].rotation.x += (0 - legs[1].rotation.x) * kk;
          arms[0].rotation.x += (-0.28 - arms[0].rotation.x) * kk; arms[1].rotation.x += (-0.28 - arms[1].rotation.x) * kk;
          g.position.y += (0 - g.position.y) * kk;
        }
      };
      st.dispose = function () { staffGroup.remove(g); tagMat.dispose(); tagTex.dispose(); ftex.dispose(); headMat.dispose(); };
      st.setPose(st.tx, st.tz, st.tyaw, false, null);
      return st;
    }
    W.createStaff = createStaff;
    W.staffCount = function () { return staffGroup.children.length; };

    /* =====================================================
       증기 · 연기 파티클 풀 & 떠오르는 글자
       ===================================================== */
    const puffTex = (function () {
      const c = document.createElement('canvas'); c.width = 64; c.height = 64;
      const ctx = c.getContext('2d');
      const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
      g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.55, 'rgba(255,255,255,0.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    })();
    const puffs = [];
    for (let i = 0; i < 22; i++) {
      const m = new THREE.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false, opacity: 0 });
      m.userData.own = false;
      const sp = new THREE.Sprite(m); sp.visible = false; fxGroup.add(sp);
      puffs.push({ sp: sp, life: 0, max: 1, vy: 0.5, vx: 0, vz: 0, size: 0.2, dark: false });
    }
    let puffIdx = 0;
    function emitPuff(x, y, z, dark, size, vy) {
      const p = puffs[puffIdx++ % puffs.length];
      p.sp.position.set(x, y, z); p.life = 0; p.max = 1.1 + Math.random() * 0.5; p.vy = vy || (0.35 + Math.random() * 0.25);
      p.vx = (Math.random() - 0.5) * 0.12; p.vz = (Math.random() - 0.5) * 0.12; p.size = size || 0.2; p.dark = !!dark;
      p.sp.material.color.setHex(dark ? 0x4a4038 : 0xffffff);
      p.sp.material.rotation = Math.random() * 6.28;
      p.sp.visible = true;
    }

    /* v1.1.1: 접시 깨짐 파편 파티클 풀 */
    const shardFx = [];
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.012, 0.05), M.shard); m.visible = false; fxGroup.add(m);
      shardFx.push({ m: m, life: 0, max: 0.7, vx: 0, vy: 0, vz: 0, rx: 0, rz: 0 });
    }
    let shardFxIdx = 0;
    W.spawnShards = function (x, z) {
      for (let i = 0; i < 8; i++) {
        const p = shardFx[shardFxIdx++ % shardFx.length];
        p.m.position.set(x + (Math.random() - 0.5) * 0.1, 0.08, z + (Math.random() - 0.5) * 0.1);
        const a = Math.random() * 6.28, sp = 0.8 + Math.random() * 1.5;
        p.vx = Math.cos(a) * sp; p.vz = Math.sin(a) * sp; p.vy = 1.6 + Math.random() * 1.4;
        p.rx = (Math.random() - 0.5) * 16; p.rz = (Math.random() - 0.5) * 16;
        p.life = 0; p.max = 0.55 + Math.random() * 0.3;
        p.m.scale.set(0.7 + Math.random() * 0.9, 1, 0.7 + Math.random() * 0.9);
        p.m.visible = true;
      }
    };

    const floats = [];
    function floatText(text, x, y, z, color, big) {
      if (floats.length > 6) { const old = floats.shift(); fxGroup.remove(old.sp); old.mat.dispose(); old.tex.dispose(); }
      const c = document.createElement('canvas'); c.width = 320; c.height = 88;
      const ctx = c.getContext('2d');
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = '900 ' + (big ? 58 : 46) + 'px ' + FONT;
      ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(58,38,24,0.9)'; ctx.strokeText(text, 160, 46);
      ctx.fillStyle = color || '#ffe27a'; ctx.fillText(text, 160, 46);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }); mat.userData.own = true;
      const sp = new THREE.Sprite(mat); sp.scale.set(0.86, 0.24, 1); sp.position.set(x, y, z); sp.renderOrder = 12;
      fxGroup.add(sp);
      floats.push({ sp: sp, mat: mat, tex: tex, life: 0, max: 1.25, y0: y });
    }

    /* =====================================================
       월드 API
       ===================================================== */
    W.buildStage = buildStage;
    W.burnerObjs = burnerObjs;
    W.heldRoot = heldRoot;

    W.setBurnerCountVisible = function (n) {
      for (let i = 0; i < 3; i++) burnerObjs[i].group.visible = i < n;
    };

    /* 화구 시각 동기화 — game에서 매 프레임 호출 */
    W.syncBurners = function (burners) {
      for (let i = 0; i < 3; i++) {
        const b = burnerObjs[i], info = burners[i];
        const vis = i < W.burnerCount;
        b.group.visible = vis;
        if (!vis) { b.ring.visible = false; continue; }
        const isPot = info.phase !== 'empty' && info.cookware === 'pot';
        b.pan.visible = !isPot; b.pot.visible = isPot;
        b.flame.visible = info.phase === 'cook';
        if (info.phase === 'cook') {
          const s = 0.94 + Math.sin(performance.now() * 0.02 + i) * 0.06;
          b.flame.scale.set(s, s, s);
          b.flame.material = M.flame;
        }
        D.RECIPES.forEach(function (r) {
          const f = b.foods[r.id];
          const on = info.phase === 'cook' && info.recipeId === r.id;
          f.visible = on;
          if (on) {
            tintFood(f, r.id, info.progress);
            f.position.y = isPot ? 0.035 : 0.048;
          }
        });
        // 진행 링
        if (info.phase === 'idle' || info.phase === 'empty') { b.ring.visible = false; b.lastKey = ''; }
        else {
          b.ring.visible = true;
          const stw = info.phase === 'cook' ? D.cookStatus(info.progress) : null;
          const key = info.phase + '|' + (info.phase === 'cook' ? (Math.floor(info.progress * 60) + (stw && stw.warn ? ('|w' + (Math.floor(performance.now() / 70) % 10)) : '')) : info.missing);
          if (key !== b.lastKey) { b.lastKey = key; drawRing(b, info); }
        }
        // 증기 / 연기
        if (info.phase === 'cook') {
          const st = D.cookStatus(info.progress);
          const rate = st.id === 'burnt' ? 5 : (st.id === 'perfect' ? 4 : 2.5);
          b.smokeT += 1 / 60 * rate;
          if (b.smokeT >= 1) {
            b.smokeT = 0;
            emitPuff(BURNER_X[i] + (Math.random() - 0.5) * 0.16, 1.06, STOVE_Z + (Math.random() - 0.5) * 0.14, st.id === 'burnt', st.id === 'burnt' ? 0.22 : 0.17);
          }
        }
        if (info.phase === 'prep' && Math.random() < 0.02) emitPuff(BURNER_X[i], 1.04, STOVE_Z, false, 0.12, 0.25);
      }
    };

    W.setBoard = function (batch, rawOnBoard, cooked) {
      boardRaw.visible = !!rawOnBoard;
      boardChop.visible = !!cooked;
    };
    W.playChop = function () { chopAnim = 1; };
    W.knifeInfo = function () {
      return { restLocalY: KNIFE_REST_Y, y: +knife.position.y.toFixed(4), rotZ: +knife.rotation.z.toFixed(4), rotX: +knife.rotation.x.toFixed(4), boardTopWorldY: 0.9625, knifeWorldY: +(boardGroup.position.y + knife.position.y).toFixed(4) };
    };
    /* ---------- v1.1.1 API: 접시 더미 · 카운터 자리 · 개수대 더러운 접시 · 얼룩 · 파편 · 쓰레기 뚜껑 ---------- */
    W.setPlateStack = function (n) {
      n = clamp(Math.floor(n || 0), 0, 10);
      if (n === plateStackShown || !plateStackGroup) return;
      plateStackShown = n;
      for (let i = 0; i < plateStackGroup.children.length; i++) plateStackGroup.children[i].visible = i < n;
    };
    W.plateStackCount = function () { return plateStackShown; };
    W.setCounterSlot = function (i, item) {
      if (!slotGroup || i < 0 || i > 5) return;
      if (slotMeshes[i]) { slotGroup.remove(slotMeshes[i]); slotMeshes[i] = null; }
      if (!item) return;
      const m = buildItemMesh(item);
      const sp = (W.zones && W.zones.slots) ? W.zones.slots[i] : { x: 0, z: DIVIDER_Z };
      m.position.set(sp.x, 0.953, sp.z);
      m.rotation.y = (i * 0.9) % 6.28;
      slotGroup.add(m); slotMeshes[i] = m;
    };
    W.setSinkDirty = function (n) {
      if (!sinkDirtyGroup) return;
      n = clamp(Math.floor(n || 0), 0, 8);
      if (n === sinkDirtyShown) return;
      sinkDirtyShown = n;
      while (sinkDirtyGroup.children.length) sinkDirtyGroup.remove(sinkDirtyGroup.children[0]);
      for (let i = 0; i < n; i++) {
        const g = new THREE.Group();
        const pl = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.1, 0.014, 16), IM.plateDirty); g.add(pl);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.108, 0.007, 5, 16), IM.smudge); rim.rotation.x = Math.PI / 2; rim.position.y = 0.006; g.add(rim);
        g.position.set(SINK.x + (i % 2 ? 0.035 : -0.035), 0.952 + i * 0.018, SINK.z + ((i % 3) - 1) * 0.045);
        g.rotation.y = i * 0.6;
        sinkDirtyGroup.add(g);
      }
    };
    W.addMess = function (x, z, kind, recipe) {
      if (!messGroup) return null;
      const id = ++messSeq;
      const g = new THREE.Group(); g.position.set(x, 0.017, z);
      const shardGeo = new THREE.BoxGeometry(1, 1, 1);
      const rnd = mulberry(id * 977 + 31);
      const ns = kind === 'shards_only' ? 10 : 7;
      for (let i = 0; i < ns; i++) {
        const sh = new THREE.Mesh(shardGeo, M.shard);
        const a = rnd() * 6.28, r = 0.05 + rnd() * 0.34;
        sh.position.set(Math.cos(a) * r, 0.012 + rnd() * 0.012, Math.sin(a) * r);
        sh.scale.set(0.05 + rnd() * 0.09, 0.012, 0.035 + rnd() * 0.07);
        sh.rotation.y = rnd() * 6.28; g.add(sh);
      }
      // 바닥 자국
      const stain = new THREE.Mesh(new THREE.CircleGeometry(0.22, 18), M.messDark); stain.rotation.x = -Math.PI / 2; stain.position.y = 0.002; stain.scale.set(1, 0.8, 1); g.add(stain);
      if (recipe) {
        const col = (FOOD_COLORS[recipe] || FOOD_COLORS.fried_egg);
        const spillMat = lam(col.main[1]); spillMat.userData.own = true;
        const pool = new THREE.Mesh(new THREE.CircleGeometry(0.26, 20), spillMat); pool.rotation.x = -Math.PI / 2; pool.position.y = 0.004; g.add(pool);
        for (let i = 0; i < 5; i++) {
          const blob = new THREE.Mesh(new THREE.SphereGeometry(0.05 + rnd() * 0.04, 8, 6), spillMat);
          const a = rnd() * 6.28, r = 0.27 + rnd() * 0.13;
          blob.position.set(Math.cos(a) * r, 0.006, Math.sin(a) * r); blob.scale.y = 0.16; g.add(blob);
        }
      }
      messGroup.add(g); messObjs[id] = g;
      return id;
    };
    W.removeMess = function (id) {
      const g = messObjs[id]; if (!g) return;
      if (messGroup) messGroup.remove(g);
      delete messObjs[id];
    };
    W.clearMesses = function () {
      Object.keys(messObjs).forEach(function (k) { if (messGroup) messGroup.remove(messObjs[k]); });
      messObjs = {};
    };
    W.messCount = function () { return Object.keys(messObjs).length; };

    W.popTrash = function () { trashLidT = 1; };
    W.setFridgeOpen = function (b) { fridgeTarget = b ? 1 : 0; };
    W.doorState = function () { return { angle: +doorAngle.toFixed(3), target: doorOpenTarget, open: !!(doorOpenTarget === 1 && doorAngle > 0.5), chimeArmed: doorChimeArmed, z: W.bounds.z1 }; };
    W.fridgeState = function () { return { open: fridgeOpenK > 0.5, k: +fridgeOpenK.toFixed(3), target: fridgeTarget, closed: fridgeOpenK < 0.05 }; };
    W.dividerZ = function () { return DIVIDER_Z; };
    W.gapHalf = function () { return GAP_HALF; };
    W.zonesInfo = function () { return W.zones; };
    /* 테스트/검증용 구조 정보 */
    W.geomInfo = function () {
      return {
        counterTopY: 0.92,
        sinkBasin: [0.923, 0.943], sinkRim: [0.921, 0.957], sinkInner: [0.9435, 0.9515],
        shelfPlankW: +(1.0 - 0.04 * 2 - 0.004).toFixed(3), shelfSideInnerHalf: +(1.0 / 2 - 0.04).toFixed(3),
        dividerZ: DIVIDER_Z, gapHalf: GAP_HALF, wallZ: W.bounds ? +W.bounds.z1.toFixed(2) : null,
        doorLeaf: { pivotX: -DOOR_HALF, width: +(DOOR_HALF * 2 - 0.02).toFixed(2), height: 2.14 },
        jamb: { x: +(DOOR_HALF + 0.05).toFixed(2), w: 0.10, top: 2.18 }, header: [2.18, 2.32]
      };
    };
    W.styleInfo = function () {
      return {
        whiteTileMap: !!(M.whiteTile.map && M.whiteTile.map.image), whiteTileEmissive: M.whiteTile.emissive ? M.whiteTile.emissive.getHexString() : null,
        kitchenFloorMap: !!(M.kitchenFloor.map && M.kitchenFloor.map.image),
        hallFloorMap: !!(M.floor.map && M.floor.map.image), hallWainscot: M.woodWarm.color.getHexString(),
        kitchenFloorMeshVisible: !!(kitchenFloorMesh && kitchenFloorMesh.visible), floorMeshVisible: !!(floorMesh && floorMesh.visible)
      };
    };
    W.signInfo = function () {
      return {
        interiorSign: !!shopSign, exteriorSign: !!(signOutMesh && signOutMesh.parent),
        exteriorTransparent: !!(W.signMat && W.signMat.transparent), exteriorAlphaTest: W.signMat ? W.signMat.alphaTest : 0,
        exteriorZ: signOutMesh ? +signOutMesh.position.z.toFixed(2) : null, wallOuterZ: W.bounds ? +(W.bounds.z1 + 0.18).toFixed(2) : null,
        shopName: W.shopName
      };
    };
    W.setShopName = function (name) {
      const nm = (String(name == null ? '' : name).trim().slice(0, 16)) || D.SHOP_NAME_DEFAULT || '저사양 키친';
      if (W.shopName === nm && W.signTex) return;
      W.shopName = nm;
      if (W.signTex) { try { W.signTex.dispose(); } catch (e) {} W.signTex = null; }
      W.signTex = makeSignTexture(nm);
      if (W.signMat) { W.signMat.map = W.signTex; W.signMat.emissiveMap = W.signTex; W.signMat.needsUpdate = true; }
    };

    W.setTableDish = function (t, item) {
      if (tableDish[t]) { dyn.remove(tableDish[t]); tableDish[t] = null; }
      if (item) {
        const m = buildItemMesh(item);
        const T = TABLES[t];
        m.position.set(T.x, 0.755, T.z);
        m.rotation.y = (t * 1.3) % 6.28;
        dyn.add(m); tableDish[t] = m;
      }
    };
    W.setHeld = function (item) {
      const key = item ? (item.id + '|' + (item.quality || '')) : '';
      if (key === heldKey) return;
      heldKey = key;
      while (heldPivot.children.length) heldPivot.remove(heldPivot.children[0]);
      if (!item) return;
      if (!heldCache[key]) heldCache[key] = buildItemMesh(item);
      const m = heldCache[key];
      m.position.set(0, 0, 0);
      heldPivot.add(m);
    };
    W.bobHeld = function (bob, moving) {
      heldRoot.position.y = -0.235 + bob;
      heldRoot.rotation.z = Math.sin(bob * 22) * 0.02;
    };
    W.tablePos = function (t) { return TABLES[t]; };
    W.seatPos = function (t) { return { x: TABLES[t].x, z: TABLES[t].z + 0.82 }; };
    W.doorZ = function () { return W.bounds.z1; };
    W.burnerPos = function (i) { return { x: BURNER_X[i], z: STOVE_Z }; };
    W.createCustomer = createCustomer;
    W.floatText = floatText;
    W.sinkPos = SINK;
    W.platesPos = PLATES;
    W.boardPos = BOARD;

    /* ---------- 프레임 업데이트 ---------- */
    let tAcc = 0;
    W.update = function (dt, time, ctx) {
      tAcc = time;
      /* v1.1.1: 여닫는 유리문 · 냉장고 문 · 쓰레기 뚜껑 · 유리 파편 */
      if (ctx && ctx.bodies && doorPivot) {
        let near = false;
        const dzD = W.bounds.z1;
        for (let i = 0; i < ctx.bodies.length; i++) {
          const bd = ctx.bodies[i];
          if (Math.abs(bd.x) < 0.95 && bd.z > dzD - 1.05 && bd.z < dzD + 1.05) { near = true; break; }
        }
        doorOpenTarget = near ? 1 : 0;
      }
      if (doorPivot) {
        const want = doorOpenTarget ? 1.92 : 0;
        const kk = doorOpenTarget ? Math.min(1, dt * 7) : Math.min(1, dt * 2.6);
        if (doorAngle !== want) {
          doorAngle += (want - doorAngle) * kk;
          if (Math.abs(doorAngle - want) < 0.004) doorAngle = want;
          doorPivot.rotation.y = -doorAngle;   // 안쪽(-z)으로 부드럽게 스윙
        }
        if (doorOpenTarget && doorAngle > 0.12 && doorChimeArmed) {
          doorChimeArmed = false;
          if (typeof W.onDoorChime === 'function') { try { W.onDoorChime(); } catch (e) {} }
        } else if (!doorOpenTarget && doorAngle < 0.05) {
          doorChimeArmed = true;
        }
      }
      if (fridgeDoorL && fridgeDoorR) {
        fridgeOpenK += (fridgeTarget - fridgeOpenK) * Math.min(1, dt * 7);
        if (Math.abs(fridgeOpenK - fridgeTarget) < 0.003) fridgeOpenK = fridgeTarget;
        fridgeDoorL.rotation.y = -fridgeOpenK * 1.95;
        fridgeDoorR.rotation.y = fridgeOpenK * 1.95;
      }
      if (trashLid) {
        if (trashLidT > 0) { trashLidT = Math.max(0, trashLidT - dt * 2.4); trashLid.rotation.x = -Math.sin(trashLidT * Math.PI) * 1.15; }
        else if (trashLid.rotation.x !== 0) trashLid.rotation.x = 0;
      }
      for (let i = 0; i < shardFx.length; i++) {
        const sf = shardFx[i]; if (!sf.m.visible) continue;
        sf.life += dt; sf.vy -= 7.5 * dt;
        sf.m.position.x += sf.vx * dt; sf.m.position.z += sf.vz * dt; sf.m.position.y += sf.vy * dt;
        sf.m.rotation.x += sf.rx * dt; sf.m.rotation.z += sf.rz * dt;
        if (sf.m.position.y < 0.025) { sf.m.position.y = 0.025; sf.vy = -sf.vy * 0.3; sf.vx *= 0.5; sf.vz *= 0.5; sf.rx *= 0.3; sf.rz *= 0.3; }
        if (sf.life >= sf.max) sf.m.visible = false;
      }
      // 튜토리얼 비컨 애니메이션 (바닥 링 숨쉬기 + 화살표 통통)
      if (guideGroup.visible) {
        guideTime += dt;
        const pu = 1 + Math.sin(guideTime * 4.6) * 0.07;
        guideRingA.scale.set(pu, pu, 1);
        guideRingA.material.opacity = 0.78 + Math.sin(guideTime * 4.6) * 0.16;
        const su = 0.86 + Math.abs(Math.sin(guideTime * 2.3)) * 0.42;
        guideRingB.scale.set(su, su, 1);
        const bob = Math.sin(guideTime * 4.2) * 0.1;
        guideArrow.position.y = 1.9 + bob;
        guideDot.position.y = 2.07 + bob;
      }
      // 손님 말풍선 거리 적응
      if (W.camera) {
        const cp0 = W.camera.position;
        for (let i = 0; i < custGroup.children.length; i++) {
          const g = custGroup.children[i];
          for (let k = 0; k < g.children.length; k++) {
            const ch = g.children[k];
            if (ch.isSprite && ch.visible) {
              const dd = Math.hypot(g.position.x - cp0.x, g.position.z - cp0.z);
              const ff = clamp(dd / 2.0, 0.62, 1.15);
              ch.scale.set(0.58 * ff, 0.335 * ff, 1);
            }
          }
        }
      }
      // 거리 적응 라벨 크기 (가까우면 작게, 멀면 크게)
      if (W.camera && labelSprites.length) {
        const cp = W.camera.position;
        for (let i = 0; i < labelSprites.length; i++) {
          const sp = labelSprites[i];
          if (!sp.parent) continue;
          const d = Math.hypot(sp.position.x - cp.x, sp.position.z - cp.z);
          const f = clamp(d / 2.2, 0.4, 1.12);
          sp.scale.set(sp.userData.bs.x * f, sp.userData.bs.y * f, 1);
        }
      }
      // 도마 칼 — 날이 아래(도마)를 향한 채로 들렸다가 내려와 썬다
      if (chopAnim > 0) {
        chopAnim = Math.max(0, chopAnim - dt / 0.24);
        const u = 1 - chopAnim;
        const lift = Math.sin(u * Math.PI);
        knife.position.y = KNIFE_REST_Y + lift * 0.115;
        knife.rotation.z = lift * -0.1;
      } else { knife.position.y = KNIFE_REST_Y; knife.rotation.z = 0; }
      // 퍼프
      for (let i = 0; i < puffs.length; i++) {
        const p = puffs[i]; if (!p.sp.visible) continue;
        p.life += dt;
        if (p.life >= p.max) { p.sp.visible = false; continue; }
        const k = p.life / p.max;
        p.sp.position.y += p.vy * dt;
        p.sp.position.x += p.vx * dt; p.sp.position.z += p.vz * dt;
        const s = p.size * (0.6 + k * 1.9);
        p.sp.scale.set(s, s, 1);
        p.sp.material.opacity = (1 - k) * (p.dark ? 0.7 : 0.55) * Math.min(1, k * 6);
        p.sp.material.rotation += dt * 0.6;
      }
      // 떠오르는 글자
      for (let i = floats.length - 1; i >= 0; i--) {
        const f = floats[i]; f.life += dt;
        const k = f.life / f.max;
        if (k >= 1) { fxGroup.remove(f.sp); f.mat.dispose(); f.tex.dispose(); floats.splice(i, 1); continue; }
        f.sp.position.y = f.y0 + k * 0.55;
        f.mat.opacity = k < 0.12 ? k / 0.12 : 1 - Math.max(0, (k - 0.6) / 0.4);
      }
    };

    // 카메라 부착(손에 든 아이템)
    W.attachHeldTo = function (camera) { camera.add(heldRoot); W.camera = camera; };

    // 화구·조리대·테이블 이름표(라벨) 표시/숨김 — 튜토리얼 모드에서만 보인다 (v1.1.0)
    W.setLabelsVisible = function (v) {
      const on = !!v;
      if (labelGroup.visible !== on) labelGroup.visible = on;
      W.labelsVisible = on;
    };
    W.getLabelsVisible = function () { return !!labelGroup.visible; };
    W.labelCount = function () { return labelSprites.length + (labelGroup.children.length - labelSprites.length); };

    // 튜토리얼 가이드 비컨 표시/숨김 (x, z 를 null 로 주면 숨김)
    W.setGuide = function (x, z) {
      if (x == null || z == null) { guideGroup.visible = false; return; }
      guideGroup.position.set(x, 0, z);
      guideGroup.visible = true;
      guideTime = 0;
    };
    W.getGuide = function () { return guideGroup.visible ? { x: guideGroup.position.x, z: guideGroup.position.z } : null; };

    return W;
  }

  return { create: create, STAGE_BOUNDS: STAGE_BOUNDS, TABLES: TABLES, BURNER_X: BURNER_X };
})();
