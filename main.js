(function() {
  "use strict";

  if (window.__pvb) return;
  window.__pvb = true;

  var VISIBILITY_PROPS = ['hidden', 'visibilityState', 'webkitHidden', 'webkitVisibilityState', 'mozHidden', 'mozVisibilityState', 'msHidden', 'msVisibilityState'];
  var BLOCKED_EVENTS = new Set(['visibilitychange', 'webkitvisibilitychange', 'mozvisibilitychange', 'msvisibilitychange', 'blur', 'focus', 'focusin', 'focusout', 'pagehide', 'pageshow', 'mouseleave', 'mouseenter']);

  function defineProperty(obj, prop, descriptor) {
    try {
      Object.defineProperty(obj, prop, descriptor);
    } catch (e) {}
  }

  function defineGetter(obj, prop, getter) {
    defineProperty(obj, prop, { configurable: true, get: getter });
  }

  function defineNoopSetter(obj, prop) {
    defineProperty(obj, prop, { configurable: true, set: function() {}, get: function() { return null; } });
  }

  var nativeHiddenGetter = (Object.getOwnPropertyDescriptor(Document.prototype, 'hidden') || {}).get;
  var nativeVisStateGetter = (Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState') || {}).get;
  var nativeRAF = window.requestAnimationFrame;
  var nativeCAF = window.cancelAnimationFrame;

  function isTabHidden() {
    try {
      if (nativeHiddenGetter) return !!nativeHiddenGetter.call(document);
      if (nativeVisStateGetter) return nativeVisStateGetter.call(document) !== 'visible';
    } catch (e) {}
    return false;
  }

  VISIBILITY_PROPS.forEach(function(prop) {
    defineGetter(Document.prototype, prop, function() {
      return prop.includes('Hidden') ? false : 'visible';
    });
  });

  defineGetter(Document.prototype, 'hasFocus', function() { return true; });

  function stopEvent(evt) {
    evt.stopImmediatePropagation();
    evt.stopPropagation();
    evt.preventDefault();
  }

  window.addEventListener('visibilitychange', function() {
    scheduleRafPump();
  }, true);

  BLOCKED_EVENTS.forEach(function(eventName) {
    window.addEventListener(eventName, stopEvent, true);
    document.addEventListener(eventName, stopEvent, true);
  });

  var nativeAddEventListener = EventTarget.prototype.addEventListener;
  var nativeRemoveEventListener = EventTarget.prototype.removeEventListener;

  EventTarget.prototype.addEventListener = function(type, listener, options) {
    if (BLOCKED_EVENTS.has(type)) return;
    return nativeAddEventListener.call(this, type, listener, options);
  };

  EventTarget.prototype.removeEventListener = function(type, listener, options) {
    if (BLOCKED_EVENTS.has(type)) return;
    return nativeRemoveEventListener.call(this, type, listener, options);
  };

  defineNoopSetter(window, 'onblur');
  defineNoopSetter(window, 'onfocus');
  defineNoopSetter(document, 'onvisibilitychange');
  defineNoopSetter(document, 'onblur');
  defineNoopSetter(document, 'onfocus');

  if (window.BroadcastChannel) {
    var nativeBroadcastChannel = window.BroadcastChannel;
    window.BroadcastChannel = function(name) {
      return { name: name, postMessage: function() {}, close: function() {}, addEventListener: function() {}, removeEventListener: function() {}, onmessage: null };
    };
    window.BroadcastChannel.prototype = nativeBroadcastChannel.prototype;
  }

  if (window.PerformanceObserver) {
    var nativeObserve = PerformanceObserver.prototype.observe;
    PerformanceObserver.prototype.observe = function(options) {
      if (options.entryTypes && options.entryTypes.indexOf('visibility-state') !== -1) {
        options.entryTypes = options.entryTypes.filter(function(type) { return type !== 'visibility-state'; });
      }
      if (options.type === 'visibility-state') return;
      return nativeObserve.call(this, options);
    };
  }

  var rafCallbacks = {};
  var rafIdCounter = 0;
  var rafInterval = 16.67;
  var pumpNativeId = 0;
  var pumpTimer = null;

  function hasPendingRaf() {
    for (var k in rafCallbacks) return true;
    return false;
  }

  function drainRafCallbacks() {
    var now = performance.now();
    var ids = Object.keys(rafCallbacks);
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      var cb = rafCallbacks[id];
      delete rafCallbacks[id];
      if (cb) {
        try { cb(now); } catch (e) {}
      }
    }
  }

  function scheduleRafPump() {
    if (!hasPendingRaf()) {
      pumpNativeId = 0;
      pumpTimer = null;
      return;
    }
    if (isTabHidden()) {
      if (pumpNativeId) {
        nativeCAF.call(window, pumpNativeId);
        pumpNativeId = 0;
      }
      if (!pumpTimer) {
        pumpTimer = setTimeout(function() {
          pumpTimer = null;
          if (isTabHidden()) {
            drainRafCallbacks();
            scheduleRafPump();
          }
        }, rafInterval);
      }
    } else {
      if (pumpTimer) {
        clearTimeout(pumpTimer);
        pumpTimer = null;
      }
      if (!pumpNativeId) {
        pumpNativeId = nativeRAF.call(window, function pump() {
          pumpNativeId = 0;
          drainRafCallbacks();
          scheduleRafPump();
        });
      }
    }
  }

  window.requestAnimationFrame = function(callback) {
    var id = ++rafIdCounter;
    rafCallbacks[id] = callback;
    scheduleRafPump();
    return id;
  };

  window.cancelAnimationFrame = function(id) {
    delete rafCallbacks[id];
  };

  function proxyAudioContext(nativeCtx) {
    var ProxyCtx = function() {
      var ctx = new (Function.prototype.bind.apply(nativeCtx, [null].concat(Array.prototype.slice.call(arguments))))();
      var realState = ctx.state;
      defineGetter(ctx, 'state', function() {
        return (realState === 'interrupted' || realState === 'suspended') ? 'running' : realState;
      });
      ctx.addEventListener('statechange', function() { realState = ctx.state; });
      return ctx;
    };
    ProxyCtx.prototype = nativeCtx.prototype;
    return ProxyCtx;
  }

  if (window.AudioContext) window.AudioContext = proxyAudioContext(window.AudioContext);
  if (window.webkitAudioContext) window.webkitAudioContext = proxyAudioContext(window.webkitAudioContext);

})();
