/* ME MEET — room UI. Talks only to the MeetingProvider contract. */
(function () {
  'use strict';

  var params = new URLSearchParams(location.search);
  var $ = function (id) { return document.getElementById(id); };

  var lobby = $('lobby'), room = $('room'), tiles = $('tiles');
  var provider = null;
  var startedAt = 0;
  var micOn = true, camOn = true, sharing = false;
  var myRole = localStorage.getItem('mm.role') || 'host';
  var boardWritable = (myRole !== 'student');
  var names = {};

  function diag(state) {
    var el = $('diag');
    if (!el) return;
    el.textContent = 'DIAG ' + JSON.stringify(state);
  }

  function toast(msg, ms) {
    var t = $('toast');
    if (!t) return;
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(t._t);
    t._t = setTimeout(function () { t.hidden = true; }, ms || 3200);
  }

  function initials(name) {
    name = (name || '?').trim();
    return name.slice(0, 1).toUpperCase();
  }

  /* ---------- tiles ---------- */
  function makeTile(id, label, stream, isLocal) {
    var tile = document.createElement('div');
    tile.className = 'tile';
    tile.dataset.peer = id;

    var video = document.createElement('video');
    video.autoplay = true;
    video.playsInline = true;
    video.muted = !!isLocal;
    if (stream) video.srcObject = stream;

    var badge = document.createElement('span');
    badge.className = 'tile__name';
    badge.textContent = label + (isLocal ? ' (أنت)' : '');

    var avatar = document.createElement('div');
    avatar.className = 'tile__avatar';
    avatar.textContent = initials(label);

    tile.appendChild(video);
    tile.appendChild(avatar);
    tile.appendChild(badge);

    video.addEventListener('loadedmetadata', function () { tile.classList.add('has-video'); });
    // بعض المتصفحات (وكروم في وضع عدم العرض) بتحتاج تشغيل صريح للفيديو المحلي
    var tryPlay = function () { var pr = video.play(); if (pr && pr.catch) pr.catch(function () {}); };
    video.addEventListener('canplay', tryPlay);
    setTimeout(tryPlay, 300);
    if (stream && stream.getVideoTracks().length) tile.classList.add('has-video');
    return tile;
  }

  function upsertLocal(stream, kind) {
    var existing = tiles.querySelector('[data-peer="local"]');
    var tile = makeTile('local', provider ? provider.name : 'أنت', stream, true);
    if (kind === 'screen') {
      tile.classList.add('is-screen');
      tile.querySelector('.tile__name').textContent = 'شاشتك';
      setTimeout(function () {
        ensureAnnotCanvas();
        if (annot.canvas) annot.canvas.style.pointerEvents = annot.on ? 'auto' : 'none';
      }, 400);
    }
    if (existing) existing.replaceWith(tile); else tiles.prepend(tile);
    diag(snapshot());
  }

  function upsertRemote(peerId, name, stream) {
    var existing = tiles.querySelector('[data-peer="' + peerId + '"]');
    var tile = makeTile(peerId, name || 'مشارك', stream, false);
    if (existing) existing.replaceWith(tile); else tiles.appendChild(tile);
    diag(snapshot());
  }

  function removeRemote(peerId) {
    var el = tiles.querySelector('[data-peer="' + peerId + '"]');
    if (el) el.remove();
    diag(snapshot());
  }

  function snapshot() {
    return {
      joined: !!provider && !!provider.code,
      code: provider ? provider.code : null,
      isHost: provider ? !!provider.isHost : false,
      peers: tiles.querySelectorAll('.tile[data-peer]:not([data-peer="local"])').length,
      tiles: tiles.querySelectorAll('.tile').length,
      videos: [].slice.call(tiles.querySelectorAll('video')).map(function (v) {
        return { w: v.videoWidth, h: v.videoHeight, muted: v.muted, live: !!v.srcObject };
      }),
      engine: (window.ME_MEET && window.ME_MEET.engine) || 'p2p'
    };
  }

  /* ---------- people + chat ---------- */
  function renderPeople() {
    var list = $('peopleList');
    if (!list) return;
    var items = ['<li><b>' + (provider ? provider.name : 'أنت') + '</b> <span>المضيف/أنت</span></li>'];
    var isHost = !!(provider && provider.isHost);
    Object.keys(names).forEach(function (id) {
      var btn = isHost
        ? '<button class="people__mute" data-peer="' + id + '" type="button">كتم</button>'
        : '';
      items.push('<li><b>' + names[id] + '</b> <span>' + id.slice(-4) + '</span>' + btn + '</li>');
    });
    list.innerHTML = items.join('');
    list.querySelectorAll('.people__mute').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-peer');
        var muted = b.classList.toggle('is-on');
        if (provider && provider.setParticipantMuted) provider.setParticipantMuted(id, muted);
        b.textContent = muted ? 'إلغاء الكتم' : 'كتم';
        toast(muted ? 'اتكتم ' + (names[id] || 'المشارك') : 'اتفتح مايك ' + (names[id] || 'المشارك'));
      });
    });
    var count = 1 + Object.keys(names).length;
    $('peerCount').textContent = count + (count === 1 ? ' مشارك' : ' مشاركين');
  }

  function addChat(entry) {
    var list = $('chatList');
    if (!list) return;
    var div = document.createElement('div');
    div.className = 'chat__msg';
    div.innerHTML = '<b></b><span></span>';
    div.querySelector('b').textContent = entry.name || 'مشارك';
    div.querySelector('span').textContent = entry.text;
    list.appendChild(div);
    list.scrollTop = list.scrollHeight;
  }

  /* ---------- whiteboard (وحدة مستقلة: MeetWhiteboard) ---------- */
  var wb = null, wbRoom = null;

  function boardAllowed() { return boardWritable; }

  function openBoard() {
    var wrap = $('boardWrap');
    if (!wrap || !window.MeetWhiteboard) { toast('ملف السبورة مش محمّل'); return; }
    wrap.hidden = false;
    if (wb) return;
    var user = { id: (provider && provider.selfId) || ('me-' + Math.random().toString(36).slice(2, 8)), name: (provider && provider.name) || 'Host', color: '#A64DFF' };
    wbRoom = (provider && provider.code) || wbRoom || 'room';
    try {
      wb = window.MeetWhiteboard.create({
        container: '#whiteboard',
        room: wbRoom,
        user: user,
        readOnly: !boardWritable,
        persist: true,
        theme: (document.documentElement.dataset.theme === 'dark') ? 'dark' : 'light',
        transport: window.MeetWhiteboard.transports.bridge({
          send: function (msg) { if (provider && provider.broadcast) provider.broadcast('whiteboard', msg); },
          subscribe: function (cb) {
            if (!provider || !provider.on) return function () {};
            provider.on('whiteboard', cb);
            return function () { if (provider.off) provider.off('whiteboard', cb); };
          }
        })
      });
      if (window.__meet) window.__meet.wb = wb;
      diag({ whiteboard: 'open' });
    } catch (e) {
      toast('السبورة مش قادرة تفتح: ' + (e && e.message ? e.message : e));
      diag({ whiteboard: 'error', message: String(e && e.message || e) });
    }
  }

  function closeBoard() {
    var wrap = $('boardWrap');
    if (wb) { try { wb.destroy(); } catch (e) {} wb = null; }
    if (wrap) wrap.hidden = true;
    diag({ whiteboard: 'closed' });
  }

  function bindBoard() {
    bindRecs();
    var th = $('btnTheme');
    if (th) th.addEventListener('click', function () {
      var cur = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
      var next = cur === 'light' ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', next);
      try { localStorage.setItem('memmet.theme', next); } catch (e) {}
      if (wb && wb.setTheme) { try { wb.setTheme(next); } catch (e) {} }
    });
    var rb = $('btnRecord');
    if (rb) rb.addEventListener('click', function () {
      if (recorder && recorder.state === 'recording') stopRecording();
      else startRecording();
    });
    var mr = $('btnMediaRetry');
    if (mr) mr.addEventListener('click', function () {
      if (provider && provider.retryMedia) provider.retryMedia();
    });
    var cp = $('btnDiagCopy');
    if (cp) cp.addEventListener('click', function () {
      var txt = diagReport();
      var done = function () { toast('اتنسخ تقرير التشخيص'); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(done, function () { toast(txt, 12000); });
      } else { toast(txt, 12000); }
    });
    var b = $('btnBoard');
    if (b) b.addEventListener('click', function () {
      var wrap = $('boardWrap');
      if (wrap && !wrap.hidden) closeBoard(); else openBoard();
    });
    var c = $('btnBoardClose');
    if (c) c.addEventListener('click', closeBoard);
    var a = $('btnBoardAllow');
    if (a) a.addEventListener('click', function () {
      if (!provider || !provider.isHost) { toast('السماح بالكتابة للمدرّس بس'); return; }
      if (provider.broadcast) provider.broadcast('board-permission', { write: true });
      boardWritable = true;
      if (wb) wb.setReadOnly(false);
      toast('الطلاب يقدروا يكتبوا على السبورة');
    });
    var anb = $('btnAnnot');
    if (anb) anb.addEventListener('click', function () {
      if (!annotTile()) { toast('ابدأي مشاركة الشاشة الأول، وبعدين القلم يشتغل'); return; }
      annot.on = !annot.on;
      anb.classList.toggle('is-on', annot.on);
      var c = ensureAnnotCanvas();
      if (c) c.style.pointerEvents = annot.on ? 'auto' : 'none';
      var cl = $('btnAnnotClear'); if (cl) cl.hidden = !annot.on;
      toast(annot.on ? 'القلم شغال — ارسمي فوق الشاشة المشتركة' : 'القلم اتقفل');
    });
    var ancl = $('btnAnnotClear');
    if (ancl) ancl.addEventListener('click', function () {
      annot.strokes = [];
      redrawAnnot();
      if (provider && provider.broadcast) provider.broadcast('annot', { t: 'clear' });
    });
    var sv = $('btnBoardSave');
    if (sv) sv.addEventListener('click', function () {
      if (!wb) return;
      try { wb.exportPNG(); } catch (e) { toast('الحفظ مش متاح'); }
    });
  }


  var permState = { mic: '—', cam: '—' };
  function refreshPerms() {
    if (!navigator.permissions || !navigator.permissions.query) { permState.mic = permState.cam = 'مش متاح'; return; }
    ['microphone', 'camera'].forEach(function (name) {
      navigator.permissions.query({ name: name }).then(function (st) {
        var label = st.state === 'granted' ? 'مسموح' : st.state === 'denied' ? 'مرفوض (بلوك)' : 'لسه مش مسموح';
        if (name === 'microphone') permState.mic = label; else permState.cam = label;
      }).catch(function () { if (name === 'microphone') permState.mic = 'مش متاح'; else permState.cam = 'مش متاح'; });
    });
  }

  /* ---------- تشخيص حي داخل الغرفة ---------- */
  function renderDiag() {
    var list = $('diagList');
    if (!list) return;
    var rows = [];
    function row(k, v) { rows.push('<li><span>' + k + '</span><b>' + v + '</b></li>'); }
    if (!provider) { list.innerHTML = '<li><span>الحالة</span><b>مش في غرفة</b></li>'; return; }
    var hasMedia = !!(provider.localStream || (provider.rawStream));
    row('المايك', !hasMedia ? 'مش متاح' : (provider.micOn === false ? 'مقفول' : 'شغال'));
    row('الكاميرا', !hasMedia ? 'مش متاحة' : (provider.camOn === false ? 'مقفولة' : 'شغالة'));
    var lv = provider.noiseLevel;
    var lvName = (lv === 'off') ? 'مقفول' : ['Standard', 'High', 'Maximum'][lv || 0];
    row('عزل الضوضاء', lvName + (provider.noise && provider.noise.engineName ? ' · ' + provider.noise.engineName : ''));
    var rtf = '—';
    try { if (provider.noise && provider.noise.stats) { var st = provider.noise.stats(); if (st && st.rtf) rtf = Number(st.rtf).toFixed(3); } } catch (e) {}
    row('RTF', rtf);
    var conns = provider.conns || {};
    var ids = Object.keys(conns);
    row('اتصال المشاركين', ids.length + ' متصل');
    ids.forEach(function (id) {
      var c = conns[id];
      row('↳ ' + (names[id] || id.slice(-6)), c && c.open ? 'متصل' : 'لسه');
    });
    row('مشاركين في الغرفة', String((provider.peerCount ? provider.peerCount() : ids.length + 1)));
    row('إذن المايك', permState.mic);
    row('إذن الكاميرا', permState.cam);
    list.innerHTML = rows.join('');
  }


  function diagReport() {
    var lines = ['ME MEET — تقرير تشخيص', 'الوقت: ' + new Date().toISOString(), 'الرابط: ' + location.href];
    if (!provider) { lines.push('مش في غرفة'); return lines.join('\n'); }
    lines.push('الغرفة: ' + (provider.code || '—') + ' | أنت: ' + (provider.isHost ? 'المضيف' : 'مشارك'));
    lines.push('المايك: ' + (provider.micOn === false ? 'مقفول' : 'شغال'));
    lines.push('الكاميرا: ' + (provider.camOn === false ? 'مقفولة' : 'شغالة'));
    var lv = provider.noiseLevel;
    lines.push('عزل الضوضاء: ' + (lv === 'off' ? 'مقفول' : ['Standard', 'High', 'Maximum'][lv || 0]) +
      ' | المحرك: ' + ((provider.noise && provider.noise.engineName) || 'مش محمّل'));
    try { if (provider.noise && provider.noise.stats) { var st = provider.noise.stats(); lines.push('RTF: ' + (st && st.rtf ? Number(st.rtf).toFixed(3) : '—')); } } catch (e) {}
    var conns = provider.conns || {};
    lines.push('مشاركين: ' + (provider.peerCount ? provider.peerCount() : Object.keys(conns).length + 1));
    Object.keys(conns).forEach(function (id) {
      lines.push('اتصال ' + (names[id] || id) + ': ' + (conns[id] && conns[id].open ? 'مفتوح' : 'لسه'));
    });
    lines.push('UA: ' + navigator.userAgent);
    return lines.join('\n');
  }


  function showMediaBanner(msg) {
    var b = $('mediaBanner');
    if (!b) return;
    $('mediaBannerText').textContent = msg;
    b.hidden = false;
  }
  function hideMediaBanner() {
    var b = $('mediaBanner');
    if (b) b.hidden = true;
  }


  /* ---------- تسجيل الاجتماع ---------- */
  var recorder = null;

  var recStatusText = '';
  function recBanner(on, text) {
    var b = $('recBanner');
    if (!b) return;
    if (text) $('recText').textContent = text;
    b.hidden = !on;
  }

  /* قيد متصفح حقيقي: لما التبويب يتخفي، كروم بيخنق صوت الصفحة. بنحذر المستخدم بدل ما يكتشف بنفسه */
  document.addEventListener('visibilitychange', function () {
    if (!recorder || recorder.state !== 'recording') return;
    if (document.hidden) {
      recBanner(true, 'تحذير: رجّع تبويب الاجتماع للمقدمة — الصوت ممكن ينقطع والتسجيل يفضل شغال');
    } else if (recStatusText) {
      recBanner(true, recStatusText);
    }
  });

  function collectAudioStreams() {
    var list = [];
    if (provider) {
      if (provider.localStream) list.push(provider.localStream);
      if (provider.screenStream) list.push(provider.screenStream);
      Object.keys(provider.remoteStreams || {}).forEach(function (id) {
        list.push(provider.remoteStreams[id]);
      });
    }
    return list;
  }

  function pickVideoTrack() {
    if (provider && provider.screenStream && provider.screenStream.getVideoTracks().length) {
      return provider.screenStream.getVideoTracks()[0];
    }
    if (provider && provider.localStream && provider.localStream.getVideoTracks().length) {
      return provider.localStream.getVideoTracks()[0];
    }
    return null;
  }

  /* مصدر السبورة للتسجيل: بنرسم محتوى السبورة بنفسها (renderToCanvas) عشان يبان
     سواء كانت مفتوحة على الشاشة أو مصغّرة كمربع صغير */
  var _boardComp = null;
  var _screenComp = null;
  function boardComposite() {
    if (_boardComp) return _boardComp.canvas;
    if (!wb || !wb.renderToCanvas) return null;
    var out = document.createElement('canvas');
    out.width = 1280; out.height = 720;
    var g = out.getContext('2d');
    var timer = setInterval(function () {
      try {
        var c1 = document.querySelector('#whiteboard .mwb-canvas');
        var c2 = document.querySelector('#whiteboard .mwb-overlay');
        if (c1 && c1.width > 2) {
          // نفس اللي المستخدم شايفه على السبورة (شبكة + رسم)
          g.fillStyle = '#0B0320'; g.fillRect(0, 0, out.width, out.height);
          g.drawImage(c1, 0, 0, out.width, out.height);
          if (c2 && c2.width > 2) g.drawImage(c2, 0, 0, out.width, out.height);
        } else {
          var c = null;
          try { c = wb.renderToCanvas(1); } catch (e) {}
          g.fillStyle = '#F4ECFF'; g.fillRect(0, 0, out.width, out.height);
          if (c && c.width) {
            var sc = Math.min(out.width / c.width, out.height / c.height);
            var w = c.width * sc, h = c.height * sc;
            g.drawImage(c, (out.width - w) / 2, (out.height - h) / 2, w, h);
          }
        }
      } catch (e) {}
    }, 120);
    _boardComp = { canvas: out, stop: function () { clearInterval(timer); } };
    return out;
  }
  function stopBoardComposite() {
    if (_boardComp) { try { _boardComp.stop(); } catch (e) {} _boardComp = null; }
    if (_screenComp) { try { _screenComp.stop(); } catch (e) {} _screenComp = null; }
  }

  /* ---------- القلم على الشاشة المشتركة ---------- */
  var annot = { on: false, strokes: [], canvas: null };
  function annotTile() {
    return tiles.querySelector('.tile.is-screen')
      || tiles.querySelector('.tile[data-peer]:not([data-peer="local"])')
      || tiles.querySelector('.tile');
  }
  function redrawAnnot() {
    var c = annot.canvas; if (!c) return;
    var g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    g.lineWidth = Math.max(3, Math.round(c.width / 400));
    g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#FF3D71';
    annot.strokes.forEach(function (st) {
      if (!st.pts.length) return;
      g.beginPath();
      st.pts.forEach(function (p, i) {
        var x = p[0] * c.width, y = p[1] * c.height;
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
      });
      g.stroke();
    });
  }
  function ensureAnnotCanvas() {
    var tile = annotTile();
    if (!tile) return null;
    var c = tile.querySelector('canvas.tile__annot');
    if (!c) {
      c = document.createElement('canvas');
      c.className = 'tile__annot';
      c.style.position = 'absolute'; c.style.inset = '0';
      c.style.width = '100%'; c.style.height = '100%';
      c.style.zIndex = '4'; c.style.pointerEvents = 'none'; c.style.touchAction = 'none';
      tile.appendChild(c);
      bindAnnotCanvas(c);
    }
    var r = tile.getBoundingClientRect();
    c.width = Math.max(2, Math.round(r.width || 640));
    c.height = Math.max(2, Math.round(r.height || 360));
    annot.canvas = c;
    redrawAnnot();
    return c;
  }
  window.addEventListener('resize', function () {
    if (annot.canvas) ensureAnnotCanvas();
  });
  function bindAnnotCanvas(c) {
    var drawing = false, idx = -1;
    function norm(ev) {
      var r = c.getBoundingClientRect();
      return [Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height))];
    }
    c.addEventListener('pointerdown', function (ev) {
      if (!annot.on || !provider || !provider.isHost) return;
      drawing = true;
      if (c.setPointerCapture) { try { c.setPointerCapture(ev.pointerId); } catch (e) {} }
      annot.strokes.push({ pts: [norm(ev)] });
      idx = annot.strokes.length - 1;
      if (provider.broadcast) provider.broadcast('annot', { t: 'start', p: annot.strokes[idx].pts[0] });
      redrawAnnot();
    });
    c.addEventListener('pointermove', function (ev) {
      if (!drawing) return;
      var pt = norm(ev);
      if (annot.strokes[idx]) annot.strokes[idx].pts.push(pt);
      if (provider.broadcast) provider.broadcast('annot', { t: 'pt', p: pt });
      redrawAnnot();
    });
    function end() { drawing = false; }
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
  }
  function onAnnotMsg(m) {
    if (!annot.canvas || !annot.canvas.isConnected) ensureAnnotCanvas();
    if (m.t === 'start') annot.strokes.push({ pts: [m.p] });
    else if (m.t === 'pt') { var last = annot.strokes[annot.strokes.length - 1]; if (last) last.pts.push(m.p); }
    else if (m.t === 'clear') annot.strokes = [];
    redrawAnnot();
  }
  /* تركيب الشاشة المشتركة مع طبقة الرسم للتسجيل */
  function screenComposite(vid) {
    if (_screenComp) return _screenComp.canvas;
    var out = document.createElement('canvas');
    var w = vid.videoWidth || 1280, h = vid.videoHeight || 720;
    out.width = w; out.height = h;
    var g = out.getContext('2d');
    var timer = setInterval(function () {
      try {
        g.drawImage(vid, 0, 0, w, h);
        if (annot.canvas && annot.canvas.width > 1) g.drawImage(annot.canvas, 0, 0, w, h);
      } catch (e) {}
    }, 66);
    _screenComp = { canvas: out, stop: function () { clearInterval(timer); } };
    return out;
  }

  /* مصادر الفيديو للتسجيل: أساسي (شاشة ← سبورة ← كاميرا) + مربعات المشاركين */
  function collectVideoSources() {
    var out = [];
    var wbCanvas = null;
    var wbWrap = $('boardWrap');
    if (wbWrap && !wbWrap.hidden) wbCanvas = boardComposite() || document.querySelector('#whiteboard canvas');
    var tilesEl = document.querySelectorAll('#tiles .tile');
    var screenVid = null, localVid = null, remotes = [];
    for (var i = 0; i < tilesEl.length; i++) {
      var t = tilesEl[i];
      var v = t.querySelector('video');
      if (!v) continue;
      if (t.classList.contains('is-screen')) screenVid = v;
      else if (t.dataset.peer === 'local') localVid = v;
      else remotes.push(v);
    }
    if (screenVid && screenVid.videoWidth) out.push({ el: screenComposite(screenVid), type: 'main' });
    else if (wbCanvas) out.push({ el: wbCanvas, type: 'main' });
    else if (localVid) out.push({ el: localVid, type: 'main' });
    if (screenVid && wbCanvas) out.push({ el: wbCanvas, type: 'pip', scale: 1.6 });
    remotes.forEach(function (v) { if (v.videoWidth) out.push({ el: v, type: 'pip' }); });
    if (out.length && out[0].el !== localVid && localVid) out.push({ el: localVid, type: 'pip' });
    return out;
  }

  function pickVideoElement() {
    var srcs = collectVideoSources();
    return srcs.length ? srcs[0].el : document.querySelector('#tiles video');
  }

  function waitForMedia(timeoutMs) {
    if (provider && provider.localStream) return Promise.resolve(true);
    return new Promise(function (resolve) {
      var done = false;
      var t = setTimeout(function () { if (!done) { done = true; resolve(!!(provider && provider.localStream)); } }, timeoutMs || 5000);
      if (provider && provider.on) {
        provider.on('media-ready', function () {
          if (done) return; done = true; clearTimeout(t); resolve(true);
        });
      }
    });
  }

  function startRecording() {
    if (!window.MeetingRecorder) { toast('التسجيل مش محمّل'); return; }
    if (!(provider && provider.localStream)) {
      toast('بنجهّز المايك والكاميرا… التسجيل هيبدأ لوحده', 4000);
      waitForMedia(6000).then(function (ok) {
        if (!ok) { toast('مقدرناش نبدأ التسجيل: المايك والكاميرا مش جاهزين', 6000); return; }
        startRecording();
      });
      return;
    }
    recorder = new window.MeetingRecorder();
    var draftId = 'draft-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    var draftTimer = setInterval(function () {
      if (!recorder || recorder.state !== 'recording') return;
      var snap = recorder.snapshot ? recorder.snapshot() : null;
      if (!snap || !snap.blob || !snap.blob.size) return;
      if (window.MeetingRecordings && window.MeetingRecordings.saveDraft) {
        window.MeetingRecordings.saveDraft(draftId, { blob: snap.blob, mime: snap.mime, durationMs: snap.durationMs, code: provider && provider.code, name: 'تسجيل غير مكتمل — ' + new Date().toLocaleTimeString('ar-EG') });
      }
    }, 3000);
    window.__mmDraft = { id: draftId, timer: draftTimer };
    recorder.start({ sources: collectVideoSources(), videoElement: pickVideoElement(), videoTrack: pickVideoTrack(), audioStreams: collectAudioStreams(), audioFallbackStream: (provider && provider.rawStream) || null }).then(function (info) {
      recStatusText = 'جاري التسجيل… (صوت ' + (info.hasAudio ? '✓' : '—') + ' / فيديو ' + (info.hasVideo ? '✓' : '—') + ')';
      recBanner(true, recStatusText);
      var b = $('btnRecord'); if (b) b.classList.add('is-rec');
      if (provider && provider.broadcast) provider.broadcast('recording', { on: true, by: provider.name });
      toast('بدأ التسجيل — الملف هينزل على جهازك عند الإيقاف', 6000);
      diag({ recording: 'on' });
    }).catch(function (err) {
      toast('التسجيل مش قادر يبدأ: ' + (err && err.message ? err.message : err), 6000);
      diag({ recording: 'error', message: String(err && err.message || err) });
    });
  }

  function stopRecording() {
    if (!recorder || recorder.state !== 'recording') return;
    var dur = Math.round((Date.now() - recorder._startedAt) / 1000);
    recorder.stop().then(function (out) {
      if (window.__mmDraft) {
        clearInterval(window.__mmDraft.timer);
        if (window.MeetingRecordings && window.MeetingRecordings.removeDraft) window.MeetingRecordings.removeDraft(window.__mmDraft.id);
        window.__mmDraft = null;
      }
      stopBoardComposite();
      recBanner(false);
      recStatusText = '';
      var b = $('btnRecord'); if (b) b.classList.remove('is-rec');
      if (provider && provider.broadcast) provider.broadcast('recording', { on: false });
      if (!out || !out.size) { toast('التسجيل طلع فاضي — جرّبي تاني', 6000); return; }
      var name = 'me-meet-' + (provider && provider.code ? provider.code : 'room') + '-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.webm';
      var a = document.createElement('a');
      a.href = out.url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      // حفظ دائم على الجهاز (IndexedDB) — بيفضل بعد إعادة تحميل الصفحة
      if (window.MeetingRecordings) {
        window.MeetingRecordings.add({ blob: out.blob, name: name, mime: out.mimeType, durationMs: out.durationMs, code: provider && provider.code })
          .then(function () { renderRecs(); })
          .catch(function () {});
      }
      toast('التسجيل اتحفظ: ' + (out.size / 1048576).toFixed(1) + ' ميجا · ' + dur + ' ثانية', 9000);
      diag({ recording: 'saved', size: out.size, durationMs: out.durationMs, mime: out.mimeType });
    }).catch(function (e) { stopBoardComposite(); toast('مشكلة في إيقاف التسجيل', 5000); });
  }


  /* تصنيف دقيق: منع الإذن الحقيقي ≠ طلب اتقفل ≠ جهاز مشغول ≠ مش مدعوم */
  function classifyMediaError(err) {
    var name = (err && err.name) || '';
    var raw = (err && err.message) || '';
    return new Promise(function (resolve) {
      function withPerm(states) {
        if (name === 'NotFoundError' || /Requested device not found|DevicesNotFound/i.test(raw)) {
          return resolve({ kind: 'no-device', msg: 'مفيش مايك أو كاميرا متاحة على الجهاز ده' });
        }
        if (name === 'NotReadableError' || /Could not start|TrackStartError|in use/i.test(raw)) {
          return resolve({ kind: 'busy', msg: 'المايك أو الكاميرا مشغولة بتطبيق تاني — اقفليه وجرّبي' });
        }
        if (name === 'OverconstrainedError') {
          return resolve({ kind: 'unsupported', msg: 'إعدادات الكاميرا مش مدعومة على الجهاز ده' });
        }
        if (name === 'NotAllowedError' || /Permission|denied/i.test(raw)) {
          if (states.mic === 'denied' || states.cam === 'denied') {
            return resolve({ kind: 'denied', msg: 'المتصفح مانع المايك والكاميرا للموقع ده — افتحي أيقونة القفل جنب العنوان واسمحي بيهم، وبعدين «جرب تاني»' });
          }
          return resolve({ kind: 'no-answer', msg: 'المتصفح طلب الإذن ومسجلش موافقة — اضغطي «جرب تاني» ووافقي على «السماح» لما يظهر' });
        }
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          return resolve({ kind: 'unsupported', msg: 'المتصفح ده مش بيدعم المايك والكاميرا — افتحي الرابط في كروم أو سفاري' });
        }
        resolve({ kind: 'other', msg: 'مش قادرين نشغّل المايك والكاميرا: ' + (raw || 'خطأ غير معروف') });
      }
      if (!navigator.permissions || !navigator.permissions.query) {
        return withPerm({ mic: 'unknown', cam: 'unknown' });
      }
      Promise.all([
        navigator.permissions.query({ name: 'microphone' }).catch(function () { return { state: 'unknown' }; }),
        navigator.permissions.query({ name: 'camera' }).catch(function () { return { state: 'unknown' }; })
      ]).then(function (r) { withPerm({ mic: r[0].state, cam: r[1].state }); });
    });
  }


  /* ---------- قائمة التسجيلات (IndexedDB) ---------- */
  function fmtSize(b) { return b > 1048576 ? (b / 1048576).toFixed(1) + ' ميجا' : Math.round(b / 1024) + ' كيلو'; }
  function fmtDur(ms) { var s = Math.round(ms / 1000); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }

  function renderRecs() {
    var list = $('recsList');
    if (!list || !window.MeetingRecordings) return;
    window.MeetingRecordings.list().then(function (rows) {
      if (!rows.length) { list.innerHTML = '<li><small>مفيش تسجيلات محفوظة على الجهاز ده لسه</small></li>'; return; }
      list.innerHTML = rows.map(function (r) {
        var badge = r.draft ? '<span class="recs__badge" style="background:#FFB020;color:#241000;border-radius:8px;padding:1px 7px;font-size:11px;margin-inline-start:6px">جزئي</span>' : '';
        var note = r.draft ? '<small style="color:#FFB020">ده جزء من تسجيل اتقطع (تحديث أو إغلاق الصفحة) — المدة المتاحة ' + fmtDur(r.durationMs) + ' بس</small>' : '';
        return '<li data-id="' + r.id + '"><b>' + r.name + '</b>' + badge +
          '<small>' + fmtSize(r.size) + ' · ' + fmtDur(r.durationMs) + ' · ' + new Date(r.at).toLocaleString('ar-EG') + '</small>' + note +
          '<div class="recs__acts"><button data-act="play">تشغيل</button>' +
          '<button data-act="dl">تنزيل</button>' +
          '<button data-act="del">حذف</button></div></li>';
      }).join('');
    }).catch(function () {
      list.innerHTML = '<li><small>مش قادرين نقرأ التسجيلات على المتصفح ده</small></li>';
    });
  }

  function bindRecs() {
    var list = $('recsList');
    if (!list) return;
    list.addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-act]');
      if (!btn) return;
      var li = btn.closest('li');
      var id = li && li.getAttribute('data-id');
      if (!id) return;
      var act = btn.getAttribute('data-act');
      window.MeetingRecordings.get(id).then(function (row) {
        if (!row) return;
        if (act === 'del') {
          window.MeetingRecordings.remove(id).then(renderRecs);
          return;
        }
        if (!row.blob || !row.blob.size) { toast('الملف مش موجود في التخزين — جرّبي تعملي تسجيل جديد', 6000); return; }
        var url = URL.createObjectURL(row.blob);
        if (act === 'dl') {
          var sizeMb = (row.blob.size / 1048576).toFixed(1);
          var durSec = Math.round((row.durationMs || 0) / 1000);
          try {
            var a = document.createElement('a'); a.href = url; a.download = row.name;
            document.body.appendChild(a); a.click(); a.remove();
            toast('بدأ تنزيل «' + row.name + '» — ' + sizeMb + ' ميجا · ' + durSec + ' ثانية', 8000);
            diag({ download: row.name, size: row.blob.size, durationMs: row.durationMs });
          } catch (e) {
            toast('التنزيل فشل: ' + (e && e.message ? e.message : e), 8000);
          }
          setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
          return;
        }
        var player = $('recsPlayer'), vid = $('recsVideo'), dl = $('recsDownload');
        if (row.draft) toast('ده جزء من تسجيل غير مكتمل — المدة المتاحة ' + fmtDur(row.durationMs) + ' فقط', 8000);
        if (player && vid) {
          vid.src = url; player.hidden = false;
          if (dl) { dl.href = url; dl.download = row.name; }
          vid.play().catch(function () {});
        }
      });
    });
  }

  /* ---------- join flow ---------- */
  function join(code, name) {
    if (!code) { toast('اكتب كود الغرفة'); return; }
    if (!window.ME_MEET) { toast('ملفات المحرك مش محمّلة'); return; }
    if (typeof Peer === 'undefined') { toast('مكتبة الإشارات مش محمّلة — تأكد من الإنترنت'); return; }

    lobby.hidden = true;
    room.hidden = false;
    $('roomCodeLabel').textContent = code.toUpperCase();
    $('engineLabel').textContent = (window.ME_MEET.engine || 'p2p').toUpperCase();
    diag({ joining: true, code: code });

    provider = window.ME_MEET.createMeetingProvider(window.ME_MEET.engine, { name: name, role: myRole });
    window.__meet = { provider: provider, wb: null };

    provider.on('local-stream', function (e) { upsertLocal(e.stream, e.kind); });
    provider.on('remote-stream', function (e) {
      names[e.peerId] = e.name || 'مشارك';
      upsertRemote(e.peerId, e.name, e.stream);
      renderPeople();
    });
    provider.on('peer-left', function (e) { delete names[e.peerId]; removeRemote(e.peerId); renderPeople(); });
    provider.on('peers-changed', function () { renderPeople(); if (sharing) setTimeout(broadcastScreenState, 600); });
    provider.on('chat', function (e) { addChat(e); });
    provider.on('annot', onAnnotMsg);
    provider.on('local-stream', function (e) {
      if (e && e.kind === 'camera') { sharing = false; showStopShare(false); }
      if (e && e.kind === 'screen') { sharing = true; showStopShare(true); }
    });
    provider.on('screen', function (e) {
      if (!e) return;
      var tile = e.id ? tiles.querySelector('[data-peer="' + e.id + '"]') : null;
      if (!tile) tile = tiles.querySelector('.tile[data-peer]:not([data-peer="local"])');
      if (!tile) return;
      if (e.on) {
        tile.classList.add('is-screen');
        var nm = tile.querySelector('.tile__name');
        if (nm) nm.textContent = (e.name || 'مشارك') + ' — شاشته';
      } else {
        tile.classList.remove('is-screen');
      }
    });
    provider.on('noise-ready', function () { diag({ noise: 'ready' }); });
    provider.on('recording', function (e) {
      if (!e) return;
      if (e.on) recBanner(true, 'المضيفة بتسجّل الاجتماع');
      else recBanner(false);
    });
    provider.on('board-permission', function (e) {
      if (!e) return;
      boardWritable = !!e.write;
      if (wb) wb.setReadOnly(!boardWritable);
      if (boardWritable) toast('المدرّس سمح بالكتابة على السبورة', 5000);
    });
    provider.on('host-mute', function (e) {
      if (e && e.mic) {
        provider.setMicEnabled(false);
        micOn = false;
        var mb = $('btnMic'); if (mb) mb.classList.remove('is-on');
        toast('المدرّس كتم المايك بتاعك', 6000);
      }
    });
    provider.on('media-ready', function () { hideMediaBanner(); });
    provider.on('media-error', function (e) {
      classifyMediaError({ name: e && e.name, message: e && e.message }).then(function (info) {
        showMediaBanner(info.msg);
        diag({ mediaError: info.kind, name: (e && e.name) || '', message: (e && e.message) || '' });
      });
    });
    provider.on('noise-failed', function (e) { toast('عزل الضوضاء مش شغال — الصوت شغال طبيعي', 5000); diag({ noise: 'failed', message: e && e.message }); });
    provider.on('error', function (e) { toast(e && e.message ? e.message : 'خطأ في الاتصال', 5000); diag({ error: String(e && e.message || e) }); });
    provider.on('state', function (e) { if (e.state === 'left') { location.reload(); } });

    provider.join({ code: code, name: name, role: myRole }).then(function (info) {
      startedAt = Date.now();
      renderPeople();
      diag(snapshot());
    }).catch(function (err) {
      lobby.hidden = false;
      room.hidden = true;
      classifyMediaError(err).then(function (info) {
        toast(info.msg, 9000);
        var lb = $('lobbyMedia');
        if (lb) { lb.textContent = info.msg; lb.hidden = false; }
        showMediaBanner(info.msg);
        diag({ mediaError: info.kind, name: (err && err.name) || '', message: (err && err.message) || '' });
      });
    });
  }

  /* ---------- controls ---------- */
  /* ---------- الهوية والجلسة ---------- */
  function saveIdentity(name) {
    try {
      if (name) localStorage.setItem('mm.name', String(name).trim());
      if (myRole) localStorage.setItem('mm.role', myRole);
    } catch (e) {}
  }
  function rememberRoom(code) {
    if (!code) return;
    try { localStorage.setItem('mm.lastRoom', code); localStorage.setItem('mm.lastAt', String(Date.now())); } catch (e) {}
    try {
      var u = new URL(location.href);
      if (u.searchParams.get('room') !== code) {
        u.searchParams.set('room', code);
        history.replaceState(null, '', u.pathname + u.search + u.hash);
      }
    } catch (e) {}
  }
  function lastRoom() {
    var code = '', at = 0;
    try { code = localStorage.getItem('mm.lastRoom') || ''; at = parseInt(localStorage.getItem('mm.lastAt') || '0', 10); } catch (e) {}
    if (!code) return '';
    if (at && (Date.now() - at) > 12 * 3600 * 1000) return '';
    return code;
  }

  /* زر ثابت لإيقاف مشاركة الشاشة — شغال حتى لو السبورة مفتوحة فوق الشاشة */
  var stopShareBtn = null;
  function ensureStopShareButton() {
    if (stopShareBtn) return stopShareBtn;
    var bar = document.querySelector('.room__bar');
    if (!bar) return null;
    stopShareBtn = document.createElement('button');
    stopShareBtn.type = 'button';
    stopShareBtn.id = 'btnStopShare';
    stopShareBtn.className = 'chip';
    stopShareBtn.textContent = 'إيقاف مشاركة الشاشة';
    stopShareBtn.hidden = true;
    stopShareBtn.style.cssText = 'background:#801FE8;color:#fff;border-color:transparent;font-weight:700';
    stopShareBtn.addEventListener('click', function () {
      if (!provider || !provider.stopScreenShare) return;
      provider.stopScreenShare().then(function () {
        sharing = false;
        var sb = $('btnShare'); if (sb) sb.classList.remove('is-on');
        broadcastScreenState();
        stopShareBtn.hidden = true;
        toast('مشاركة الشاشة وقفت — إنتي لسه في الاجتماع');
      }).catch(function () { toast('مش قادر أوقف المشاركة — جرّبي زرار الشاشة'); });
    });
    bar.appendChild(stopShareBtn);
    return stopShareBtn;
  }
  function showStopShare(on) {
    var b = ensureStopShareButton();
    if (b) b.hidden = !on;
  }

  function broadcastScreenState() {
    if (!provider || !provider.broadcast) return;
    var id = provider.selfId || (provider.peer && provider.peer.id) || '';
    provider.broadcast('screen', { on: !!sharing, id: id, name: provider.name });
  }
  function bindControls() {
    bindBoard();
    $('btnCreate').addEventListener('click', function () {
      var name = $('joinName').value.trim() || 'ميس منة';
      var code = '';
      var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      for (var i = 0; i < 5; i++) code += chars[Math.floor(Math.random() * chars.length)];
      $('joinCode').value = code;
      saveIdentity(name);
      rememberRoom(code);
      join(code, name);
    });

    $('btnJoin').addEventListener('click', function () {
      var name = $('joinName').value.trim() || localStorage.getItem('mm.name') || 'ميس منة';
      var code = $('joinCode').value.trim();
      if (!code) { toast('اكتبي كود الغرفة الأول'); return; }
      saveIdentity(name);
      rememberRoom(code);
      join(code, name);
    });

    $('btnMic').addEventListener('click', function () {
      micOn = !micOn;
      provider.setMicEnabled(micOn);
      this.classList.toggle('is-off', !micOn);
      this.querySelector('use').setAttribute('href', micOn ? '#i-mic' : '#i-mic-off');
    });

    $('btnCam').addEventListener('click', function () {
      camOn = !camOn;
      provider.setCameraEnabled(camOn);
      this.classList.toggle('is-off', !camOn);
      var tile = tiles.querySelector('[data-peer="local"]');
      if (tile) tile.classList.toggle('cam-off', !camOn);
    });

    $('btnShare').addEventListener('click', function () {
      var btn = this;
      if (!sharing) {
        provider.startScreenShare().then(function () {
          sharing = true;
          btn.classList.add('is-on');
          showStopShare(true);
          broadcastScreenState();
          setTimeout(broadcastScreenState, 2000);
          toast('مشاركة الشاشة بدأت — الإيقاف من نفس الزرار');
        }).catch(function (err) {
          if (err && err.name !== 'NotAllowedError') toast(err.message || 'مشاركة الشاشة فشلت');
        });
      } else {
        provider.stopScreenShare().then(function () {
          sharing = false;
          btn.classList.remove('is-on');
          showStopShare(false);
          broadcastScreenState();
          toast('مشاركة الشاشة وقفت — إنتي لسه في الاجتماع');
        });
      }
    });

    var nl = $('noiseLevel');
    if (nl) nl.addEventListener('change', function () {
      if (!provider || !provider.setNoiseLevel) return;
      var v = this.value;
      var lvl = (v === 'off') ? 'off' : parseInt(v, 10);
      provider.setNoiseLevel(lvl);
      toast(lvl === 'off' ? 'عزل الضوضاء مقفول' : 'مستوى العزل: ' + ['Standard', 'High', 'Maximum'][lvl]);
    });

    $('btnChat').addEventListener('click', function () {
      var side = $('side');
      // على الشاشات الكبيرة: فتح/قفل اللوحة الجانبية. على الموبايل: درج منزلق.
      if (window.matchMedia('(min-width: 861px)').matches) side.classList.toggle('is-closed');
      else side.classList.toggle('is-open');
    });
    var sc = $('sideClose');
    if (sc) sc.addEventListener('click', function () { $('side').classList.add('is-closed'); });

    $('btnLeave').addEventListener('click', function () {
      if (provider) provider.leave();
      setTimeout(function () { location.href = 'index.html'; }, 300);
    });

    $('btnCopy').addEventListener('click', function () {
      var link = location.origin + location.pathname + '?room=' + encodeURIComponent(provider ? provider.code : '');
      (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(function () {
        toast('اتنسخ رابط الغرفة');
      }).catch(function () { toast(link, 6000); });
    });

    $('chatForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var input = $('chatInput');
      var text = input.value.trim();
      if (!text) return;
      provider.sendChat(text);
      addChat({ name: provider.name, text: text });
      input.value = '';
    });

    document.querySelectorAll('.side__tab').forEach(function (tab) {
      tab.addEventListener('click', function () {
        document.querySelectorAll('.side__tab').forEach(function (t) { t.classList.remove('is-on'); });
        tab.classList.add('is-on');
        var which = tab.dataset.tab;
        $('panelChat').hidden = which !== 'chat';
        $('panelPeople').hidden = which !== 'people';
        var pr = $('panelRecs'); if (pr) pr.hidden = which !== 'recs';
        var pd = $('panelDiag'); if (pd) pd.hidden = which !== 'diag';
        var sideEl = $('side'); if (sideEl && sideEl.classList.contains('is-closed')) sideEl.classList.remove('is-closed');
        if (which === 'recs' && typeof renderRecs === 'function') renderRecs();
        if (which === 'diag') diag(snapshot());
      });
    });

    setInterval(renderDiag, 1000);
  refreshPerms();
  renderRecs();
  setInterval(refreshPerms, 4000);
  setInterval(function () {
      if (!startedAt) return;
      var s = Math.floor((Date.now() - startedAt) / 1000);
      $('clock').textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
    }, 1000);
  }

  /* ---------- boot ---------- */
  bindControls();

  (function initInApp() {
    var ua = navigator.userAgent || '';
    var inApp = /Telegram|FBAN|FBAV|Instagram|Line\/|WhatsApp/i.test(ua);
    var note = $('lobbyNote');
    if (inApp && note) {
      note.innerHTML = '<b style="color:#FFD9A0">إنتي جوه متصفح تطبيق (' +
        (/Telegram/i.test(ua) ? 'تليجرام' : /WhatsApp/i.test(ua) ? 'واتساب' : 'تطبيق تاني') +
        ') — المايك والكاميرا غالبًا مش هيشتغلوا هنا.</b><br>افتحي الرابط في كروم أو سفاري: ' +
        '<span style="user-select:all;direction:ltr;display:inline-block">' + location.origin + location.pathname + '</span>';
    }
  })();

  (function initTheme() {
    try {
      var saved = localStorage.getItem('memmet.theme');
      if (saved) document.documentElement.setAttribute('data-theme', saved);
    } catch (e) {}
  })();

  (function initRole() {
    var savedName = localStorage.getItem('mm.name');
    if (savedName && $('joinName') && !$('joinName').value) $('joinName').value = savedName;
    var pick = $('rolePick');
    if (pick) {
      pick.querySelectorAll('.role').forEach(function (b) {
        if (b.dataset.role === myRole) { pick.querySelectorAll('.role').forEach(function (x) { x.classList.remove('is-on'); }); b.classList.add('is-on'); }
        b.addEventListener('click', function () {
          pick.querySelectorAll('.role').forEach(function (x) { x.classList.remove('is-on'); });
          b.classList.add('is-on');
          myRole = b.dataset.role;
          boardWritable = (myRole !== 'student');
          localStorage.setItem('mm.role', myRole);
        });
      });
    }
    var nm = $('joinName');
    if (nm) nm.addEventListener('change', function () { localStorage.setItem('mm.name', nm.value.trim()); });
  })();

  (function resumeBanner() {
    var code = lastRoom();
    if (!code) return;
    var actions = document.querySelector('.lobby__actions');
    if (!actions) return;
    if (params.get('room')) return;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn--primary';
    b.id = 'btnResume';
    b.textContent = 'الرجوع لآخر اجتماع (' + code + ')';
    actions.insertBefore(b, actions.firstChild);
    var cr = $('btnCreate');
    if (cr) { cr.classList.remove('btn--primary'); cr.classList.add('btn--outline'); }
    b.addEventListener('click', function () {
      var nm = ($('joinName').value || '').trim() || localStorage.getItem('mm.name') || 'ميس منة';
      saveIdentity(nm);
      rememberRoom(code);
      join(code, nm);
    });
  })();

  var roomParam = (params.get('room') || '').trim();
  var nameParam = (params.get('name') || '').trim();
  if (nameParam) $('joinName').value = nameParam;

  if (roomParam) {
    $('joinCode').value = roomParam;
    // على الموبايل: نداء getUserMedia تلقائي عند التحميل بيفشل على أندرويد (مفيش لمسة مستخدم
    // والصفحة لسه بتفتح). بنعرض زرار واحد بدل ما الصفحة تبان «واقفة».
    var isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
    if (isMobile) {
      var note = $('lobbyNote');
      if (note) note.innerHTML = 'كود الغرفة جاهز: <b>' + roomParam + '</b> — دوسي «دخول الغرفة» وهيفتح على طول.';
      var jb = $('btnJoin');
      if (jb) { jb.textContent = 'دخول الغرفة'; jb.classList.add('is-primary-cta'); }
    } else {
      join(roomParam, nameParam || localStorage.getItem('mm.name') || 'ميس منة');
    }
  } else if (params.get('auto') === '1') {
    join((params.get('code') || 'TESTROOM'), nameParam || 'Tester');
  }

  /* لو الصفحة اتقفلت أو اتعمل reload والتسجيل شغال: نحفظ اللي اتسجل بدل ما يضيع */
  window.addEventListener('pagehide', function () {
    if (recorder && recorder.state === 'recording') {
      try {
        stopRecording();
      } catch (e) {}
    }
  });
  /* مفيش حجب للتحديث: بنحفظ مسودة كل ٣ ثواني، فلو الصفحة اتقفلت الجزء المسجل بيتسترجع */
  window.addEventListener('beforeunload', function () {
    if (recorder && recorder.state === 'recording' && window.__mmDraft) {
      var snap = recorder.snapshot ? recorder.snapshot() : null;
      if (snap && snap.blob && snap.blob.size && window.MeetingRecordings && window.MeetingRecordings.saveDraft) {
        window.MeetingRecordings.saveDraft(window.__mmDraft.id, { blob: snap.blob, mime: snap.mime, durationMs: snap.durationMs, code: provider && provider.code, name: 'تسجيل غير مكتمل — ' + new Date().toLocaleTimeString('ar-EG') });
      }
    }
  });

  window.__meSnapshot = snapshot;
})();
