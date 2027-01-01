/* ME MEET — تسجيل الاجتماع (محلي بالكامل، صفر تكلفة)
 * بيسجل: صوت كل المشاركين (مضيف + ضيوف) + فيديو (شاشة لو فيه مشاركة، وإلا الكاميرا).
 * الملف بيتعمل في المتصفح وينزل على جهاز المضيفة — مفيش رفع لأي سيرفر.
 *
 * الاستخدام:
 *   var rec = new MeetingRecorder();
 *   await rec.start({ videoTrack, audioStreams: [stream, ...] });
 *   rec.stop() -> Promise<{blob, url, mimeType, durationMs, size}>
 */
(function (global) {
  'use strict';

  function pickMime() {
    var cands = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
      'audio/webm'
    ];
    if (!global.MediaRecorder || !MediaRecorder.isTypeSupported) return '';
    for (var i = 0; i < cands.length; i++) {
      if (MediaRecorder.isTypeSupported(cands[i])) return cands[i];
    }
    return '';
  }

  function MeetingRecorder() {
    this.state = 'idle';
    this._rec = null;
    this._chunks = [];
    this._ctx = null;
    this._startedAt = 0;
  }

  MeetingRecorder.isSupported = function () {
    return !!(global.MediaRecorder && global.MediaStream);
  };

  MeetingRecorder.prototype.start = function (opts) {
    var self = this;
    opts = opts || {};
    if (this.state === 'recording') return Promise.reject(new Error('التسجيل شغال بالفعل'));
    if (!MeetingRecorder.isSupported()) return Promise.reject(new Error('المتصفح ده مش بيدعم التسجيل'));

    var Ctx = global.AudioContext || global.webkitAudioContext;
    var ctx = new Ctx();
    this._ctx = ctx;
    // المتصفح ممكن يبدأ السياق موقوف؛ من غير ده الملف بيطلع صامت من غير أي خطأ
    try { if (ctx.state === 'suspended' && ctx.resume) ctx.resume(); } catch (e) {}
    var dest = ctx.createMediaStreamDestination();
    var analyser = ctx.createAnalyser(); analyser.fftSize = 2048;
    var master = ctx.createGain(); master.gain.value = 1;
    master.connect(dest); master.connect(analyser);
    var connected = 0;
    var nodes = [];

    function connectAll(list) {
      list.forEach(function (stream) {
        if (!stream || !stream.getAudioTracks || !stream.getAudioTracks().length) return;
        try {
          var src = ctx.createMediaStreamSource(stream);
          src.connect(master);
          nodes.push(src);
          connected++;
        } catch (e) {}
      });
    }
    connectAll(opts.audioStreams || []);

    var tracks = [];
    if (connected) {
      dest.stream.getAudioTracks().forEach(function (t) { tracks.push(t); });
    }
    // تركيب الفيديو: مصدر أساسي (شاشة/سبورة/كاميرا) + مربعات صغيرة للمشاركين.
    // بنرسم على canvas بمعدل 15 فريم/ثانية، فالفريمات بتتدفق من أول لحظة
    // حتى لو الشاشة ساكنة تمامًا (ده كان سبب إن التسجيل مكنش بيبدأ).
    var videoTrack = null;
    var sources = opts.sources || [];
    if (!sources.length && opts.videoElement) sources = [{ el: opts.videoElement, type: 'main' }];
    sources = sources.filter(function (s) { return s && s.el; });
    if (sources.length) {
      try {
        var main = sources.filter(function (s) { return s.type === 'main'; })[0] || sources[0];
        var mw = main.el.videoWidth || main.el.width || 1280;
        var mh = main.el.videoHeight || main.el.height || 720;
        var canvas = document.createElement('canvas');
        canvas.width = mw; canvas.height = mh;
        var g = canvas.getContext('2d');
        var pips = sources.filter(function (s) { return s !== main; });
        var draw = function () {
          if (self.state !== 'recording') return;
          try {
            g.fillStyle = '#12052B'; g.fillRect(0, 0, mw, mh);
            try { g.drawImage(main.el, 0, 0, mw, mh); } catch (e) {}
            var pad = Math.round(mw * 0.012);
            var stackY = mh - pad;
            pips.slice(0, 4).forEach(function (s, i) {
              var pw = Math.round(mw * 0.22 * (s.scale || 1));
              var ph = Math.round(pw * 0.5625);
              var x = mw - pw - pad, y = stackY - ph;
              stackY = y - pad;
              try {
                g.save();
                g.beginPath();
                if (g.roundRect) { g.roundRect(x, y, pw, ph, 12); } else { g.rect(x, y, pw, ph); }
                g.clip();
                g.drawImage(s.el, x, y, pw, ph);
                g.restore();
                g.strokeStyle = 'rgba(216,180,254,.7)'; g.lineWidth = Math.max(2, Math.round(mw / 640));
                g.strokeRect(x, y, pw, ph);
              } catch (e) {}
            });
          } catch (e) {}
          self._raf = requestAnimationFrame(draw);
        };
        var stream = canvas.captureStream(15);
        videoTrack = stream.getVideoTracks()[0];
        self._canvas = canvas; self._raf = null;
        setTimeout(function () { if (self.state === 'recording') draw(); }, 0);
      } catch (e) { videoTrack = opts.videoTrack || null; }
    } else if (opts.videoTrack) {
      videoTrack = opts.videoTrack;
    }
    if (videoTrack) tracks.push(videoTrack);
    if (!tracks.length) return Promise.reject(new Error('مفيش صوت ولا فيديو للتسجيل'));

    var mixed = new global.MediaStream(tracks);
    var mime = pickMime();
    this._chunks = [];
    var rec;
    try {
      rec = mime ? new global.MediaRecorder(mixed, { mimeType: mime }) : new global.MediaRecorder(mixed);
    } catch (e) {
      return Promise.reject(new Error('التسجيل مش مدعوم على الجهاز ده'));
    }
    rec.ondataavailable = function (e) { if (e.data && e.data.size) self._chunks.push(e.data); };
    this._rec = rec;
    this._mixed = mixed;
    this._startedAt = Date.now();
    rec.start(1000);
    this.state = 'recording';
    var self2 = this;
    // فحص فعلي للصوت بعد ثانية: لو المسار المعالج صامت، نرجع للمايك الخام
    var check = new Promise(function (resolve) {
      setTimeout(function () {
        var peak = 0;
        try {
          var buf = new Float32Array(analyser.fftSize);
          analyser.getFloatTimeDomainData(buf);
          for (var i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i]));
        } catch (e) {}
        var fb = opts.audioFallbackStream;
        if (peak < 0.0005 && fb && fb.getAudioTracks && fb.getAudioTracks().length && self2.state === 'recording') {
          try {
            var s2 = ctx.createMediaStreamSource(fb);
            s2.connect(master);
            self2._audioFallback = true;
          } catch (e) {}
        }
        resolve({ peak: peak, fallback: !!self2._audioFallback });
      }, 1200);
    });
    return check.then(function (r) {
      return { mimeType: rec.mimeType || mime, hasAudio: connected > 0, hasVideo: !!opts.videoTrack, audioPeak: r.peak, audioFallback: r.fallback };
    });
  };

  /* اللقطات المسجلة لحد دلوقتي (لحفظ مسودة قبل انتهاء التسجيل) */
  MeetingRecorder.prototype.snapshot = function () {
    if (!this._chunks || !this._chunks.length) return null;
    var mime = (this._rec && this._rec.mimeType) || 'video/webm';
    return { blob: new Blob(this._chunks.slice(), { type: mime }), mime: mime, durationMs: Date.now() - (this._startedAt || Date.now()) };
  };

  MeetingRecorder.prototype.stop = function () {
    var self = this;
    if (this.state !== 'recording') return Promise.resolve(null);
    this.state = 'stopping';
    if (this._raf) { try { cancelAnimationFrame(this._raf); } catch (e) {} this._raf = null; }
    return new Promise(function (resolve) {
      self._rec.onstop = function () {
        var mime = self._rec.mimeType || 'video/webm';
        var blob = new Blob(self._chunks, { type: mime });
        var url = URL.createObjectURL(blob);
        var out = {
          blob: blob, url: url, mimeType: mime, size: blob.size,
          durationMs: Date.now() - self._startedAt
        };
        self.state = 'idle';
        try { if (self._ctx) self._ctx.close(); } catch (e) {}
        self._canvas = null;
        self._ctx = null;
        resolve(out);
      };
      try { self._rec.stop(); } catch (e) { self.state = 'idle'; resolve(null); }
    });
  };

  global.MeetingRecorder = MeetingRecorder;
})(typeof window !== 'undefined' ? window : globalThis);
