/**
 * ME MEET — main-thread API for the noise suppression module.
 * Owner: Menna Emad. License: MIT.
 *
 * Usage (ME MEET integration):
 *   import { NoiseSuppressor } from './me-meet-noise.js';
 *   const ns = await NoiseSuppressor.attach(rawMicStream, {
 *     workletUrl: '/noise/noise-suppressor.worklet.js',
 *     wasmUrl:    '/noise/rnnoise.wasm',
 *     level: 1
 *   });
 *   pc.addTrack(ns.stream.getAudioTracks()[0], ns.stream);   // send the processed mic
 *   ns.setLevel(2);            // Standard 0 / High 1 / Maximum 2
 *   ns.setEnabled(false);      // bypass (mic passes through untouched)
 *   ns.stats();                // { rtf, avgMsPerBlock, gatedRatio, noiseFloorDb }
 *   await ns.destroy();
 */

export const LEVEL_NAMES = ['Standard', 'High', 'Maximum'];

export class NoiseSuppressor {
  constructor(ctx, node, source, dest, ownsContext) {
    this.ctx = ctx;
    this.node = node;
    this.source = source;
    this.dest = dest;
    this.ownsContext = ownsContext;
    this.stream = dest.stream;
    this._stats = { rtf: 0, avgMsPerBlock: 0, gatedRatio: 0, noiseFloorDb: -70, level: 1 };
    this._ready = false;
    this._readyPromise = new Promise((res) => { this._resolveReady = res; });
    node.port.onmessage = (e) => {
      const d = e.data || {};
      if (d.type === 'ready') { this._ready = true; this._resolveReady(true); }
      else if (d.type === 'stats') { this._stats = d; }
      else if (d.type === 'error') { this.error = d.message; this._resolveReady(false); }
    };
  }

  static async attach(stream, opts = {}) {
    const workletUrl = opts.workletUrl || './noise-suppressor.worklet.js';
    const wasmUrl = opts.wasmUrl || './rnnoise.wasm';
    const level = opts.level === undefined ? 1 : opts.level;
    const ownsContext = !opts.audioContext;
    const ctx = opts.audioContext || new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
    if (ctx.state === 'suspended') await ctx.resume();

    await ctx.audioWorklet.addModule(workletUrl);
    const wasmBinary = opts.wasmBinary || await (await fetch(wasmUrl)).arrayBuffer();

    const source = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, 'mm-noise-suppressor', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 1,
      channelCountMode: 'explicit',
      processorOptions: { wasmBinary, level, enabled: opts.enabled !== false }
    });
    const dest = ctx.createMediaStreamDestination();
    source.connect(node);
    node.connect(dest);

    const ns = new NoiseSuppressor(ctx, node, source, dest, ownsContext);
    const ok = await ns._readyPromise;
    if (!ok) throw new Error('noise suppressor failed to start: ' + (ns.error || 'unknown'));
    return ns;
  }

  setLevel(level) { this.node.port.postMessage({ type: 'level', value: level | 0 }); }
  setEnabled(on) { this.node.port.postMessage({ type: 'enabled', value: !!on }); }
  stats() { return this._stats; }

  async destroy() {
    try { this.source.disconnect(); } catch (e) {}
    try { this.node.disconnect(); } catch (e) {}
    if (this.ownsContext) { try { await this.ctx.close(); } catch (e) {} }
  }
}

export default NoiseSuppressor;
