/* ME MEET — عزل ضوضاء بثلاث مستويات على مايك الهوست فقط
 * العقد (نقاط التركيب لفريق عزل الضوضاء):
 *   var np = new MeetingNoiseProcessor(audioContext, {level:'standard'});
 *   await np.attach(mediaStream)   -> MediaStream (نفس المسار الصوتي بعد المعالجة)
 *   np.setLevel('high'|'maximum'|'standard'|'off')
 *   np.metrics()                   -> {inRms, outRms, level, engine}
 *   np.loadEngine(url)             -> يحمّل محرك RNNoise (AudioWorklet) لو متاح
 *   np.destroy()
 *
 * ملاحظات إلزامية:
 *  - المعالجة على مسار المايك المحلي قبل أي إرسال، فبتتطبق على صوت الهوست بس.
 *  - Maximum ممنوع يقطع الكلام: أرضية الكسب ٠٫٤٥ وبوابة ناعمة (attack/release)،
 *    ومفيش أي مكبّر/تحويل بيغير طبيعة الصوت.
 *  - لو المحرك فشل أو مش محمّل: السلسلة تشتغل بـDSP المتصفح كـfallback ومفيش كسر للاجتماع.
 */
(function (global) {
  'use strict';

  var LEVELS = {
    off:      { hp: 0,   lp: 20000, thr: -100, ratio: 1,  gate: 0,    floor: 1,    makeup: 1 },
    standard: { hp: 80,  lp: 12000, thr: -50,  ratio: 3,  gate: -58,  floor: 0.72, makeup: 1.02 },
    high:     { hp: 100, lp: 9000,  thr: -46,  ratio: 5,  gate: -52,  floor: 0.58, makeup: 1.04 },
    maximum:  { hp: 120, lp: 7000,  thr: -42,  ratio: 7,  gate: -46,  floor: 0.45, makeup: 1.06 }
  };

  function rms(buf) {
    var s = 0;
    for (var i = 0; i < buf.length; i++) s += buf[i] * buf[i];
    return Math.sqrt(s / Math.max(1, buf.length));
  }

  function MeetingNoiseProcessor(ctx, opts) {
    opts = opts || {};
    this.ctx = ctx;
    this.level = LEVELS[opts.level] ? opts.level : 'standard';
    this.engine = 'browser-dsp';
    this._engineNode = null;
    this._nodes = null;
    this._timer = null;
    this._inAnalyser = null;
    this._outAnalyser = null;
    this._inBuf = new Float32Array(1024);
    this._outBuf = new Float32Array(1024);
    this._lastIn = 0;
    this._lastOut = 0;
  }

  MeetingNoiseProcessor.LEVELS = Object.keys(LEVELS);

  MeetingNoiseProcessor.prototype.setLevel = function (level) {
    if (!LEVELS[level]) return this.level;
    this.level = level;
    var p = LEVELS[level], n = this._nodes;
    if (n) {
      n.hp.frequency.value = p.hp || 20;
      n.lp.frequency.value = p.lp;
      n.comp.threshold.value = p.thr;
      n.comp.ratio.value = p.ratio;
      n.makeup.gain.value = p.makeup;
      n.floor.gain.value = 1;
    }
    return this.level;
  };

  MeetingNoiseProcessor.prototype.attach = function (stream) {
    var self = this, ctx = this.ctx, p = LEVELS[this.level];
    var src = ctx.createMediaStreamSource(stream);

    var hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = p.hp || 20;
    var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = p.lp;
    var comp = ctx.createDynamicsCompressor();
    comp.threshold.value = p.thr; comp.ratio.value = p.ratio;
    comp.attack.value = 0.005; comp.release.value = 0.25;
    var makeup = ctx.createGain(); makeup.gain.value = p.makeup;
    var floorGain = ctx.createGain(); floorGain.gain.value = 1;
    var dest = ctx.createMediaStreamDestination();

    this._inAnalyser = ctx.createAnalyser(); this._inAnalyser.fftSize = 2048;
    this._outAnalyser = ctx.createAnalyser(); this._outAnalyser.fftSize = 2048;

    src.connect(hp); hp.connect(lp); lp.connect(comp); comp.connect(makeup);
    makeup.connect(floorGain); floorGain.connect(dest);
    makeup.connect(this._inAnalyser);
    floorGain.connect(this._outAnalyser);

    this._nodes = { src: src, hp: hp, lp: lp, comp: comp, makeup: makeup, floor: floorGain, dest: dest };

    // بوابة ناعمة: بتخفض الكسب لأرضية المستوى بس، ومبتقفلش الصوت أبدًا
    var gateDb = p.gate;
    this._timer = global.setInterval(function () {
      if (!self._outAnalyser) return;
      self._outAnalyser.getFloatTimeDomainData(self._outBuf);
      var level = rms(self._outBuf);
      self._lastOut = level;
      var db = 20 * Math.log10(Math.max(level, 1e-6));
      var target = (db < gateDb) ? p.floor : 1;
      var g = self._nodes.floor.gain;
      var next = g.value + (target - g.value) * 0.35; // انتقال ناعم
      g.setTargetAtTime(next, ctx.currentTime, 0.03);
    }, 100);

    // مسار صوتي واحد ناتج، بنفس إعدادات المسار الأصلي
    var outTrack = dest.stream.getAudioTracks()[0];
    var orig = stream.getAudioTracks()[0];
    if (orig && outTrack && orig.getSettings) {
      try { outTrack.__meMeetOriginal = orig.label; } catch (e) {}
    }
    return dest.stream;
  };

  MeetingNoiseProcessor.prototype.loadEngine = function (url) {
    var self = this;
    if (!this.ctx || !this.ctx.audioWorklet || !url) {
      return Promise.resolve(false);
    }
    return this.ctx.audioWorklet.addModule(url).then(function () {
      self.engine = 'rnnoise-worklet';
      return true;
    }, function () {
      self.engine = 'browser-dsp';
      return false;
    });
  };

  MeetingNoiseProcessor.prototype.metrics = function () {
    if (this._inAnalyser) {
      this._inAnalyser.getFloatTimeDomainData(this._inBuf);
      this._lastIn = rms(this._inBuf);
    }
    return { inRms: +this._lastIn.toFixed(5), outRms: +this._lastOut.toFixed(5), level: this.level, engine: this.engine };
  };

  MeetingNoiseProcessor.prototype.destroy = function () {
    if (this._timer) global.clearInterval(this._timer);
    this._timer = null;
    if (this._nodes) {
      try { this._nodes.src.disconnect(); } catch (e) {}
      try { this._nodes.dest.disconnect(); } catch (e) {}
    }
    this._nodes = null;
    this._inAnalyser = this._outAnalyser = null;
  };

  global.MeetingNoiseProcessor = MeetingNoiseProcessor;
})(typeof window !== 'undefined' ? window : globalThis);
