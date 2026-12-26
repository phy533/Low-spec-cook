/* =====================================================
   저사양 키친 — Web Audio 합성 사운드 (외부 음원 없음)
   발소리 · 냉장고 · 도마 · 지글지글 · 보글보글 · 접시 ·
   서빙 벨 · 캐셔 · 문 종 · 업그레이드 팡파레 · 밝은 실내 앰비언스
   ===================================================== */
window.LSKAudio = (function () {
  'use strict';

  let ctx = null, master = null, comp = null, noiseBuf = null;
  let muted = false;
  let sizzleGain = null, boilGain = null, ambGain = null;
  let birdTimer = null, started = false;
  const log = { unlock: 0, step: 0, chop: 0, sizzle: 0, bell: 0, cash: 0, door: 0, upgrade: 0, wash: 0, shatter: 0, warn: 0, mop: 0, trash: 0 };

  function ensure() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try { ctx = new AC(); } catch (e) { ctx = null; return null; }
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 14; comp.ratio.value = 6; comp.attack.value = 0.004; comp.release.value = 0.2;
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.85;
    master.connect(comp); comp.connect(ctx.destination);
    const n = Math.floor(ctx.sampleRate * 1.2);
    noiseBuf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    buildLoops();
    return ctx;
  }

  function buildLoops() {
    // 지글지글 (프라이팬)
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    const sf = ctx.createBiquadFilter(); sf.type = 'bandpass'; sf.frequency.value = 4200; sf.Q.value = 0.7;
    const sh = ctx.createBiquadFilter(); sh.type = 'highpass'; sh.frequency.value = 1400;
    sizzleGain = ctx.createGain(); sizzleGain.gain.value = 0;
    s.connect(sf); sf.connect(sh); sh.connect(sizzleGain); sizzleGain.connect(master); s.start();
    // 보글보글 (냄비)
    const b = ctx.createBufferSource(); b.buffer = noiseBuf; b.loop = true; b.playbackRate.value = 0.7;
    const bf = ctx.createBiquadFilter(); bf.type = 'lowpass'; bf.frequency.value = 420; bf.Q.value = 1.6;
    boilGain = ctx.createGain(); boilGain.gain.value = 0;
    b.connect(bf); bf.connect(boilGain); boilGain.connect(master); b.start();
    // 밝은 실내 앰비언스 (낮은 공기 소리)
    const a = ctx.createBufferSource(); a.buffer = noiseBuf; a.loop = true; a.playbackRate.value = 0.5;
    const af = ctx.createBiquadFilter(); af.type = 'lowpass'; af.frequency.value = 480;
    ambGain = ctx.createGain(); ambGain.gain.value = 0;
    a.connect(af); af.connect(ambGain); ambGain.connect(master); a.start();
  }

  function unlock() {
    const c = ensure();
    if (!c) return;
    if (c.state === 'suspended') { try { c.resume(); } catch (e) {} }
    log.unlock++;
    if (!started) {
      started = true;
      setAmbience(true);
      scheduleBird();
    }
  }

  function setAmbience(on) {
    if (!ctx || !ambGain) return;
    ambGain.gain.setTargetAtTime(on && !muted ? 0.045 : 0, ctx.currentTime, 0.4);
  }

  function scheduleBird() {
    if (birdTimer) clearTimeout(birdTimer);
    birdTimer = setTimeout(function () {
      if (ctx && !muted && started) {
        try {
          const c = ctx, t = c.currentTime;
          const n = 2 + Math.floor(Math.random() * 3);
          for (let i = 0; i < n; i++) {
            chirp(t + i * 0.14, 2400 + Math.random() * 900, 0.025);
          }
        } catch (e) {}
      }
      scheduleBird();
    }, 5000 + Math.random() * 9000);
  }

  function chirp(t, f, vol) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 1.28, t + 0.06);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.13);
  }

  function tone(freq, dur, o) {
    if (!ctx || muted) return;
    o = o || {};
    const t0 = ctx.currentTime + (o.when || 0);
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.to), t0 + dur);
    const vol = o.vol == null ? 0.15 : o.vol;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + (o.attack || 0.006));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(master);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
  }

  function noise(dur, o) {
    if (!ctx || muted) return;
    o = o || {};
    const t0 = ctx.currentTime + (o.when || 0);
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = o.type || 'bandpass';
    f.frequency.setValueAtTime(o.f || 1000, t0); f.Q.value = o.q == null ? 1 : o.q;
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t0 + dur);
    const g = ctx.createGain();
    const vol = o.vol == null ? 0.15 : o.vol;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + (o.attack || 0.008));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t0, Math.random()); src.stop(t0 + dur + 0.03);
  }

  /* ---------- 효과음 ---------- */
  const api = {
    log: log,
    unlock: unlock,
    setMuted: function (m) {
      muted = !!m;
      if (ctx && master) master.gain.setTargetAtTime(muted ? 0 : 0.85, ctx.currentTime, 0.03);
      if (!muted) setAmbience(true);
    },
    isMuted: function () { return muted; },
    setAmbience: setAmbience,

    step: function () { log.step++; noise(0.055, { type: 'bandpass', f: 190, q: 0.9, vol: 0.05 }); tone(78, 0.07, { type: 'sine', vol: 0.05, to: 55 }); },
    pick: function () { tone(540, 0.07, { type: 'triangle', vol: 0.1, to: 820 }); },
    put: function () { tone(420, 0.06, { type: 'triangle', vol: 0.09, to: 300 }); },
    fridge: function () { noise(0.26, { type: 'lowpass', f: 520, vol: 0.1 }); tone(96, 0.2, { type: 'sine', vol: 0.14, to: 70 }); },
    chop: function () { log.chop++; noise(0.045, { type: 'highpass', f: 1900, vol: 0.2 }); tone(210, 0.08, { type: 'sine', vol: 0.2, to: 95 }); },
    clink: function () { tone(2200, 0.09, { type: 'sine', vol: 0.11 }); tone(3350, 0.06, { type: 'sine', vol: 0.05 }); },
    plate: function () { tone(1760, 0.08, { type: 'sine', vol: 0.08 }); noise(0.05, { type: 'highpass', f: 3200, vol: 0.05 }); },
    sizzleHit: function () { noise(0.35, { type: 'highpass', f: 2600, vol: 0.12 }); },
    plop: function () { tone(300, 0.12, { type: 'sine', vol: 0.14, to: 150 }); },
    order: function () { tone(880, 0.05, { type: 'triangle', vol: 0.08 }); tone(1175, 0.06, { type: 'triangle', vol: 0.08, when: 0.06 }); },
    bell: function () { log.bell++; tone(1568, 0.32, { type: 'triangle', vol: 0.16 }); tone(2093, 0.3, { type: 'triangle', vol: 0.1, when: 0.085 }); },
    cash: function () {
      log.cash++;
      tone(1318, 0.09, { type: 'triangle', vol: 0.14 }); tone(1760, 0.09, { type: 'triangle', vol: 0.14, when: 0.07 });
      tone(2637, 0.28, { type: 'sine', vol: 0.09, when: 0.13 }); noise(0.22, { type: 'highpass', f: 6200, vol: 0.04, when: 0.05 });
    },
    // v1.1.1: 문이 열릴 때 경쾌한 '딩동' 종소리 (두 음 + 은은한 배음)
    door: function () {
      log.door++;
      tone(1319, 0.42, { type: 'triangle', vol: 0.16 });
      tone(2637, 0.3, { type: 'sine', vol: 0.05 });
      tone(1047, 0.62, { type: 'triangle', vol: 0.15, when: 0.16 });
      tone(2093, 0.42, { type: 'sine', vol: 0.045, when: 0.16 });
      noise(0.05, { type: 'highpass', f: 5200, vol: 0.03, when: 0.16 });
    },
    // v1.1.1: 타기 직전 경고음 — 삐! 삐! (짧고 또렷한 두 번)
    warn: function () {
      log.warn++;
      tone(1245, 0.085, { type: 'square', vol: 0.07 });
      tone(1245, 0.085, { type: 'square', vol: 0.085, when: 0.13 });
    },
    // v1.1.1: 접시 쨍그랑 — 깨지는 소리 (높은 파편 노이즈 + 유리 조각 클링크)
    shatter: function () {
      log.shatter++;
      noise(0.22, { type: 'highpass', f: 2600, vol: 0.2 });
      noise(0.34, { type: 'bandpass', f: 3600, to: 1800, q: 0.9, vol: 0.12, when: 0.03 });
      tone(2350, 0.16, { type: 'sine', vol: 0.1, to: 1500 });
      tone(3100, 0.12, { type: 'sine', vol: 0.07, when: 0.05, to: 2100 });
      tone(1760, 0.2, { type: 'triangle', vol: 0.08, when: 0.09, to: 980 });
      tone(420, 0.12, { type: 'sine', vol: 0.1, when: 0.02, to: 180 });
    },
    // v1.1.1: 대걸레로 바닥 닦기 — 쓱쓱
    mop: function () {
      log.mop++;
      noise(0.28, { type: 'bandpass', f: 700, to: 1500, q: 0.8, vol: 0.09 });
      noise(0.24, { type: 'bandpass', f: 1500, to: 760, q: 0.8, vol: 0.08, when: 0.2 });
    },
    // v1.1.1: 쓰레기통 뚜껑 — 툭
    trash: function () {
      log.trash++;
      noise(0.16, { type: 'lowpass', f: 420, vol: 0.15 });
      tone(140, 0.14, { type: 'sine', vol: 0.14, to: 80 });
    },
    upgrade: function () {
      log.upgrade++;
      const seq = [523, 659, 784, 1047, 1319];
      for (let i = 0; i < seq.length; i++) tone(seq[i], 0.24, { type: 'triangle', vol: 0.15, when: i * 0.085 });
      tone(261, 0.7, { type: 'sine', vol: 0.12, when: 0.34 }); noise(0.7, { type: 'highpass', f: 5200, vol: 0.035, when: 0.3 });
    },
    wash: function () {
      log.wash++;
      noise(0.75, { type: 'bandpass', f: 800, to: 2600, q: 1.2, vol: 0.12 });
      tone(520, 0.1, { type: 'sine', vol: 0.07, when: 0.12, to: 820 });
      tone(640, 0.1, { type: 'sine', vol: 0.07, when: 0.34, to: 960 });
      tone(560, 0.1, { type: 'sine', vol: 0.06, when: 0.55, to: 880 });
    },
    error: function () { tone(220, 0.13, { type: 'square', vol: 0.05, to: 150 }); },
    whoosh: function () { noise(0.5, { type: 'bandpass', f: 500, to: 2400, q: 0.8, vol: 0.07 }); },

    /* 연속 소리 레벨 (0 = 끔) */
    setLoops: function (sizzle, boil) {
      if (!ctx) return;
      const t = ctx.currentTime;
      if (sizzleGain) sizzleGain.gain.setTargetAtTime(muted ? 0 : Math.min(0.055, sizzle * 0.022), t, 0.12);
      if (boilGain) boilGain.gain.setTargetAtTime(muted ? 0 : Math.min(0.11, boil * 0.05), t, 0.15);
    }
  };
  return api;
})();
