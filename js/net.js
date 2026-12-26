/* ============================================================
   저사양 키친 · 멀티플레이 실시간 방 (ALPHA v1.1.0)
   - Supabase Realtime (Broadcast + Presence) 를 WebSocket 으로 직접 사용한다.
     서버에 새로 배포할 것이 없고, 같은 공용 Supabase 프로젝트의 공개
     publishable 키만 쓴다 (테이블/새 함수 없이도 오늘 바로 동작).
   - 드롭인 / 드롭아웃: 4자리 방 코드만 알면 언제든 중간에 들어오고 나갈 수 있다.
   - 호스트 승계: 현재 방장이 나가면 남은 사람 중 uid 가 가장 작은 사람이
     자동으로 새 방장이 된다(방장이 보내는 상태 스냅샷을 이어받으므로
     돈·단계·화구·테이블·손님·시계가 그대로 유지됨). 채널은 그대로라
     아무도 끊기지 않는다 — 한 명이라도 남아 있으면 방이 살아 있다.
   ============================================================ */
(function () {
  'use strict';

  var URL_BASE = 'https://dnjgkkyntapevjbelfsz.supabase.co';
  var PUB_KEY = 'sb_publishable_eU92-4grcSarWXZ1D4fbOg_PYuQJyi8';
  var WS_URL = 'wss://dnjgkkyntapevjbelfsz.supabase.co/realtime/v1/websocket?apikey=' + PUB_KEY + '&vsn=1.0.0';
  var TOPIC_PREFIX = 'realtime:lsk-cook-v110-';
  var HEARTBEAT_MS = 25000;
  var PING_MS = 1200;          // 내가 살아 있음을 알리는 가벼운 ping (피어 목록·방장 생존 확인)
  var GRACE_MS = 1800;         // 혼자일 때 바로 자칭하지 않고 기존 방장의 상태를 기다리는 시간
  var HOST_SILENT_MS = 4000;   // 방장 상태가 이만큼 안 오면 승계 후보
  var HOST_TAKE_MS = 2600;     // 다른 후보의 'take' 를 받아들일 침묵 기준

  function randUid() {
    var s = '';
    var abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
    for (var i = 0; i < 6; i++) s += abc[Math.floor(Math.random() * abc.length)];
    return s;
  }
  var CHEF_COLORS = [0xe2674a, 0x3f9d8c, 0x4a7fb5, 0x8a63c7, 0xd98f38, 0x4f9a57, 0xc0577a, 0x3a8f9c];

  function Net() {
    this.ws = null;
    this.code = null;
    this.topic = null;
    this.uid = randUid();
    this.me = { name: '@셰프', color: CHEF_COLORS[0] };
    this.peers = {};          // uid -> { uid, name, color, host }
    this.hostId = null;
    this.connected = false;
    this.joined = false;
    this.manualClose = false;
    this.h = {};
    this.ref = 0;
    this.joinRef = null;
    this.hbTimer = null;
    this.checkTimer = null;
    this.lastHostSeen = 0;
    this.hostResolved = false;
    this._hostGraceUntil = 0;
    this._aloneHost = false;
    this.pingTimer = null;
    this.reconnectTries = 0;
    this.reconnectTimer = null;
    this._closedOnce = false;
  }

  Net.prototype.isHost = function () { return !!(this.connected && this.hostId && this.hostId === this.uid); };
  Net.prototype.peerCount = function () { return Object.keys(this.peers).length; };
  Net.prototype.message = function () { return this.me.name; };

  Net.prototype.join = function (code, me, handlers) {
    this.leave(true);
    this.code = String(code);
    this.topic = TOPIC_PREFIX + this.code;
    this.me = {
      name: (me && me.name) ? String(me.name).slice(0, 20) : '@셰프',
      color: (me && me.color != null) ? (me.color | 0) : CHEF_COLORS[Math.floor(Math.random() * CHEF_COLORS.length)]
    };
    this.h = handlers || {};
    this.manualClose = false;
    this.reconnectTries = 0;
    this.hostId = null;
    this.hostResolved = false;
    this._hostGraceUntil = 0;
    this._aloneHost = false;
    this.peers = {};
    this.joined = false;
    this._closedOnce = false;
    this._open();
  };

  Net.prototype._open = function () {
    var self = this;
    if (this.manualClose) return;
    try { if (this.ws) { this.ws.onclose = null; this.ws.onerror = null; this.ws.onmessage = null; try { this.ws.close(); } catch (e) {} } } catch (e) {}
    var ws;
    try { ws = new WebSocket(WS_URL); } catch (e) { self._fail('연결을 만들지 못했어요'); return; }
    this.ws = ws;
    var opened = false;
    ws.onopen = function () {
      opened = true;
      self.reconnectTries = 0;
      self.connected = true;
      self._sendJoin();
    };
    ws.onmessage = function (ev) {
      var m = null;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m) self._onMessage(m);
    };
    ws.onerror = function () { /* onclose 가 뒤따름 */ };
    ws.onclose = function () {
      if (self.ws !== ws) return;
      self.connected = false;
      self.joined = false;
      self._stopTimers();
      if (self.manualClose) return;
      if (!self._closedOnce) { self._closedOnce = true; if (self.h.onError) { try { self.h.onError('연결이 끊겼어요 — 다시 연결하는 중…'); } catch (e) {} } }
      self._scheduleReconnect();
    };
    setTimeout(function () {
      if (!opened && self.ws === ws && !self.manualClose) {
        try { ws.close(); } catch (e) {}
      }
    }, 9000);
  };

  Net.prototype._scheduleReconnect = function () {
    var self = this;
    if (this.manualClose || this.reconnectTimer) return;
    var delay = Math.min(8000, 1200 * Math.pow(1.6, this.reconnectTries));
    this.reconnectTries++;
    this.reconnectTimer = setTimeout(function () {
      self.reconnectTimer = null;
      if (!self.manualClose) self._open();
    }, delay);
  };

  Net.prototype._fail = function (msg) {
    if (this.h.onError) { try { this.h.onError(msg); } catch (e) {} }
  };

  Net.prototype._send = function (obj) {
    if (!this.ws || this.ws.readyState !== 1 || !this.joined) return false;
    try { this.ws.send(JSON.stringify(obj)); return true; } catch (e) { return false; }
  };

  Net.prototype._sendJoin = function () {
    var self = this;
    this.joinRef = String(++this.ref);
    var msg = {
      topic: this.topic, event: 'phx_join', ref: this.joinRef, join_ref: this.joinRef,
      payload: {
        config: { broadcast: { ack: false, self: false }, presence: { key: self.uid }, postgres_changes: [] },
        access_token: PUB_KEY
      }
    };
    try { this.ws.send(JSON.stringify(msg)); } catch (e) {}
  };

  Net.prototype._onMessage = function (m) {
    var ev = m.event, p = m.payload;
    if (ev === 'phx_reply') {
      if (m.ref === this.joinRef && p && p.status === 'ok') {
        this.joined = true;
        this._trackPresence();
        this._startTimers();
        this._broadcastMsg({
          k: 'hello', from: this.uid, name: this.me.name, color: this.me.color, host: this.hostId
        });
        if (this.h.onJoined) { try { this.h.onJoined(); } catch (e) {} }
      } else if (m.ref === this.joinRef && p && p.status !== 'ok') {
        this._fail('방에 들어가지 못했어요. 잠시 뒤 다시 시도해 주세요');
      }
      return;
    }
    if (ev === 'presence_state') { this._onPresenceState(p || {}); return; }
    if (ev === 'presence_diff') { this._onPresenceDiff(p || {}); return; }
    if (ev === 'broadcast') {
      var inner = p && (p.payload != null ? p.payload : p);
      if (inner && typeof inner === 'object') this._onGameMessage(inner);
      return;
    }
    if (ev === 'system') { return; }
  };

  Net.prototype._trackPresence = function () {
    this._send({
      topic: this.topic, event: 'presence', ref: String(++this.ref), join_ref: this.joinRef,
      payload: { type: 'presence', event: 'track', payload: { uid: this.uid, name: this.me.name, color: this.me.color, host: this.hostId } }
    });
  };
  /* 후보 방장 고르기: 다른 사람이 인정한(host 메타) 방장 우선, 없으면 uid 최솟값 */
  Net.prototype._pickHost = function () {
    var uids = Object.keys(this.peers);
    if (!uids.length) return null;
    var votes = {};
    for (var i = 0; i < uids.length; i++) {
      var hp = this.peers[uids[i]].host;
      if (hp && this.peers[hp]) votes[hp] = (votes[hp] || 0) + 1;
    }
    var best = null, bestN = 0;
    Object.keys(votes).forEach(function (k) { if (votes[k] > bestN) { best = k; bestN = votes[k]; } });
    if (best) return best;
    return uids.slice().sort()[0];
  };

  Net.prototype._onPresenceState = function (state) {
    this.peers = {};
    var keys = Object.keys(state || {});
    for (var i = 0; i < keys.length; i++) {
      var metas = state[keys[i]] && state[keys[i]].metas;
      if (!metas || !metas.length) continue;
      var meta = metas[metas.length - 1];
      var uid = meta.uid || keys[i];
      this.peers[uid] = { uid: uid, name: meta.name || '@셰프', color: meta.color != null ? meta.color : CHEF_COLORS[0], host: meta.host || null, lastSeen: Date.now() };
    }
    var uids = Object.keys(this.peers);
    var recentHost = this.hostId && this.hostId !== this.uid && this.lastHostSeen && (Date.now() - this.lastHostSeen < 5000);
    if (this.hostId && (this.peers[this.hostId] || recentHost)) {
      // 이미 아는 방장(또는 방금 상태를 보내온 방장)은 presence_state 스냅샷이 늦어도 그대로 둔다
      this.hostResolved = true;
      if (uids.length > 1) this._aloneHost = false;
    } else if (!this.hostId || !this.peers[this.hostId]) {
      var candidate = this._pickHost();
      if (!candidate) {
        // 눈에 보이는 사람이 아무도 없음 → 유예 중
        this._hostGraceUntil = Date.now() + GRACE_MS;
      } else if (candidate === this.uid) {
        // 내가 후보여도 바로 자칭하지 않는다: 이미 방장이 상태를 보내고 있을 수 있으니 잠깐 기다린다
        this.hostId = null;
        this.hostResolved = false;
        this._hostGraceUntil = Date.now() + GRACE_MS;
      } else {
        this.hostResolved = true;
        this._hostGraceUntil = 0;
        this._setHost(candidate);
      }
    } else {
      this.hostResolved = true;
    }
    this._emitPeers();
  };

  Net.prototype._onPresenceDiff = function (diff) {
    var joins = diff.joins || {}, leaves = diff.leaves || {};
    var self = this;
    var hostLeft = false;
    Object.keys(leaves).forEach(function (k) {
      if (self.peers[k]) { if (self.hostId === k) hostLeft = true; delete self.peers[k]; }
      // presence key 와 uid 가 다른 경우 대비
      Object.keys(self.peers).forEach(function (u) { if (u === k) { if (self.hostId === u) hostLeft = true; delete self.peers[u]; } });
    });
    this._log('pdiff -' + Object.keys(leaves).join(',') + ' +' + Object.keys(joins).join(','));
    Object.keys(joins).forEach(function (k) {
      var metas = joins[k] && joins[k].metas;
      if (!metas || !metas.length) return;
      var meta = metas[metas.length - 1];
      var uid = meta.uid || k;
      self.peers[uid] = { uid: uid, name: meta.name || '@셰프', color: meta.color != null ? meta.color : CHEF_COLORS[0], host: meta.host || null, lastSeen: Date.now() };
    });
    if (!this.hostId) {
      // 유예 중: 다른 사람이 나타나면 — 그 사람이 방장 후보면 바로 따르고, 내가 후보면 상태가 오기를 조금 더 기다린다
      var uids0 = Object.keys(this.peers);
      if (uids0.length > 1) {
        var cand = this._pickHost();
        if (cand && cand !== this.uid) {
          this.hostResolved = true; this._hostGraceUntil = 0;
          this._setHost(cand);
        } else if (!this._hostGraceUntil) {
          this._hostGraceUntil = Date.now() + GRACE_MS;
        }
      }
      if (Object.keys(this.peers).length > 1) this._aloneHost = false;
    } else if ((hostLeft || !this.peers[this.hostId]) && this.hostResolved) {
      var uids = Object.keys(this.peers);
      var newHost = uids.length ? uids.slice().sort()[0] : this.uid;
      if (newHost === this.uid && uids.length <= 1) {
        // 내 목록에 남은 사람이 나뿐 — 다른 사람이 아직 목록에 없을 수 있으니 잠깐 기다리며 방장을 다시 정한다
        this._enterGrace(this.hostId);
      } else if (newHost !== this.hostId) this._setHost(newHost);
    }
    this._emitPeers();
  };

  Net.prototype._enterGrace = function (oldHost) {
    this._log('enterGrace old=' + oldHost + ' peers=' + Object.keys(this.peers).join(','));
    this.hostId = null;
    this.hostResolved = false;
    this._hostGraceUntil = Date.now() + GRACE_MS;
    this.lastHostSeen = Date.now();
    this._aloneHost = false;
    this._emitPeers();
    if (this.h.onHostChange) { try { this.h.onHostChange(null, oldHost || null, false); } catch (e) {} }
  };

  Net.prototype._setHost = function (newHost) {
    var old = this.hostId;
    if (newHost === old) return;
    this._log('setHost ' + old + '->' + newHost + (newHost === this.uid ? ' (ME)' : ''));
    this.hostId = newHost;
    // 새 방장이 처음을 보내올 시간을 준다 (0 으로 두면 다음 _checkHost(600ms)에서 곧바로 '침묵'으로 오인해 자칭 승계함)
    this.lastHostSeen = Date.now();
    // 새 방장은 presence 에 '내가 방장'이라고 알려 둔다 (untrack 없이 track 만 추가 — 나갔다고 보이지 않게)
    // → 나중에 들어오는 사람이 투표로 방장을 바로 찾을 수 있다
    if (newHost === this.uid) this._trackPresence();
    // 주의: presence 를 untrack/재추적하지 않는다 — 잠깐 사라진 것처럼 보여 다른 사람의 방장 승계를 유발한다
    this._emitPeers();
    if (this.h.onHostChange) { try { this.h.onHostChange(newHost, old, newHost === this.uid); } catch (e) {} }
  };
  Net.prototype._log = function (s) {
    this.debugLog = this.debugLog || [];
    this.debugLog.push(Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) % 100000) + ' ' + s);
    if (this.debugLog.length > 60) this.debugLog.shift();
  };
  Net.prototype._yieldTo = function (from) {
    // 다른 방장에게 양보: 내가 혼자라서 방장이 됐거나, 상대가 더 작은 uid 일 때
    this._log('yield ' + this.hostId + '->' + from);
    this.hostResolved = true; this._hostGraceUntil = 0; this._aloneHost = false;
    this._setHost(from);
  };

  Net.prototype._emitPeers = function () {
    if (!this.h.onPeers) return;
    var list = [];
    var self = this;
    Object.keys(this.peers).forEach(function (u) {
      var p = self.peers[u];
      list.push({ uid: p.uid, name: p.name, color: p.color, host: p.uid === self.hostId, me: p.uid === self.uid });
    });
    list.sort(function (a, b) { return (a.host ? 0 : 1) - (b.host ? 0 : 1) || (a.uid < b.uid ? -1 : 1); });
    try { this.h.onPeers(list); } catch (e) {}
  };

  Net.prototype._broadcastMsg = function (msg) {
    if (!this.topic) return false;
    return this._send({
      topic: this.topic, event: 'broadcast', ref: String(++this.ref), join_ref: this.joinRef,
      payload: { type: 'broadcast', event: 'm', payload: msg }
    });
  };

  Net.prototype._onGameMessage = function (msg) {
    if (!msg || !msg.k) return;
    var from = msg.from;
    // presence_diff 가 어쩌다 빠져도, 실제 메시지가 오면 그 사람을 피어로 다시 채워 넣는다 (자기 회복)
    if (from && from !== this.uid) {
      var pp = this.peers[from];
      if (pp) { pp.lastSeen = Date.now(); if (msg.name) pp.name = msg.name; if (msg.color != null) pp.color = msg.color; }
      else if (msg.k === 'hello' || msg.k === 'pose' || msg.k === 'state' || msg.k === 'take' || msg.k === 'ping') {
        this.peers[from] = { uid: from, name: msg.name || '@셰프', color: msg.color != null ? msg.color : CHEF_COLORS[0], host: null, lastSeen: Date.now() };
        this._emitPeers();
      }
    }
    if (this.hostId && from === this.hostId) this.lastHostSeen = Date.now();
    if (msg.k === 'state') {
      if (from && !this.hostId) {
        // 유예 중에 방장을 찾았다 → 그 사람 상태를 바로 받아들인다
        if (this.peers[from] || from !== this.uid) {
          this.hostResolved = true; this._hostGraceUntil = 0;
          this._setHost(from);
        }
      }
      if (from !== this.hostId) {
        if (from !== this.uid && this.hostId === this.uid && this.peers[from] && (from < this.uid || this._aloneHost)) {
          // 내가 방장인데 다른 방장(더 작은 uid 또는 내가 혼자라서 자칭한 경우)이 상태를 보내옴 → 양보하고 따른다
          this._yieldTo(from);
        } else if (!this.peers[this.hostId] && this.peers[from] && from !== this.uid) {
          this._setHost(from);
        } else return; // 내가 방장인데 남이 보낸 상태는 무시 (쿠데타 방지)
      }
      this.lastHostSeen = Date.now();
      if (this.h.onState) { try { this.h.onState(msg.snap, msg); } catch (e) {} }
      return;
    }
    if (msg.k === 'take') {
      // 다른 후보가 방장을 승계 (방장이 침묵하거나, 지금 방장이 내가 아니고 후보가 더 작을 때)
      if (from && from !== this.hostId && this.peers[from] && (!this.peers[this.hostId] || from < this.hostId || Date.now() - this.lastHostSeen > HOST_TAKE_MS)) {
        this.hostResolved = true; this._hostGraceUntil = 0;
        this._setHost(from);
      }
      return;
    }
    if (msg.k === 'ping') {
      // 살아 있음 알림. 상대가 '자기가 방장'이라고 하면(또는 내가 아직 방장을 모르면) 후보로 삼는다
      if (from && from !== this.uid) {
        if (!this.hostId) { if (msg.host === from) { this.hostResolved = true; this._hostGraceUntil = 0; this._setHost(from); } }
        else if (msg.host === from && from !== this.hostId && this.peers[from] && this.hostId === this.uid && (from < this.uid || this._aloneHost)) {
          this._yieldTo(from);
        }
      }
      return;
    }
    if (msg.k === 'hello') {
      if (from && this.peers[from]) { this.peers[from].name = msg.name || this.peers[from].name; this.peers[from].color = msg.color != null ? msg.color : this.peers[from].color; }
      if (this.isHost()) {
        // 새로 온 사람에게 최신 상태를 바로 보내 달라고 게임에 알림
        if (this.h.onNeedState) { try { this.h.onNeedState(from); } catch (e) {} }
      }
      this._emitPeers();
      return;
    }
    if (msg.k === 'bye') {
      if (from && this.peers[from]) {
        var wasHost = this.hostId === from;
        delete this.peers[from];
        if (wasHost) {
          var uids = Object.keys(this.peers);
          var nh = uids.length ? uids.slice().sort()[0] : this.uid;
          if (nh === this.uid && uids.length <= 1) this._enterGrace(from);
          else this._setHost(nh);
        }
        this._emitPeers();
      }
      return;
    }
    if (msg.k === 'pose') {
      if (this.h.onPose) { try { this.h.onPose(msg); } catch (e) {} }
      return;
    }
    if (msg.k === 'intent') {
      if (this.isHost() && this.h.onIntent) { try { this.h.onIntent(from, msg.it || {}); } catch (e) {} }
      return;
    }
    if (msg.k === 'fx') {
      if (this.h.onFx) { try { this.h.onFx(msg); } catch (e) {} }
    }
  };

  Net.prototype.sendState = function (snap) {
    return this._broadcastMsg({ k: 'state', from: this.uid, snap: snap });
  };
  Net.prototype.sendPose = function (pose) {
    pose = pose || {};
    pose.k = 'pose'; pose.from = this.uid; pose.name = this.me.name; pose.color = this.me.color;
    return this._broadcastMsg(pose);
  };
  Net.prototype.sendIntent = function (it) {
    return this._broadcastMsg({ k: 'intent', from: this.uid, it: it || {} });
  };
  Net.prototype.sendTake = function () {
    return this._broadcastMsg({ k: 'take', from: this.uid });
  };
  Net.prototype.sendFx = function (fx) {
    fx = fx || {}; fx.k = 'fx'; fx.from = this.uid;
    return this._broadcastMsg(fx);
  };
  Net.prototype.sendBye = function () {
    this._broadcastMsg({ k: 'bye', from: this.uid });
  };
  Net.prototype.updateMe = function (me) {
    if (me && me.name) this.me.name = String(me.name).slice(0, 20);
    if (me && me.color != null) this.me.color = me.color | 0;
    if (!this.joined) return;
    this._trackPresence(); // untrack 없이 새 메타만 추가 (주변에 '나갔다'고 보이지 않게)
    this._broadcastMsg({ k: 'hello', from: this.uid, name: this.me.name, color: this.me.color, host: this.hostId });
  };

  Net.prototype._startTimers = function () {
    var self = this;
    this._stopTimers();
    this.hbTimer = setInterval(function () {
      self._send({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(++self.ref), join_ref: null });
    }, HEARTBEAT_MS);
    this.pingTimer = setInterval(function () {
      if (!self.joined) return;
      self._broadcastMsg({ k: 'ping', from: self.uid, name: self.me.name, color: self.me.color, host: self.hostId });
    }, PING_MS);
    this.checkTimer = setInterval(function () { self._checkHost(); }, 600);
  };
  Net.prototype._stopTimers = function () {
    if (this.hbTimer) { clearInterval(this.hbTimer); this.hbTimer = null; }
    if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
    if (this.checkTimer) { clearInterval(this.checkTimer); this.checkTimer = null; }
  };

  Net.prototype._checkHost = function () {
    if (!this.joined || this.manualClose) return;
    if (!this.connected) return;
    var now = Date.now();
    // 오래 조용한 피어 정리 (presence 유실·비정상 종료 대비)
    var self = this, reaped = false;
    Object.keys(this.peers).forEach(function (u) {
      if (u === self.uid) return;
      var p = self.peers[u];
      if (p && p.lastSeen && (now - p.lastSeen > 8000)) { self._log('reap ' + u); delete self.peers[u]; reaped = true; }
    });
    if (reaped) {
      if (this.hostId && !this.peers[this.hostId]) {
        var rest = Object.keys(this.peers);
        var nh = rest.length ? rest.slice().sort()[0] : this.uid;
        if (this.hostResolved) this._setHost(nh);
      }
      this._emitPeers();
    }
    if (!this.hostId) {
      // 유예 끝: 정말 혼자면 내가 방장
      if (this._hostGraceUntil && now >= this._hostGraceUntil) {
        this._hostGraceUntil = 0;
        var cand = this._pickHost();
        this._log('graceEnd cand=' + cand + ' peers=' + Object.keys(this.peers).join(','));
        if (cand) {
          this.hostResolved = true;
          if (cand === this.uid) this._aloneHost = (Object.keys(this.peers).length <= 1);
          if (cand === this.hostId) { this.lastHostSeen = now; }
          else this._setHost(cand);
        }
      }
      return;
    }
    if (this.hostId === this.uid) return;
    if (!this.hostResolved) return;
    if (now - this.lastHostSeen < HOST_SILENT_MS) return;
    // 방장이 침묵 → 남은 사람 중 uid 최소 후보가 승계
    var myId = this.uid, curHost = this.hostId;
    var others = Object.keys(this.peers).filter(function (u) { return u !== curHost; }).sort();
    if (!others.length || others[0] !== myId) return;
    var old = curHost;
    this._log('takeover ' + curHost + '->' + myId + ' (silent)');
    this.hostId = myId;
    this.lastHostSeen = now;
    this._aloneHost = false;
    this._trackPresence();
    this.sendTake();
    this._emitPeers();
    if (this.h.onHostChange) { try { this.h.onHostChange(this.uid, old, true); } catch (e) {} }
  };

  Net.prototype.leave = function (silent) {
    this.manualClose = true;
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    this._stopTimers();
    if (!silent && this.ws && this.ws.readyState === 1 && this.joined) {
      try {
        this.sendBye();
        this._send({ topic: this.topic, event: 'phx_leave', ref: String(++this.ref), join_ref: this.joinRef, payload: {} });
      } catch (e) {}
    }
    try { if (this.ws) { this.ws.onclose = null; this.ws.onmessage = null; this.ws.onerror = null; this.ws.close(); } } catch (e) {}
    this.ws = null;
    this.connected = false;
    this.joined = false;
    this.peers = {};
    this.hostId = null;
    this.hostResolved = false;
    this._hostGraceUntil = 0;
    this._aloneHost = false;
    this.code = null;
    this.topic = null;
  };

  window.LSKNET = {
    create: function () { return new Net(); },
    WS_URL: WS_URL,
    CHEF_COLORS: CHEF_COLORS
  };
})();
