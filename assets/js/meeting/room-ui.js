/* ME MEET — room UI. Talks only to the MeetingProvider contract. */
(function () {
  'use strict';

  var params = new URLSearchParams(location.search);
  var $ = function (id) { return document.getElementById(id); };

  var lobby = $('lobby'), room = $('room'), tiles = $('tiles');
  var provider = null;
  var startedAt = 0;
  var micOn = true, camOn = true, sharing = false;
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
    if (stream && stream.getVideoTracks().length) tile.classList.add('has-video');
    return tile;
  }

  function upsertLocal(stream, kind) {
    var existing = tiles.querySelector('[data-peer="local"]');
    var tile = makeTile('local', provider ? provider.name : 'أنت', stream, true);
    if (kind === 'screen') {
      tile.classList.add('is-screen');
      tile.querySelector('.tile__name').textContent = 'شاشتك';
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
    Object.keys(names).forEach(function (id) {
      items.push('<li><b>' + names[id] + '</b> <span>' + id.slice(-4) + '</span></li>');
    });
    list.innerHTML = items.join('');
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

    provider = window.ME_MEET.createMeetingProvider(window.ME_MEET.engine, { name: name });

    provider.on('local-stream', function (e) { upsertLocal(e.stream, e.kind); });
    provider.on('remote-stream', function (e) {
      names[e.peerId] = e.name || 'مشارك';
      upsertRemote(e.peerId, e.name, e.stream);
      renderPeople();
    });
    provider.on('peer-left', function (e) { delete names[e.peerId]; removeRemote(e.peerId); renderPeople(); });
    provider.on('peers-changed', function () { renderPeople(); });
    provider.on('chat', function (e) { addChat(e); });
    provider.on('error', function (e) { toast(e && e.message ? e.message : 'خطأ في الاتصال', 5000); diag({ error: String(e && e.message || e) }); });
    provider.on('state', function (e) { if (e.state === 'left') { location.reload(); } });

    provider.join({ code: code, name: name }).then(function (info) {
      startedAt = Date.now();
      renderPeople();
      diag(snapshot());
    }).catch(function (err) {
      toast(err && err.message ? err.message : 'مقدرناش ندخل الغرفة', 6000);
      lobby.hidden = false;
      room.hidden = true;
      diag({ error: String(err && err.message || err) });
    });
  }

  /* ---------- controls ---------- */
  function bindControls() {
    $('btnCreate').addEventListener('click', function () {
      var name = $('joinName').value.trim() || 'ميس منة';
      var code = '';
      var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      for (var i = 0; i < 5; i++) code += chars[Math.floor(Math.random() * chars.length)];
      $('joinCode').value = code;
      join(code, name);
    });

    $('btnJoin').addEventListener('click', function () {
      var name = $('joinName').value.trim() || 'ميس منة';
      join($('joinCode').value.trim(), name);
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
        }).catch(function (err) {
          if (err && err.name !== 'NotAllowedError') toast(err.message || 'مشاركة الشاشة فشلت');
        });
      } else {
        provider.stopScreenShare().then(function () {
          sharing = false;
          btn.classList.remove('is-on');
        });
      }
    });

    $('btnChat').addEventListener('click', function () {
      $('side').classList.toggle('is-open');
    });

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
      });
    });

    setInterval(function () {
      if (!startedAt) return;
      var s = Math.floor((Date.now() - startedAt) / 1000);
      $('clock').textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
    }, 1000);
  }

  /* ---------- boot ---------- */
  bindControls();

  var roomParam = (params.get('room') || '').trim();
  var nameParam = (params.get('name') || '').trim();
  if (nameParam) $('joinName').value = nameParam;

  if (roomParam) {
    $('joinCode').value = roomParam;
    join(roomParam, nameParam || 'ميس منة');
  } else if (params.get('auto') === '1') {
    join((params.get('code') || 'TESTROOM'), nameParam || 'Tester');
  }

  window.__meSnapshot = snapshot;
})();
