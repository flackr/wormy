// main.js handles service worker registration and update prompts.

(function() {
  if (!('serviceWorker' in navigator)) {
    return;
  }

  var UPDATE_CHECK_COOLDOWN_MS = 60 * 1000;
  var hadController = Boolean(navigator.serviceWorker.controller);
  var activeRegistration = null;
  var reloadRequested = false;
  var reloading = false;
  var dismissedWorker = null;
  var bannerEl = null;
  var reloadBtn = null;
  var lastUpdateCheck = 0;

  function triggerReload() {
    if (reloading) {
      return;
    }
    reloading = true;
    window.location.reload();
  }

  function hideBanner() {
    if (bannerEl && bannerEl.parentNode) {
      bannerEl.parentNode.removeChild(bannerEl);
    }
    bannerEl = null;
    reloadBtn = null;
  }

  function applyUpdate() {
    if (reloadBtn) {
      reloadBtn.disabled = true;
      reloadBtn.textContent = 'Reloading...';
    }
    reloadRequested = true;
    var waiting = activeRegistration && activeRegistration.waiting;
    if (waiting) {
      waiting.postMessage({ type: 'SKIP_WAITING' });
    } else {
      triggerReload();
    }
  }

  function showUpdateBanner(worker) {
    if (worker && dismissedWorker === worker) {
      return;
    }
    if (bannerEl) {
      return;
    }

    bannerEl = document.createElement('div');
    bannerEl.id = 'sw-update-banner';
    bannerEl.className = 'sw-update-banner';
    bannerEl.setAttribute('role', 'status');
    bannerEl.setAttribute('aria-live', 'polite');

    var text = document.createElement('span');
    text.className = 'sw-update-text';
    text.textContent = 'A new version of Wormy is available.';

    var actions = document.createElement('div');
    actions.className = 'sw-update-actions';

    reloadBtn = document.createElement('button');
    reloadBtn.type = 'button';
    reloadBtn.className = 'sw-update-reload';
    reloadBtn.textContent = 'Reload';
    reloadBtn.addEventListener('click', applyUpdate);

    var dismissBtn = document.createElement('button');
    dismissBtn.type = 'button';
    dismissBtn.className = 'sw-update-dismiss';
    dismissBtn.setAttribute('aria-label', 'Dismiss update notice');
    dismissBtn.textContent = '\u00d7';
    dismissBtn.addEventListener('click', function() {
      dismissedWorker = worker || (activeRegistration && activeRegistration.waiting) || true;
      hideBanner();
    });

    actions.appendChild(reloadBtn);
    actions.appendChild(dismissBtn);
    bannerEl.appendChild(text);
    bannerEl.appendChild(actions);
    document.body.appendChild(bannerEl);
  }

  function watchInstallingWorker(worker) {
    if (!worker) {
      return;
    }
    worker.addEventListener('statechange', function() {
      if (worker.state === 'installed' && navigator.serviceWorker.controller) {
        showUpdateBanner(worker);
      }
    });
  }

  function checkForUpdates() {
    if (!activeRegistration) {
      return;
    }
    var now = Date.now();
    if (now - lastUpdateCheck < UPDATE_CHECK_COOLDOWN_MS) {
      return;
    }
    lastUpdateCheck = now;
    activeRegistration.update().catch(function() {
      // Ignore update errors while offline.
    });
  }

  navigator.serviceWorker.addEventListener('controllerchange', function() {
    if (reloadRequested) {
      triggerReload();
    } else if (hadController) {
      showUpdateBanner(null);
    } else {
      hadController = true;
    }
  });

  document.addEventListener('visibilitychange', function() {
    if (document.visibilityState === 'visible') {
      checkForUpdates();
    }
  });

  window.addEventListener('load', function() {
    navigator.serviceWorker.register('sw.js').then(function(registration) {
      activeRegistration = registration;
      lastUpdateCheck = Date.now();
      console.log('ServiceWorker registration successful with scope: ', registration.scope);

      if (registration.waiting && navigator.serviceWorker.controller) {
        showUpdateBanner(registration.waiting);
      }
      if (registration.installing) {
        watchInstallingWorker(registration.installing);
      }
      registration.addEventListener('updatefound', function() {
        watchInstallingWorker(registration.installing);
      });
    }, function(err) {
      console.log('ServiceWorker registration failed: ', err);
    });
  });
})();
