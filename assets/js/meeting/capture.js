/* ME MEET — مصدر فيديو الشاشة القابل للاستبدال
 * نقطة التركيب الرسمية: أي مصدر (متصفح أو تطبيق أندرويد بـMediaProjection)
 * بيرجّع MediaStream عادي، فباقي WebRTC ما بيفرقش.
 * العقد:
 *   MeetingCapture.sources()            -> {browser:bool, native:bool}
 *   MeetingCapture.getStream({audio})   -> Promise<MediaStream>
 *   stream.__meMeetSource               -> 'browser' | 'native'
 */
(function (global) {
  'use strict';

  var BrowserCapture = {
    kind: 'browser',
    available: function () {
      return !!(global.navigator && navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
    },
    getStream: function (opts) {
      opts = opts || {};
      if (!this.available()) {
        return Promise.reject(new Error('display_capture_unsupported'));
      }
      return navigator.mediaDevices.getDisplayMedia({
        video: opts.constraints || { frameRate: { ideal: 15, max: 30 } },
        audio: !!opts.audio
      });
    }
  };

  // الجسر اللي تطبيق أندرويد بيحقنه: window.MEMeetNative.getScreenStream({audio}) -> Promise<MediaStream>
  var NativeCapture = {
    kind: 'native',
    available: function () {
      return !!(global.MEMeetNative && typeof global.MEMeetNative.getScreenStream === 'function');
    },
    getStream: function (opts) {
      opts = opts || {};
      if (!this.available()) {
        return Promise.reject(new Error('native_bridge_missing'));
      }
      return Promise.resolve(global.MEMeetNative.getScreenStream({ audio: !!opts.audio }));
    }
  };

  var MeetingCapture = {
    browser: BrowserCapture,
    native: NativeCapture,
    sources: function () {
      return { browser: BrowserCapture.available(), native: NativeCapture.available() };
    },
    // prefer: 'auto' | 'browser' | 'native'
    getStream: function (opts) {
      opts = opts || {};
      var order = opts.prefer === 'native'
        ? [NativeCapture, BrowserCapture]
        : [BrowserCapture, NativeCapture];
      var self = this;
      function attempt(i) {
        if (i >= order.length) {
          var e = new Error('no_screen_source');
          e.attempts = order.map(function (s) { return s.kind; });
          return Promise.reject(e);
        }
        var src = order[i];
        if (!src.available()) return attempt(i + 1);
        return src.getStream(opts).then(function (stream) {
          try { stream.__meMeetSource = src.kind; } catch (e) {}
          return stream;
        }, function (err) {
          // المستخدم رفض المشاركة: ممنوع نجرب مصدر تاني من غير علمه
          if (err && (err.name === 'NotAllowedError' || err.name === 'AbortError')) throw err;
          return attempt(i + 1);
        });
      }
      return attempt(0);
    },
    // استبدال مسار الشاشة جوه غرفة شغالة من غير إعادة اتصال
    replaceTrack: function (sender, newStream) {
      var track = newStream && newStream.getVideoTracks ? newStream.getVideoTracks()[0] : null;
      if (!sender || !track) return Promise.reject(new Error('bad_replace_track'));
      return sender.replaceTrack(track);
    }
  };

  global.MeetingCapture = MeetingCapture;
})(typeof window !== 'undefined' ? window : globalThis);
