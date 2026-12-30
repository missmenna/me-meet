/* ME MEET — meeting engine adapter.
 * The UI only ever talks to this interface, so P2P today and an SFU later
 * are swapped with one config value (no UI rewrite). */
(function (global) {
  'use strict';

  var config = global.ME_MEET_CONFIG || {};
  var params = new URLSearchParams(global.location ? global.location.search : '');
  var engine = params.get('engine') || config.engine || 'p2p';

  /** Base provider: tiny event bus + the shared contract. */
  function BaseProvider(opts) {
    this.opts = opts || {};
    this.code = null;
    this.name = this.opts.name || 'Guest';
    this.selfId = null;
    this._listeners = {};
  }

  BaseProvider.prototype.on = function (event, handler) {
    (this._listeners[event] = this._listeners[event] || []).push(handler);
    return this;
  };

  BaseProvider.prototype.off = function (event, handler) {
    var list = this._listeners[event] || [];
    this._listeners[event] = list.filter(function (h) { return h !== handler; });
    return this;
  };

  BaseProvider.prototype.emit = function (event, payload) {
    (this._listeners[event] || []).forEach(function (h) {
      try { h(payload); } catch (e) { console.error('[ME MEET] listener error', event, e); }
    });
  };

  /* Contract — every provider must implement these. */
  BaseProvider.prototype.join = function () { throw new Error('join() not implemented'); };
  BaseProvider.prototype.leave = function () { throw new Error('leave() not implemented'); };
  BaseProvider.prototype.setMicEnabled = function () { throw new Error('setMicEnabled() not implemented'); };
  BaseProvider.prototype.setCameraEnabled = function () { throw new Error('setCameraEnabled() not implemented'); };
  BaseProvider.prototype.startScreenShare = function () { throw new Error('startScreenShare() not implemented'); };
  BaseProvider.prototype.stopScreenShare = function () { throw new Error('stopScreenShare() not implemented'); };
  BaseProvider.prototype.sendChat = function () { throw new Error('sendChat() not implemented'); };
  BaseProvider.prototype.broadcast = function () { throw new Error('broadcast() not implemented'); };
  BaseProvider.prototype.setParticipantMuted = function () { throw new Error('setParticipantMuted() not implemented'); };

  var registry = {};

  function register(name, factory) { registry[name] = factory; }

  function createMeetingProvider(name, opts) {
    var key = name || engine;
    var factory = registry[key];
    if (!factory) throw new Error('Unknown meeting engine: ' + key);
    return factory(opts || {});
  }

  global.ME_MEET = global.ME_MEET || {};
  global.ME_MEET.BaseProvider = BaseProvider;
  global.ME_MEET.register = register;
  global.ME_MEET.createMeetingProvider = createMeetingProvider;
  global.ME_MEET.engine = engine;
})(window);
