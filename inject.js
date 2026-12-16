(function() {
  "use strict";

  var isLoaded = false;
  var FLAG = "pvb";
  var disableFullscreen = false;

  function loadMainScript() {
    if (isLoaded) return;
    try {
      var xhr = new XMLHttpRequest();
      xhr.open("GET", browser.runtime.getURL("main.js"), false);
      xhr.send(null);
      if (!xhr.responseText) return;
      isLoaded = true;

      var script = document.createElement("script");
      script.textContent = xhr.responseText;
      (document.head || document.documentElement).appendChild(script);
      script.remove();
      window.postMessage({ source: "pvb-extension", action: "fullscreen-setting", enabled: disableFullscreen }, "*");
    } catch (e) {
      isLoaded = false;
    }
  }

  function sendFullscreenSetting() {
    window.postMessage({ source: "pvb-extension", action: "fullscreen-setting", enabled: disableFullscreen }, "*");
  }

  function getFlag() {
    try { return window.sessionStorage.getItem(FLAG); } catch (e) { return null; }
  }

  function setFlag(value) {
    try {
      if (value === null) window.sessionStorage.removeItem(FLAG);
      else window.sessionStorage.setItem(FLAG, value);
    } catch (e) {}
  }

  var injected = false;
  if (getFlag() !== "0") {
    loadMainScript();
    injected = isLoaded;
  }

  browser.storage.local.get({ enabled: true }, function(result) {
    var enabled = result.enabled !== false;
    disableFullscreen = result.disableFullscreen === true;
    sendFullscreenSetting();
    if (enabled) {
      if (getFlag() === "0") {
        setFlag(null);
        loadMainScript();
      }
    } else {
      if (injected || getFlag() !== "0") {
        setFlag("0");
        if (injected) location.reload();
      }
    }
  });

  browser.runtime.onMessage.addListener(function(request) {
    if (request.action === 'fullscreen-toggle') {
      disableFullscreen = request.enabled === true;
      sendFullscreenSetting();
      return;
    }
    if (request.action === 'toggle') {
      if (request.enabled) {
        setFlag(null);
        loadMainScript();
      } else {
        setFlag("0");
        location.reload();
      }
    }
  });
})();
