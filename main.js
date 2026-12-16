(function() {
  "use strict";

  var NativeProxy = Proxy;
  var NativeMap = Map;
  var NativeWeakMap = WeakMap;
  var objCreate = Object.create;
  var objKeys = Object.keys;
  var objDefineProperty = Object.defineProperty;
  var objGetOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;
  var objGetPrototypeOf = Object.getPrototypeOf;
  var objSetPrototypeOf = Object.setPrototypeOf;
  var reflectApply = Reflect.apply;
  var reflectGet = Reflect.get;
  var fnToString = Function.prototype.toString;
  var mapGet = NativeMap.prototype.get;
  var wmGet = NativeWeakMap.prototype.get;
  var wmSet = NativeWeakMap.prototype.set;
  var perfNow = performance.now;
  var setTimeoutNative = window.setTimeout;
  var clearTimeoutNative = window.clearTimeout;
  var addEventListenerNative = EventTarget.prototype.addEventListener;
  var fullscreenEnabled = false;
  var fakeFullscreenElement = null;

  window.addEventListener("message", function(event) {
    if (event.source !== window || !event.data || event.data.source !== "pvb-extension" || event.data.action !== "fullscreen-setting") return;
    fullscreenEnabled = event.data.enabled === true;
    if (!fullscreenEnabled && fakeFullscreenElement !== null) {
      var previousElement = fakeFullscreenElement;
      fakeFullscreenElement = null;
      dispatchFullscreenChange(previousElement);
    }
  }, true);

  function dispatchFullscreenChange(target) {
    var event;
    try { event = new Event("fullscreenchange", { bubbles: true }); }
    catch (e) { event = document.createEvent("Event"); event.initEvent("fullscreenchange", true, false); }
    (target || document).dispatchEvent(event);
  }

  function installFullscreenSpoof() {
    var docProps = ["fullscreenElement", "webkitFullscreenElement", "mozFullScreenElement", "msFullscreenElement"];
    docProps.forEach(function(prop) {
      var found = findDescriptor(Document.prototype, prop);
      if (!found || typeof found.desc.get !== "function") return;
      var nativeGet = found.desc.get;
      objDefineProperty(found.owner, prop, {
        configurable: found.desc.configurable,
        enumerable: found.desc.enumerable,
        get: maskCallable(nativeGet, function() {
          if (fullscreenEnabled) return fakeFullscreenElement;
          return reflectApply(nativeGet, this, []);
        }),
        set: found.desc.set
      });
    });
    ["fullscreen", "webkitIsFullScreen", "mozFullScreen"].forEach(function(prop) {
      var found = findDescriptor(Document.prototype, prop);
      if (!found || typeof found.desc.get !== "function") return;
      var nativeGet = found.desc.get;
      objDefineProperty(found.owner, prop, {
        configurable: found.desc.configurable,
        enumerable: found.desc.enumerable,
        get: maskCallable(nativeGet, function() {
          if (fullscreenEnabled) return prop === "fullscreen" || prop === "webkitIsFullScreen" || prop === "mozFullScreen";
          return reflectApply(nativeGet, this, []);
        }),
        set: found.desc.set
      });
    });

    var requestNames = ["requestFullscreen", "webkitRequestFullscreen", "webkitRequestFullScreen", "mozRequestFullScreen", "msRequestFullscreen"];
    var proto = Element.prototype;
    requestNames.forEach(function(name) {
      var found = findDescriptor(proto, name);
      if (!found || typeof found.desc.value !== "function") return;
      var nativeRequest = found.desc.value;
      redefineValue(found, function() {
        if (!fullscreenEnabled) return reflectApply(nativeRequest, this, arguments);
        if (fakeFullscreenElement === this) return Promise.resolve();
        if (fakeFullscreenElement !== null) {
          var previousElement = fakeFullscreenElement;
          fakeFullscreenElement = null;
          dispatchFullscreenChange(previousElement);
        }
        fakeFullscreenElement = this;
        dispatchFullscreenChange(this);
        return Promise.resolve();
      });
    });

    ["exitFullscreen", "webkitExitFullscreen", "webkitCancelFullScreen", "mozCancelFullScreen", "msExitFullscreen"].forEach(function(name) {
      var found = findDescriptor(Document.prototype, name);
      if (!found || typeof found.desc.value !== "function") return;
      var nativeExit = found.desc.value;
      redefineValue(found, function() {
        if (!fullscreenEnabled) return reflectApply(nativeExit, this, arguments);
        if (fakeFullscreenElement !== null) {
          var previousElement = fakeFullscreenElement;
          fakeFullscreenElement = null;
          dispatchFullscreenChange(previousElement);
        }
        return Promise.resolve();
      });
    });
  }

  var SpoofedStrings = new NativeMap();

  function nativeStringOf(fn) {
    return reflectApply(fnToString, fn, []);
  }

  function maskCallable(nativeFn, impl, displayName) {
    var handler = {
      apply: function(target, thisArg, args) {
        return reflectApply(impl, thisArg, args);
      }
    };
    if (displayName !== undefined) {
      handler.get = function(target, prop, receiver) {
        if (prop === "name") return displayName;
        if (prop === "length") return 0;
        return reflectGet(target, prop, receiver);
      };
    }
    var proxy = new NativeProxy(nativeFn, handler);
    SpoofedStrings.set(proxy, displayName !== undefined
      ? "function " + displayName + "() { [native code] }"
      : nativeStringOf(nativeFn));
    return proxy;
  }

  var fakeToString = new NativeProxy(fnToString, {
    apply: function(target, thisArg, args) {
      var spoofed = reflectApply(mapGet, SpoofedStrings, [thisArg]);
      if (spoofed !== undefined) return spoofed;
      return reflectApply(target, thisArg, args);
    }
  });
  SpoofedStrings.set(fakeToString, nativeStringOf(fnToString));
  var toStringDesc = objGetOwnPropertyDescriptor(Function.prototype, "toString");
  objDefineProperty(Function.prototype, "toString", {
    value: fakeToString,
    writable: toStringDesc ? toStringDesc.writable : true,
    enumerable: toStringDesc ? toStringDesc.enumerable : false,
    configurable: toStringDesc ? toStringDesc.configurable : true
  });

  function findDescriptor(obj, prop) {
    var cur = obj;
    while (cur !== null && cur !== undefined) {
      var desc = objGetOwnPropertyDescriptor(cur, prop);
      if (desc) return { owner: cur, prop: prop, desc: desc };
      cur = objGetPrototypeOf(cur);
    }
    return null;
  }

  function redefineValue(found, impl) {
    objDefineProperty(found.owner, found.prop, {
      value: maskCallable(found.desc.value, impl),
      writable: found.desc.writable,
      enumerable: found.desc.enumerable,
      configurable: found.desc.configurable
    });
  }

  (function installFullscreenEnabledSpoof() {
    var found = findDescriptor(Document.prototype, "fullscreenEnabled");
    if (!found || typeof found.desc.get !== "function") return;
    var nativeGet = found.desc.get;
    objDefineProperty(found.owner, found.prop, {
      configurable: found.desc.configurable,
      enumerable: found.desc.enumerable,
      get: maskCallable(nativeGet, function() {
        return fullscreenEnabled ? true : reflectApply(nativeGet, this, []);
      }),
      set: found.desc.set
    });
  })();

  installFullscreenSpoof();

  var hiddenDesc = objGetOwnPropertyDescriptor(Document.prototype, "hidden");
  var visStateDesc = objGetOwnPropertyDescriptor(Document.prototype, "visibilityState");
  var nativeHiddenGetter = hiddenDesc && hiddenDesc.get;
  var nativeVisStateGetter = visStateDesc && visStateDesc.get;

  function isTabHidden() {
    try {
      if (nativeHiddenGetter) return !!reflectApply(nativeHiddenGetter, document, []);
      if (nativeVisStateGetter) return reflectApply(nativeVisStateGetter, document, []) !== "visible";
    } catch (e) {}
    return false;
  }

  var VISIBILITY_PROPS = ["hidden", "visibilityState", "webkitHidden", "webkitVisibilityState", "mozHidden", "mozVisibilityState", "msHidden", "msVisibilityState"];
  VISIBILITY_PROPS.forEach(function(prop) {
    var found = findDescriptor(Document.prototype, prop);
    if (!found || typeof found.desc.get !== "function") return;
    var returnsHidden = prop === "hidden" || prop.slice(-6) === "Hidden";
    objDefineProperty(found.owner, prop, {
      configurable: found.desc.configurable,
      enumerable: found.desc.enumerable,
      get: maskCallable(found.desc.get, function() {
        return returnsHidden ? false : "visible";
      }),
      set: found.desc.set
    });
  });

  var hasFocusFound = findDescriptor(Document.prototype, "hasFocus");
  if (hasFocusFound && typeof hasFocusFound.desc.value === "function") {
    redefineValue(hasFocusFound, function() { return true; });
  }

  var BLOCKED_EVENTS = ["visibilitychange", "webkitvisibilitychange", "mozvisibilitychange", "msvisibilitychange", "blur", "focus", "focusin", "focusout", "pagehide", "pageshow", "freeze", "resume", "mouseleave", "mouseenter"];

  var evtStopImm = Event.prototype.stopImmediatePropagation;
  var evtStop = Event.prototype.stopPropagation;
  var evtPrevent = Event.prototype.preventDefault;

  function stopEvent(evt) {
    reflectApply(evtStopImm, evt, []);
    reflectApply(evtStop, evt, []);
    reflectApply(evtPrevent, evt, []);
  }

  function nativeListen(target, type, fn, capture) {
    reflectApply(addEventListenerNative, target, [type, fn, capture]);
  }

  function scheduleRafPump() {
    if (!hasPendingRaf()) {
      pumpNativeId = 0;
      pumpTimer = null;
      return;
    }
    if (isTabHidden()) {
      if (pumpNativeId) {
        reflectApply(nativeCAF, window, [pumpNativeId]);
        pumpNativeId = 0;
      }
      if (!pumpTimer) {
        pumpTimer = reflectApply(setTimeoutNative, window, [function() {
          pumpTimer = null;
          if (isTabHidden()) {
            drainRafCallbacks();
            scheduleRafPump();
          }
        }, rafInterval]);
      }
    } else {
      if (pumpTimer) {
        reflectApply(clearTimeoutNative, window, [pumpTimer]);
        pumpTimer = null;
      }
      if (!pumpNativeId) {
        pumpNativeId = reflectApply(nativeRAF, window, [function pump() {
          pumpNativeId = 0;
          drainRafCallbacks();
          scheduleRafPump();
        }]);
      }
    }
  }

  nativeListen(window, "visibilitychange", function() {
    scheduleRafPump();
  }, true);

  BLOCKED_EVENTS.forEach(function(eventName) {
    nativeListen(window, eventName, stopEvent, true);
    nativeListen(document, eventName, stopEvent, true);
  });

  [window, document].forEach(function(target) {
    BLOCKED_EVENTS.forEach(function(eventName) {
      var found = findDescriptor(target, "on" + eventName);
      if (!found || typeof found.desc.set !== "function") return;
      var desc = found.desc;
      objDefineProperty(found.owner, found.prop, {
        configurable: desc.configurable,
        enumerable: desc.enumerable,
        get: desc.get,
        set: maskCallable(desc.set, function() {})
      });
    });
  });

  if (window.BroadcastChannel) {
    var OrigBC = window.BroadcastChannel;
    var bcProto = OrigBC.prototype;
    function bcNative(prop) {
      var f = findDescriptor(bcProto, prop);
      return f && typeof f.desc.value === "function" ? f.desc.value : null;
    }
    var fakeBC = new NativeProxy(OrigBC, {
      construct: function(target, args) {
        var proto = OrigBC.prototype;
        var channel = {
          onmessage: null,
          name: args.length ? args[0] : undefined
        };
        ["postMessage", "close", "addEventListener", "removeEventListener", "dispatchEvent"].forEach(function(m) {
          var native = bcNative(m);
          channel[m] = native ? maskCallable(native, m === "dispatchEvent" ? function() { return true; } : function() {}) : function() {};
        });
        objSetPrototypeOf(channel, proto);
        return channel;
      }
    });
    SpoofedStrings.set(fakeBC, nativeStringOf(OrigBC));
    var bcDesc = objGetOwnPropertyDescriptor(window, "BroadcastChannel");
    objDefineProperty(window, "BroadcastChannel", {
      value: fakeBC,
      writable: bcDesc ? bcDesc.writable : true,
      enumerable: bcDesc ? bcDesc.enumerable : false,
      configurable: bcDesc ? bcDesc.configurable : true
    });
  }

  if (window.PerformanceObserver) {
    var poFound = findDescriptor(PerformanceObserver.prototype, "observe");
    if (poFound && typeof poFound.desc.value === "function") {
      var nativeObserve = poFound.desc.value;
      redefineValue(poFound, function() {
        var options = arguments[0];
        if (options && typeof options === "object") {
          if (options.type === "visibility-state") return;
          var hasEntryTypes = options.entryTypes !== undefined;
          var filtered = null;
          if (hasEntryTypes && options.entryTypes) {
            filtered = [];
            for (var i = 0; i < options.entryTypes.length; i++) {
              if (options.entryTypes[i] !== "visibility-state") filtered.push(options.entryTypes[i]);
            }
          }
          if (filtered && filtered.length === 0 && options.type === undefined) return;
          if (filtered) {
            var copy = {};
            var keys = objKeys(options);
            for (var j = 0; j < keys.length; j++) copy[keys[j]] = options[keys[j]];
            copy.entryTypes = filtered;
            return reflectApply(nativeObserve, this, [copy]);
          }
        }
        return reflectApply(nativeObserve, this, arguments);
      });
    }
  }

  var audioProtos = [];
  ["AudioContext", "webkitAudioContext"].forEach(function(name) {
    var ctor = window[name];
    if (typeof ctor === "function" && ctor.prototype) audioProtos.push(ctor);
  });
  if (audioProtos.length) {
    var stateFound = null;
    for (var i = 0; i < audioProtos.length; i++) {
      stateFound = findDescriptor(audioProtos[i].prototype, "state");
      if (stateFound) break;
    }
    if (stateFound && typeof stateFound.desc.get === "function") {
      var nativeStateGet = stateFound.desc.get;
      objDefineProperty(stateFound.owner, stateFound.prop, {
        configurable: stateFound.desc.configurable,
        enumerable: stateFound.desc.enumerable,
        get: maskCallable(nativeStateGet, function() {
          var isAudio = false;
          for (var j = 0; j < audioProtos.length; j++) {
            if (this instanceof audioProtos[j]) { isAudio = true; break; }
          }
          if (!isAudio) return reflectApply(nativeStateGet, this, []);
          var s = reflectApply(nativeStateGet, this, []);
          return (s === "interrupted" || s === "suspended") ? "running" : s;
        }),
        set: stateFound.desc.set
      });
    }
  }

  var nativeRIC = window.requestIdleCallback;
  if (typeof nativeRIC === "function") {
    var deadlineData = new NativeWeakMap();
    if (window.IdleDeadline) {
      var didTimeoutFound = findDescriptor(IdleDeadline.prototype, "didTimeout");
      if (didTimeoutFound && typeof didTimeoutFound.desc.get === "function") {
        objDefineProperty(didTimeoutFound.owner, didTimeoutFound.prop, {
          configurable: didTimeoutFound.desc.configurable,
          enumerable: didTimeoutFound.desc.enumerable,
          get: maskCallable(didTimeoutFound.desc.get, function() {
            var d = reflectApply(wmGet, deadlineData, [this]);
            return d ? d.didTimeout : false;
          }),
          set: didTimeoutFound.desc.set
        });
      }
      var timeRemainingFound = findDescriptor(IdleDeadline.prototype, "timeRemaining");
      if (timeRemainingFound && typeof timeRemainingFound.desc.value === "function") {
        redefineValue(timeRemainingFound, function() {
          var d = reflectApply(wmGet, deadlineData, [this]);
          if (!d) return 0;
          var left = d.endTime - reflectApply(perfNow, performance, []);
          return left > 0 ? left : 0;
        });
      }
    }

    var ricEntries = objCreate(null);
    var ricIdCounter = 0;
    var ricFound = findDescriptor(window, "requestIdleCallback");
    if (ricFound && typeof ricFound.desc.value === "function") {
      redefineValue(ricFound, function(callback, options) {
        if (typeof callback !== "function") {
          throw new TypeError("Failed to execute 'requestIdleCallback': parameter 1 is not of type 'Function'.");
        }
        var id = ++ricIdCounter;
        var hasTimeout = options && typeof options.timeout === "number";
        var delay = hasTimeout ? options.timeout : 50;
        var timer = reflectApply(setTimeoutNative, window, [function() {
          var entry = ricEntries[id];
          if (!entry) return;
          delete ricEntries[id];
          var deadline;
          if (window.IdleDeadline) {
            deadline = objCreate(IdleDeadline.prototype);
            reflectApply(wmSet, deadlineData, [deadline, {
              didTimeout: hasTimeout,
              endTime: reflectApply(perfNow, performance, []) + 50
            }]);
          } else {
            deadline = {
              didTimeout: hasTimeout,
              timeRemaining: maskCallable(fnToString, function() { return 50; }, "timeRemaining")
            };
          }
          try { reflectApply(entry.cb, window, [deadline]); } catch (e) {}
        }, delay]);
        ricEntries[id] = { cb: callback, timer: timer };
        return id;
      });
    }
    var cicFound = findDescriptor(window, "cancelIdleCallback");
    if (cicFound && typeof cicFound.desc.value === "function") {
      redefineValue(cicFound, function(id) {
        var entry = ricEntries[id];
        if (entry) {
          delete ricEntries[id];
          reflectApply(clearTimeoutNative, window, [entry.timer]);
        }
      });
    }
  }

  var rafCallbacks = objCreate(null);
  var rafIdCounter = 0;
  var rafInterval = 16.67;
  var pumpNativeId = 0;
  var pumpTimer = null;
  var nativeRAF = window.requestAnimationFrame;
  var nativeCAF = window.cancelAnimationFrame;

  function hasPendingRaf() {
    return objKeys(rafCallbacks).length > 0;
  }

  function drainRafCallbacks() {
    var now = reflectApply(perfNow, performance, []);
    var ids = objKeys(rafCallbacks);
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      var cb = rafCallbacks[id];
      delete rafCallbacks[id];
      if (cb) {
        try { reflectApply(cb, window, [now]); } catch (e) {}
      }
    }
  }

  var rafFound = findDescriptor(window, "requestAnimationFrame");
  if (rafFound && typeof rafFound.desc.value === "function") {
    redefineValue(rafFound, function(callback) {
      if (typeof callback !== "function") {
        throw new TypeError("Failed to execute 'requestAnimationFrame': parameter 1 is not of type 'Function'.");
      }
      var id = ++rafIdCounter;
      rafCallbacks[id] = callback;
      scheduleRafPump();
      return id;
    });
  }

  var cafFound = findDescriptor(window, "cancelAnimationFrame");
  if (cafFound && typeof cafFound.desc.value === "function") {
    redefineValue(cafFound, function(id) {
      delete rafCallbacks[id];
    });
  }

})();
