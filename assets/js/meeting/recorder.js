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
    var dest = ctx.createMediaStreamDestination();
    var connected = 0;

    (opts.audioStreams || []).forEach(function (stream) {
      if (!stream || !stream.getAudioTracks || !stream.getAudioTracks().length) return;
      try {
        var src = ctx.createMediaStreamSource(stream);
        src.connect(dest);
        connected++;
      } catch (e) {}
    });

    var tracks = [];
    if (connected) {
      dest.stream.getAudioTracks().forEach(function (t) { tracks.push(t); });
    }
    if (opts.videoTrack) tracks.push(opts.videoTrack);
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
    return Promise.resolve({ mimeType: rec.mimeType || mime, hasAudio: connected > 0, hasVideo: !!opts.videoTrack });
  };

  MeetingRecorder.prototype.stop = function () {
    var self = this;
    if (this.state !== 'recording') return Promise.resolve(null);
    this.state = 'stopping';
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
        self._ctx = null;
        resolve(out);
      };
      try { self._rec.stop(); } catch (e) { self.state = 'idle'; resolve(null); }
    });
  };

  global.MeetingRecorder = MeetingRecorder;
})(typeof window !== 'undefined' ? window : globalThis);
