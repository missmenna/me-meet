/**
 * ME MEET — GTCRN noise suppressor (browser, same API as the RNNoise module).
 * Owner: Menna Emad. License: MIT. GTCRN model: MIT (Xiaobin-Rong/gtcrn, wasm by sapphi-red).
 *
 * GTCRN runs at 16 kHz (band-limited to 8 kHz — fine for voice, lighter than 48 kHz models).
 * Levels are a dry/wet mix: Standard 60/40, High 90/10, Maximum 100/0.
 */
export const GTCRN_LEVELS = [
  { name: 'standard', wet: 0.60 },
  { name: 'high', wet: 0.90 },
  { name: 'maximum', wet: 1.00 }
];

export class GtcrnSuppressor {
  constructor(ctx, node, src, dry, wet, dest, owns) {
    this.ctx = ctx; this.node = node; this.src = src; this.dryGain = dry; this.wetGain = wet;
    this.dest = dest; this.ownsContext = owns; this.stream = dest.stream; this.level = 1;
    this._ready = new Promise((res) => { this._resolve = res; });
    node.port.onmessage = (e) => {
      const d = e.data || {};
      if (d.type === 'ready') this._resolve(true);
      if (d.type === 'error') { this.error = d.message; this._resolve(false); }
    };
    setTimeout(() => this._resolve(true), 4000); // the reference worklet has no ready event
  }

  static async attach(stream, opts = {}) {
    const ctx = opts.audioContext || new AudioContext({ sampleRate: 16000, latencyHint: 'interactive' });
    if (ctx.state === 'suspended') await ctx.resume();
    const workletUrl = opts.workletUrl || './gtcrn-worklet.js';
    const wasmUrl = opts.wasmUrl || './gtcrn.wasm';
    await ctx.audioWorklet.addModule(workletUrl);
    const wasmBinary = opts.wasmBinary || await (await fetch(wasmUrl)).arrayBuffer();
    const src = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, '@sapphi-red/web-noise-suppressor/gtcrn', {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
      processorOptions: { wasmBinary, maxChannels: 1 }
    });
    const dry = ctx.createGain(), wet = ctx.createGain(), dest = ctx.createMediaStreamDestination();
    const lvl = GTCRN_LEVELS[opts.level === undefined ? 1 : opts.level];
    wet.gain.value = lvl.wet; dry.gain.value = 1 - lvl.wet;
    src.connect(node); node.connect(wet); wet.connect(dest);
    src.connect(dry); dry.connect(dest);
    const s = new GtcrnSuppressor(ctx, node, src, dry, wet, dest, !opts.audioContext);
    s.setLevel(opts.level === undefined ? 1 : opts.level);
    const ok = await s._ready;
    if (!ok) throw new Error('GTCRN failed to start: ' + (s.error || 'unknown'));
    return s;
  }

  setLevel(i) {
    this.level = Math.max(0, Math.min(2, i | 0));
    const lvl = GTCRN_LEVELS[this.level];
    const t = this.ctx.currentTime;
    this.wetGain.gain.setTargetAtTime(lvl.wet, t, 0.05);
    this.dryGain.gain.setTargetAtTime(1 - lvl.wet, t, 0.05);
  }
  setEnabled(on) {
    const t = this.ctx.currentTime;
    if (on) { this.setLevel(this.level); }
    else { this.wetGain.gain.setTargetAtTime(0, t, 0.05); this.dryGain.gain.setTargetAtTime(1, t, 0.05); }
  }
  async destroy() {
    try { this.src.disconnect(); this.node.disconnect(); } catch (e) {}
    if (this.ownsContext) { try { await this.ctx.close(); } catch (e) {} }
  }
}
export default GtcrnSuppressor;
