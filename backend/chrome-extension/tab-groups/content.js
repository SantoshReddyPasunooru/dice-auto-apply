// Relays one specific message shape from the page to the background service worker.
// The backend is the only thing that ever posts this message (via Playwright's
// page.evaluate, run against a tab it already controls) -- this never listens for or
// reacts to anything the employer's own page script does.
window.addEventListener('message', (event) => {
  if (event.source !== window) return;
  const data = event.data;
  if (!data || data.source !== 'dice-apply-automation' || data.action !== 'sync-tab-groups') return;
  chrome.runtime.sendMessage({ action: 'sync-tab-groups', groups: data.groups, focusGroup: data.focusGroup, focusUrl: data.focusUrl, collapseOthers: data.collapseOthers })
    .then((result) => {
      // Round-trip reply so the automation side (which otherwise has no way to observe
      // the tab strip -- Playwright/CDP exposes no tab-group state at all) can confirm
      // this actually ran, keyed by the same id the caller provided.
      if (data.id) window.postMessage({ source: 'dice-apply-automation', action: 'sync-tab-groups-result', id: data.id, result }, '*');
    })
    .catch((error) => {
      if (data.id) window.postMessage({ source: 'dice-apply-automation', action: 'sync-tab-groups-result', id: data.id, result: { ok: false, error: error.message } }, '*');
    });
});
