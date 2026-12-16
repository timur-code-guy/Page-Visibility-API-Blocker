document.addEventListener('DOMContentLoaded', function() {
  const toggleBtn = document.getElementById('toggleBtn');
  const fullscreenToggle = document.getElementById('fullscreenToggle');
  const domain = document.getElementById('domain');

  function updateUI(enabled) {
    toggleBtn.className = enabled ? 'toggle-btn on' : 'toggle-btn off';
    document.body.classList.toggle('enabled', enabled);
    fullscreenToggle.disabled = !enabled;
    fullscreenToggle.closest('.switch-row').classList.toggle('disabled', !enabled);
  }

  function updateFullscreenUI(enabled) {
    fullscreenToggle.checked = enabled;
    fullscreenToggle.setAttribute('aria-checked', String(enabled));
  }

  function sendTabMessage(tabId, message) {
    try {
      const pending = browser.tabs.sendMessage(tabId, message);
      if (pending && typeof pending.catch === 'function') pending.catch(function() {});
    } catch (e) {}
  }

  browser.tabs.query({ active: true, currentWindow: true }, function(tabs) {
    if (tabs && tabs[0] && tabs[0].url) {
      try {
        const url = new URL(tabs[0].url);
        if (url.hostname) {
          domain.textContent = url.hostname;
        } else {
          domain.textContent = 'No active site';
        }
      } catch (e) {
        domain.textContent = 'No active site';
      }
    } else {
      domain.textContent = 'No active site';
    }
  });

  browser.storage.local.get({ enabled: true, disableFullscreen: false }, function(result) {
    const enabled = result.enabled !== false;
    const fullscreenEnabled = enabled && result.disableFullscreen === true;
    updateUI(enabled);
    updateFullscreenUI(fullscreenEnabled);
    if (!enabled && result.disableFullscreen === true) {
      browser.storage.local.set({ disableFullscreen: false }, function() {
        browser.tabs.query({}, function(tabs) {
          tabs.forEach(function(tab) {
            sendTabMessage(tab.id, { action: 'fullscreen-toggle', enabled: false });
          });
        });
      });
    }
  });

  fullscreenToggle.addEventListener('change', function() {
    const enabled = fullscreenToggle.checked;
    browser.storage.local.set({ disableFullscreen: enabled }, function() {
      updateFullscreenUI(enabled);
      browser.tabs.query({}, function(tabs) {
        tabs.forEach(function(tab) {
          sendTabMessage(tab.id, { action: 'fullscreen-toggle', enabled: enabled });
        });
      });
    });
  });

  toggleBtn.addEventListener('click', function() {
    browser.storage.local.get('enabled', function(result) {
      const current = result.enabled !== false;
      const newState = !current;
      browser.storage.local.set({ enabled: newState }, function() {
        updateUI(newState);
        function notifyTabs() {
          browser.tabs.query({}, function(tabs) {
            tabs.forEach(function(tab) {
              sendTabMessage(tab.id, { action: 'toggle', enabled: newState });
              sendTabMessage(tab.id, { action: 'fullscreen-toggle', enabled: newState && fullscreenToggle.checked });
              browser.tabs.reload(tab.id);
            });
          });
        }
        if (!newState) {
          browser.storage.local.set({ disableFullscreen: false }, notifyTabs);
          updateFullscreenUI(false);
        } else {
          notifyTabs();
        }
      });
    });
  });
});

