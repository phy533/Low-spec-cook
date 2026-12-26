/* ============================================================
   저사양 키친 · 공용 계정 + 클라우드 저장 클라이언트 (ALPHA v1.1.0)
   - 저사양 FPS(phy533/Low-spec-fps) 와 같은 Supabase 계정(game_accounts)을
     그대로 쓴다 (fps_login / fps_register).
   - 서버의 fps_login 은 기존 session_token 이 있으면 그대로 돌려주므로
     여러 기기·여러 게임(Low-spec FPS + 저사양 키친) 동시 로그인이 된다.
   - 여기 들어가는 키는 공개용 publishable(anon) 키뿐이야. SDK 없이 fetch 로만 호출.
   - 키친 전용 클라우드 저장(cook_saves)·멀티 방(cook_rooms)은
     supabase/cook_schema.sql 을 Supabase SQL Editor 에서 한 번 실행해야 켜진다.
     아직 없으면 조용히 localStorage 로 폴백한다.
   ============================================================ */
(function () {
  'use strict';

  var URL_BASE = 'https://dnjgkkyntapevjbelfsz.supabase.co';
  var PUB_KEY = 'sb_publishable_eU92-4grcSarWXZ1D4fbOg_PYuQJyi8';
  var SKEY = 'lsk_account';      // { username, token, display_name }
  var GKEY = 'lsk_guest_flag';   // '1' = 게스트로 플레이 선택
  var TIMEOUT = 12000;

  var session = null;
  try {
    var raw = localStorage.getItem(SKEY);
    session = raw ? JSON.parse(raw) : null;
    if (!session || !session.username || !session.token) session = null;
  } catch (e) { session = null; }

  function saveSession(s) {
    session = s || null;
    try {
      if (session) localStorage.setItem(SKEY, JSON.stringify(session));
      else localStorage.removeItem(SKEY);
    } catch (e) {}
  }

  /* RPC 한 번 호출 — 네트워크/서버 오류는 모두 {ok:false,error} 로 돌려준다 */
  function rpc(name, body, extra) {
    var ctrl = null, timer = null;
    try { ctrl = new AbortController(); } catch (e) {}
    var opts = {
      method: 'POST',
      headers: {
        'apikey': PUB_KEY,
        'Authorization': 'Bearer ' + PUB_KEY,
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: JSON.stringify(body || {})
    };
    if (extra && extra.keepalive) opts.keepalive = true;
    if (ctrl) {
      opts.signal = ctrl.signal;
      timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, (extra && extra.keepalive) ? 4000 : TIMEOUT);
    }
    return fetch(URL_BASE + '/rest/v1/rpc/' + name, opts)
      .then(function (r) {
        return r.text().then(function (txt) {
          var data = null;
          try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = null; }
          if (!r.ok) {
            var code = data && (data.code || '');
            var msg = (data && (data.message || data.error || data.hint)) || ('서버 오류 ' + r.status);
            return { ok: false, error: String(msg), status: r.status, code: String(code) };
          }
          if (!data || typeof data !== 'object') return { ok: false, error: '서버 응답이 비어 있어요' };
          return data;
        });
      })
      .catch(function (err) {
        var offline = err && (err.name === 'AbortError' || err.name === 'TypeError');
        return { ok: false, error: offline ? '서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요' : '알 수 없는 오류예요' };
      })
      .then(function (res) { if (timer) clearTimeout(timer); return res; });
  }

  function clean(u) { return String(u || '').trim().replace(/^@+/, '').toLowerCase(); }

  var cloudState = 'unknown'; // unknown | ok | unavailable

  var AUTH = {
    url: URL_BASE,
    pubKey: PUB_KEY,
    rpc: rpc,
    session: function () { return session; },
    signedIn: function () { return !!(session && session.username && session.token); },
    username: function () { return session ? session.username : ''; },
    handle: function () { return session ? ('@' + session.username) : ''; },
    displayName: function () { return session ? (session.display_name || session.username) : ''; },
    cloudState: function () { return cloudState; },
    cloudReady: function () { return cloudState === 'ok'; },
    isGuestFlag: function () { try { return localStorage.getItem(GKEY) === '1'; } catch (e) { return false; } },
    setGuestFlag: function (on) { try { if (on) localStorage.setItem(GKEY, '1'); else localStorage.removeItem(GKEY); } catch (e) {} },
    clear: function () { saveSession(null); },

    /* 기존 저사양 공용 계정 로그인 — 비번/토큰을 로그에 남기지 않는다 */
    login: function (user, pass) {
      var u = clean(user);
      if (u.length < 2) return Promise.resolve({ ok: false, error: '아이디를 2자 이상 입력해줘' });
      if (String(pass || '').length < 4) return Promise.resolve({ ok: false, error: '비밀번호는 4자 이상이야' });
      return rpc('fps_login', { p_username: u, p_password: String(pass || '') }).then(function (res) {
        if (res && res.ok && res.token) {
          saveSession({ username: res.username || u, token: res.token,
            display_name: (res.profile && res.profile.display_name) || (res.username || u) });
          AUTH.setGuestFlag(false);
        }
        return res;
      });
    },

    register: function (user, pass, nick) {
      var u = clean(user);
      if (u.length < 2 || u.length > 20) return Promise.resolve({ ok: false, error: '아이디는 2~20자로 입력해줘' });
      if (!/^[a-z0-9_.-]+$/.test(u)) return Promise.resolve({ ok: false, error: '아이디는 영문 소문자·숫자·_ . - 만 쓸 수 있어' });
      if (String(pass || '').length < 4) return Promise.resolve({ ok: false, error: '비밀번호는 4자 이상 넣어줘' });
      return rpc('fps_register', {
        p_username: u, p_password: String(pass || ''),
        p_display_name: nick ? String(nick).slice(0, 12) : null,
        p_init_state: {}
      }).then(function (res) {
        if (res && res.ok && res.token) {
          saveSession({ username: res.username || u, token: res.token,
            display_name: (res.profile && res.profile.display_name) || nick || u });
          AUTH.setGuestFlag(false);
        }
        return res;
      });
    },

    /* ---------- 키친 클라우드 저장 (cook_saves) ---------- */
    cloudLoad: function () {
      if (!AUTH.signedIn()) return Promise.resolve({ ok: false, error: '로그인하지 않았어요', needLogin: true });
      return rpc('cook_load', { p_username: session.username, p_token: session.token }).then(function (res) {
        if (res && res.code === 'PGRST202') { cloudState = 'unavailable'; res.noSchema = true; }
        else if (res && res.ok) cloudState = 'ok';
        else if (res && (res.status === 404 || res.code === '42883')) { cloudState = 'unavailable'; res.noSchema = true; }
        return res;
      });
    },
    cloudSave: function (saveObj) {
      if (!AUTH.signedIn() || cloudState === 'unavailable') return Promise.resolve({ ok: false, error: '클라우드 저장 꺼짐' });
      return rpc('cook_save', { p_username: session.username, p_token: session.token, p_save: saveObj || {} })
        .then(function (res) {
          if (res && res.ok) cloudState = 'ok';
          else if (res && (res.code === 'PGRST202' || res.status === 404)) cloudState = 'unavailable';
          return res;
        });
    },

    /* ---------- 멀티 방 영속화·목록 (cook_rooms) ---------- */
    roomSync: function (code, host, players, isPublic, state, username) {
      return rpc('cook_room_sync', {
        p_code: String(code || ''), p_host: String(host || '').slice(0, 24),
        p_players: Math.max(1, Math.min(8, Number(players) || 1)),
        p_public: isPublic !== false, p_state: state || {},
        p_username: username ? String(username) : null
      }).then(function (res) {
        if (res && res.ok) cloudState = 'ok';
        else if (res && (res.code === 'PGRST202' || res.status === 404)) cloudState = 'unavailable';
        return res;
      });
    },
    roomTouch: function (code, host, players, username) {
      return rpc('cook_room_touch', {
        p_code: String(code || ''), p_host: String(host || '').slice(0, 24),
        p_players: Math.max(1, Math.min(8, Number(players) || 1)),
        p_username: username ? String(username) : null
      }).then(function (res) {
        if (res && res.ok) cloudState = 'ok';
        else if (res && (res.code === 'PGRST202' || res.status === 404)) cloudState = 'unavailable';
        return res;
      });
    },
    roomGet: function (code) {
      return rpc('cook_room_get', { p_code: String(code || '') }).then(function (res) {
        if (res && res.ok) cloudState = 'ok';
        else if (res && (res.code === 'PGRST202' || res.status === 404)) cloudState = 'unavailable';
        return res;
      });
    },
    roomsList: function () {
      return rpc('cook_rooms_list', {}).then(function (res) {
        if (res && res.ok) cloudState = 'ok';
        else if (res && (res.code === 'PGRST202' || res.status === 404)) cloudState = 'unavailable';
        return res;
      });
    }
  };

  window.LSKAuth = AUTH;
})();
