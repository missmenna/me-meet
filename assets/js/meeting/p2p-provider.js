/* ME MEET — P2P meeting provider (WebRTC mesh).
 * Signaling: PeerJS over its free public broker (data only; media never touches a server).
 * Implements the MeetingProvider contract from adapter.js, so an SFU provider
 * can replace it later without touching the UI. */
(function (global) {
  'use strict';

  var ME = global.ME_MEET;
  if (!ME) throw new Error('adapter.js must load before p2p-provider.js');

  var ICE = {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:global.stun.twilio.com:3478' }
    ]
  };

  var PREFIX = 'memmet-';
  var MAX_PEERS = 6; // mesh ceiling, documented in ARCHITECTURE.md

  function cleanCode(code) {
    return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
  }

  function randomId(n) {
    var chars = 'abcdefghijkmnpqrstuvwxyz23456789';
    var out = '';
    for (var i = 0; i < (n || 6); i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  }

  function P2PProvider(opts) {
    ME.BaseProvider.call(this, opts);
    this.code = null;
    this.isHost = false;
    this.peer = null;
    this.localStream = null;
    this.cameraTrack = null;
    this.micTrack = null;
    this.screenStream = null;
    this.calls = {};      // peerId -> MediaConnection
    this.conns = {};      // peerId -> DataConnection
    this.names = {};      // peerId -> display name
    this.remoteStreams = {}; // peerId -> MediaStream
    this.micOn = true;
    this.camOn = true;
    this.noiseLevel = 1;
    this.noiseEngine = 'gtcrn';
    this.role = 'host';
    this.roles = {};
  }
  P2PProvider.prototype = Object.create(ME.BaseProvider.prototype);
  P2PProvider.prototype.constructor = P2PProvider;

  P2PProvider.prototype.hostId = function () { return PREFIX + this.code; };
  P2PProvider.prototype.peerCount = function () { return Object.keys(this.remoteStreams).length + 1; };

  /* ---------- media ---------- */
  P2PProvider.prototype._getLocalMedia = function () {
    var self = this;
    if (!global.navigator || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return Promise.reject(new Error('المتصفح ده مش بيدعم الكاميرا والمايك (لازم HTTPS أو localhost)'));
    }
    return navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
      audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false }
    }).catch(function () {
      // camera may be missing/busy — fall back to audio only
      return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false } });
    }).then(function (stream) {
      self.rawStream = stream;
      self.cameraTrack = stream.getVideoTracks()[0] || null;
      self.micTrack = stream.getAudioTracks()[0] || null;
      return self._applyNoise(stream);
    }).then(function (stream) {
      self.localStream = stream;
      self.emit('local-stream', { stream: stream, kind: 'camera' });
      return stream;
    });
  };

  /* عزل الضوضاء: وحدة مستقلة (noise/) بتشتغل على مايك الهوست قبل الإرسال.
     لو الوحدة مش محمّلة أو فشلت، الصوت يعدي زي ما هو والاجتماع يفضل شغال. */
  P2PProvider.prototype._applyNoise = function (stream) {
    var self = this;
    var audio = stream.getAudioTracks()[0];
    if (!audio) return Promise.resolve(stream);
    var base = new URL('noise/', document.baseURI).href;
    var lvl = typeof self.noiseLevel === 'number' ? self.noiseLevel : 1;
    var engine = self.noiseEngine || 'gtcrn';
    // GTCRN هو الافتراضي، وRNNoise احتياطي لو GTCRN فشل أو المستخدم اختاره
    function tryGtcrn() {
      return import(new URL('gtcrn-suppressor.js', document.baseURI).href).then(function (mod) {
        var NS = mod.GtcrnSuppressor || mod.default;
        if (!NS) throw new Error('gtcrn module missing');
        return NS.attach(stream, { workletUrl: new URL('gtcrn-worklet.js', document.baseURI).href, wasmUrl: new URL('gtcrn.wasm', document.baseURI).href, level: lvl })
          .then(function (ns) { ns.engineName = 'gtcrn'; return ns; });
      });
    }
    function tryRnnoise() {
      return import(base + 'rnnoise/me-meet-noise.js').then(function (mod) {
        var NS = mod.NoiseSuppressor || mod.default;
        if (!NS) throw new Error('rnnoise module missing');
        return NS.attach(stream, { workletUrl: base + 'rnnoise/noise-suppressor.worklet.js', wasmUrl: new URL('rnnoise.wasm', document.baseURI).href, level: lvl })
          .then(function (ns) { ns.engineName = 'rnnoise'; return ns; });
      });
    }
    return (engine === 'rnnoise' ? tryRnnoise().catch(tryGtcrn) : tryGtcrn().catch(function (e) {
      self.emit('noise-engine-fallback', { from: 'gtcrn', to: 'rnnoise', message: String(e && e.message || e) });
      return tryRnnoise();
    })).then(function (ns) {
      // حماية الصوت: لو المعالجة رجّعت سكوت والدخل فيه صوت، نرجع للمايك الخام
      return self._verifyNoise(stream, ns).then(function (ok) {
        if (!ok) {
          try { ns.destroy(); } catch (e) {}
          self.emit('noise-failed', { message: 'المعالجة رجّعت صوت ساكت — رجعنا للمايك الخام' });
          return null;
        }
        return ns;
      });
    }).then(function (ns) {
      if (!ns) return stream;
      self.noise = ns;
      var mixed = new MediaStream();
      stream.getVideoTracks().forEach(function (t) { mixed.addTrack(t); });
      ns.stream.getAudioTracks().forEach(function (t) { mixed.addTrack(t); });
      self.micTrack = mixed.getAudioTracks()[0] || null;
      self.emit('noise-ready', { level: ns.level !== undefined ? ns.level : self.noiseLevel, engine: ns.engineName || 'gtcrn' });
      return mixed;
    }).catch(function (err) {
      self.emit('noise-failed', { message: String(err && err.message || err) });
      return stream;
    });
  };

  P2PProvider.prototype._verifyNoise = function (rawStream, ns) {
    var rawAudio = rawStream.getAudioTracks()[0];
    if (!rawAudio || !ns || !ns.stream) return Promise.resolve(false);
    var Ctx = global.AudioContext || global.webkitAudioContext;
    if (!Ctx) return Promise.resolve(true);
    var ctx = new Ctx();
    function level(stream) {
      return new Promise(function (resolve) {
        var src = ctx.createMediaStreamSource(stream);
        var an = ctx.createAnalyser(); an.fftSize = 2048;
        src.connect(an);
        var buf = new Float32Array(2048), best = 0, n = 0;
        var iv = setInterval(function () {
          an.getFloatTimeDomainData(buf);
          var q = 0; for (var i = 0; i < buf.length; i++) q += buf[i] * buf[i];
          best = Math.max(best, Math.sqrt(q / buf.length));
          if (++n >= 10) { clearInterval(iv); try { src.disconnect(); } catch (e) {} resolve(best); }
        }, 45);
      });
    }
    return Promise.all([level(rawStream), level(ns.stream)]).then(function (r) {
      try { ctx.close(); } catch (e) {}
      var rawLevel = r[0], outLevel = r[1];
      if (rawLevel < 0.002) return true;          // مفيش صوت في الأصل — مفيش حكم
      return outLevel > Math.min(0.0015, rawLevel * 0.05);
    }).catch(function () { try { ctx.close(); } catch (e) {} return true; });
  };

  P2PProvider.prototype.setNoiseLevel = function (level) {
    if (level === 'off') {
      if (this.noise && this.noise.setEnabled) this.noise.setEnabled(false);
      return 'off';
    }
    if (this.noise && this.noise.setEnabled) this.noise.setEnabled(true);
    if (this.noise && this.noise.setLevel) this.noise.setLevel(level);
    this.noiseLevel = level;
    return level;
  };

  P2PProvider.prototype._outboundStream = function () {
    return this.screenStream || this.localStream;
  };

  /* ---------- signaling ---------- */
  P2PProvider.prototype.join = function (options) {
    var self = this;
    options = options || {};
    this.code = cleanCode(options.code) || 'ROOM' + randomId(4).toUpperCase();
    this.name = options.name || this.name;
    if (options.role) this.role = options.role;

    return this._getLocalMedia().then(function () {
      return self._connectSignaling();
    }).then(function () {
      self.emit('state', { state: 'joined', code: self.code, isHost: self.isHost, selfId: self.peer.id });
      return { code: self.code, isHost: self.isHost, selfId: self.peer.id };
    });
  };

  P2PProvider.prototype._connectSignaling = function () {
    var self = this;
    return new Promise(function (resolve, reject) {
      var settled = false;
      // Try to claim the host id; if taken, come back as a guest.
      var peer = new global.Peer(self.hostId(), { debug: 1, config: ICE });

      function fail(err) {
        if (settled) return;
        settled = true;
        reject(err instanceof Error ? err : new Error(String(err && err.type || err)));
      }

      peer.on('open', function () {
        self.isHost = true;
        self.peer = peer;
        self._wirePeer(peer);
        if (!settled) { settled = true; resolve(); }
      });

      peer.on('error', function (err) {
        if (err && err.type === 'unavailable-id' && !self.peer) {
          peer.destroy();
          self._joinAsGuest().then(function () {
            if (!settled) { settled = true; resolve(); }
          }).catch(fail);
          return;
        }
        if (!settled) return fail(err);
        self.emit('error', err);
      });
    });
  };

  P2PProvider.prototype._joinAsGuest = function () {
    var self = this;
    return new Promise(function (resolve, reject) {
      var id = PREFIX + self.code + '-' + randomId(6);
      var peer = new global.Peer(id, { debug: 1, config: ICE });
      peer.on('open', function () {
        self.peer = peer;
        self._wirePeer(peer);
        var conn = peer.connect(self.hostId(), { reliable: true, metadata: { name: self.name } });
        conn.on('open', function () {
          // لازم _bindConn مش مجرد تخزين: هي اللي بتربط مستقبِل الرسائل
          // (من غيرها الضيف بيبعت ومش بيستقبل شات ولا سبورة ولا كتم)
          self._bindConn(conn);
          self.conns[self.hostId()] = conn;
          conn.send({ t: 'hello', name: self.name, id: peer.id, role: self.role });
          resolve();
        });
        conn.on('error', reject);
      });
      peer.on('error', function (err) {
        if (err && err.type === 'peer-unavailable') {
          self.emit('error', new Error('الغرفة دي مش موجودة — اتأكد من الكود'));
        } else {
          self.emit('error', err);
        }
        reject(err);
      });
    });
  };

  P2PProvider.prototype._wirePeer = function (peer) {
    var self = this;

    peer.on('call', function (call) {
      call.answer(self._outboundStream());
      self._bindCall(call);
    });

    peer.on('connection', function (conn) {
      self._bindConn(conn);
    });

    peer.on('disconnected', function () {
      try { peer.reconnect(); } catch (e) {}
    });
  };

  P2PProvider.prototype._bindConn = function (conn) {
    var self = this;
    var id = conn.peer;
    this.conns[id] = conn;

    conn.on('open', function () {
      if (self.isHost) {
        self.names[id] = (conn.metadata && conn.metadata.name) || self.names[id] || 'Guest';
        self._broadcastPeers();
        self._callPeer(id);
      }
    });

    conn.on('data', function (msg) { self._onData(id, msg); });

    conn.on('close', function () {
      delete self.conns[id];
      self._dropPeer(id);
    });

    conn.on('error', function () { self._dropPeer(id); });
  };

  P2PProvider.prototype._onData = function (fromId, msg) {
    if (!msg || !msg.t) return;
    var self = this;
    if (msg.t === 'hello') {
      this.names[fromId] = msg.name || 'Guest';
      this.roles[fromId] = msg.role || 'student';
      this.emit('peer-role', { peerId: fromId, role: this.roles[fromId] });
      if (this.isHost) {
        this._broadcastPeers();
        this._callPeer(fromId);
      }
    } else if (msg.t === 'peers') {
      (msg.ids || []).forEach(function (id) {
        if (id === self.peer.id || self.calls[id]) return;
        // deterministic initiator: only the lexicographically larger id dials
        if (String(self.peer.id) > String(id)) self._callPeer(id);
      });
    } else if (msg.t === 'chat') {
      this.emit('chat', { from: fromId, name: this.names[fromId] || 'Guest', text: String(msg.text || '').slice(0, 2000), at: Date.now() });
    } else if (msg.t === 'mute') {
      this.emit('peer-muted', { peerId: fromId, mic: !!msg.mic, camera: !!msg.camera });
    } else if (msg.t === 'host-mute') {
      this.emit('host-mute', { peerId: fromId, mic: !!msg.mic });
    } else if (msg.t === 'channel') {
      var ch = String(msg.ch || '');
      if (!ch) return;
      this.emit(ch, msg.payload);
      this.emit('channel:' + ch, msg.payload);
    } else if (msg.t === 'bye') {
      this._dropPeer(fromId);
    }
  };

  P2PProvider.prototype._broadcastPeers = function () {
    if (!this.isHost) return;
    var ids = [this.peer.id].concat(Object.keys(this.conns));
    var payload = { t: 'peers', ids: ids, names: this.names };
    var self = this;
    Object.keys(this.conns).forEach(function (id) {
      try { self.conns[id].send(payload); } catch (e) {}
    });
  };

  P2PProvider.prototype._callPeer = function (id) {
    var self = this;
    if (!id || id === this.peer.id || this.calls[id]) return;
    if (this.peerCount() > MAX_PEERS) {
      this.emit('error', new Error('الغرفة وصلت للحد الأقصى (' + MAX_PEERS + ' مشاركين) في وضع P2P'));
      return;
    }
    var call = this.peer.call(id, this._outboundStream());
    if (!call) return;
    this.calls[id] = call;
    this._bindCall(call);
  };

  P2PProvider.prototype._bindCall = function (call) {
    var self = this;
    var id = call.peer;
    this.calls[id] = call;
    call.on('stream', function (stream) {
      if (self.screenStream) self._tuneScreenSenders();
      self.remoteStreams[id] = stream;
      self.emit('remote-stream', { peerId: id, name: self.names[id] || 'Guest', stream: stream });
      self.emit('peers-changed', { count: self.peerCount() });
    });
    call.on('close', function () { self._dropPeer(id); });
    call.on('error', function () { self._dropPeer(id); });
  };

  P2PProvider.prototype._dropPeer = function (id) {
    var had = !!this.remoteStreams[id];
    if (this.calls[id]) { try { this.calls[id].close(); } catch (e) {} delete this.calls[id]; }
    if (this.conns[id]) { try { this.conns[id].close(); } catch (e) {} delete this.conns[id]; }
    delete this.remoteStreams[id];
    if (had) {
      this.emit('peer-left', { peerId: id });
      this.emit('peers-changed', { count: this.peerCount() });
      if (this.isHost) this._broadcastPeers();
    }
  };

  /* ---------- controls ---------- */
  P2PProvider.prototype.setMicEnabled = function (on) {
    this.micOn = !!on;
    if (this.micTrack) this.micTrack.enabled = this.micOn;
    this._broadcast({ t: 'mute', mic: this.micOn, camera: this.camOn });
    return this.micOn;
  };

  P2PProvider.prototype.setCameraEnabled = function (on) {
    this.camOn = !!on;
    if (this.cameraTrack) this.cameraTrack.enabled = this.camOn;
    this._broadcast({ t: 'mute', mic: this.micOn, camera: this.camOn });
    return this.camOn;
  };

  P2PProvider.prototype.startScreenShare = function () {
    var self = this;
    // المصدر قابل للتبديل: متصفح (getDisplayMedia) أو تطبيق أندرويد (MediaProjection عبر الجسر)
    var cap = global.MeetingCapture;
    var prefer = global.ME_MEET_CAPTURE || 'auto';
    if (cap) {
      return cap.getStream({ audio: true, prefer: prefer }).catch(function (err) {
        if (err && (err.name === 'NotAllowedError' || err.name === 'AbortError')) throw err;
        if (err && err.message === 'no_screen_source') {
          throw new Error('مشاركة الشاشة مش مدعومة على المتصفح ده — على أندرويد محتاجة تطبيق ME MEET');
        }
        throw err;
      }).then(function (stream) { return self._applyScreenStream(stream); });
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      return Promise.reject(new Error('مشاركة الشاشة مش مدعومة على المتصفح/الجهاز ده'));
    }
    return navigator.mediaDevices.getDisplayMedia({ video: true, audio: true }).then(function (stream) {
      self.screenStream = stream;
      var track = stream.getVideoTracks()[0];
      track.addEventListener('ended', function () { self.stopScreenShare(); });
      return self._replaceVideoTrack(track).then(function () {
        self.emit('local-stream', { stream: stream, kind: 'screen' });
        return stream;
      });
    });
  };

  P2PProvider.prototype._applyScreenStream = function (stream) {
    var self = this;
    this.screenStream = stream;
    this.screenSource = stream.__meMeetSource || 'browser';
    var track = stream.getVideoTracks()[0];
    track.addEventListener('ended', function () { self.stopScreenShare(); });
    return self._replaceVideoTrack(track).then(function () {
      self.emit('local-stream', { stream: stream, kind: 'screen', source: self.screenSource });
      return stream;
    });
  };

  P2PProvider.prototype.stopScreenShare = function () {
    var self = this;
    if (this.screenStream) {
      this.screenStream.getTracks().forEach(function (t) { t.stop(); });
      this.screenStream = null;
    }
    var cam = this.cameraTrack;
    return this._replaceVideoTrack(cam).then(function () {
      if (self.localStream) self.emit('local-stream', { stream: self.localStream, kind: 'camera' });
    });
  };

  /* ضبط جودة مشاركة الشاشة على كل المرسلين: دقة كاملة + بِتْريت أعلى */
  P2PProvider.prototype._tuneScreenSenders = function () {
    var self = this;
    var tries = 0;
    function run() {
      tries++;
      Object.keys(self.calls).forEach(function (id) {
        var pc = self.calls[id] && self.calls[id].peerConnection;
        if (!pc) return;
        pc.getSenders().forEach(function (sender) {
          if (!sender.track || sender.track.kind !== 'video') return;
          try { if (sender.track.contentHint !== undefined) sender.track.contentHint = 'detail'; } catch (e) {}
          try {
            var pr = sender.getParameters() || {};
            pr.degradationPreference = 'maintain-resolution';
            pr.encodings = (pr.encodings && pr.encodings.length) ? pr.encodings : [{ active: true }];
            pr.encodings.forEach(function (enc) {
              enc.scaleResolutionDownBy = 1;
              enc.maxBitrate = 4000000;
              enc.maxFramerate = 20;
            });
            sender.setParameters(pr).catch(function () {});
          } catch (e) {}
        });
      });
      if (tries < 5) setTimeout(run, 700);
    }
    run();
  };

  P2PProvider.prototype._replaceVideoTrack = function (track) {
    var jobs = Object.keys(this.calls).map(function (id) {
      var pc = this.calls[id].peerConnection;
      if (!pc) return Promise.resolve();
      var sender = pc.getSenders().filter(function (s) { return s.track && s.track.kind === 'video'; })[0];
      if (!sender) {
        try { if (track) pc.addTrack(track, this._outboundStream()); } catch (e) {}
        return Promise.resolve();
      }
      return sender.replaceTrack(track || null).catch(function () {});
    }, this);
    return Promise.all(jobs);
  };

  /* قناة عامة: أي رسالة JSON توصل لكل المشاركين (السبورة وغيرها) */
  /* كتم مشارك من الهوست (المدرّسة تقدر تكتم طالب) */
  P2PProvider.prototype.setParticipantMuted = function (peerId, muted) {
    var c = this.conns[peerId];
    if (!c) return false;
    try { c.send({ t: 'host-mute', mic: !!muted }); return true; } catch (e) { return false; }
  };

  P2PProvider.prototype.broadcast = function (channel, payload) {
    if (!channel) return;
    this._broadcast({ t: 'channel', ch: String(channel), payload: payload });
  };

  P2PProvider.prototype.sendChat = function (text) {
    this._broadcast({ t: 'chat', text: text });
  };

  P2PProvider.prototype._broadcast = function (msg) {
    var self = this;
    Object.keys(this.conns).forEach(function (id) {
      try { self.conns[id].send(msg); } catch (e) {}
    });
  };

  P2PProvider.prototype.leave = function () {
    var self = this;
    this._broadcast({ t: 'bye' });
    Object.keys(this.calls).forEach(function (id) { try { self.calls[id].close(); } catch (e) {} });
    Object.keys(this.conns).forEach(function (id) { try { self.conns[id].close(); } catch (e) {} });
    [this.localStream, this.screenStream].forEach(function (s) {
      if (s) s.getTracks().forEach(function (t) { t.stop(); });
    });
    if (this.peer) { try { this.peer.destroy(); } catch (e) {} }
    this.calls = {}; this.conns = {}; this.remoteStreams = {};
    this.emit('state', { state: 'left' });
  };

  ME.register('p2p', function (opts) { return new P2PProvider(opts); });
  ME.P2PProvider = P2PProvider;
})(window);
