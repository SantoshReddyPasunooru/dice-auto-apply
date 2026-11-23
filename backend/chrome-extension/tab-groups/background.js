// Groups this window's own tabs by status. Never reaches out anywhere itself -- it only
// acts when the backend (via a content-script relay) tells it the current job->status
// mapping for this customer's own tabs. Scoped to the SENDER's windowId throughout, so
// even if this customer's browser process ever opens a second window (e.g. a sign-in
// popup), this only ever touches the window the message actually came from.

function urlMatches(tabUrl, targetUrl) {
  if (!tabUrl || !targetUrl) return false;
  if (tabUrl === targetUrl) return true;
  const strip = (value) => value.replace(/[?#].*$/, '').replace(/\/$/, '');
  return strip(tabUrl) === strip(targetUrl);
}

async function ensureGroup(windowId, title, color) {
  const existing = await chrome.tabGroups.query({ windowId, title });
  if (existing.length) return existing[0].id;
  return null; // created lazily once we actually have tabs to put in it
}

async function syncTabGroups(windowId, groups) {
  const tabs = await chrome.tabs.query({ windowId });
  for (const group of groups) {
    const matchedTabIds = tabs
      .filter((tab) => (group.urls || []).some((url) => urlMatches(tab.url, url)))
      .map((tab) => tab.id);
    if (!matchedTabIds.length) continue;
    let groupId = await ensureGroup(windowId, group.title, group.color);
    if (groupId == null) {
      groupId = await chrome.tabs.group({ tabIds: matchedTabIds });
      await chrome.tabGroups.update(groupId, { title: group.title, color: group.color });
    } else {
      // Tabs already in groupId are a no-op; tabs in a DIFFERENT group move over --
      // chrome.tabs.group always moves a tab into exactly the group requested.
      const current = await chrome.tabs.query({ windowId, groupId });
      const currentIds = new Set(current.map((tab) => tab.id));
      const toMove = matchedTabIds.filter((id) => !currentIds.has(id));
      if (toMove.length) await chrome.tabs.group({ groupId, tabIds: toMove });
    }
  }
}

async function focusGroup(windowId, groups, focusKey, focusUrl, collapseOthers) {
  if (!focusKey) return;
  const target = groups.find((group) => group.key === focusKey);
  if (!target) return;
  const targetGroups = await chrome.tabGroups.query({ windowId, title: target.title });
  if (!targetGroups.length) return;
  const targetGroupId = targetGroups[0].id;
  await chrome.tabGroups.update(targetGroupId, { collapsed: false });
  if (collapseOthers) {
    const allGroups = await chrome.tabGroups.query({ windowId });
    for (const group of allGroups) {
      if (group.id !== targetGroupId) await chrome.tabGroups.update(group.id, { collapsed: true }).catch(() => {});
    }
  }
  const tabsInGroup = await chrome.tabs.query({ windowId, groupId: targetGroupId });
  if (!tabsInGroup.length) return;
  const wanted = focusUrl ? tabsInGroup.find((tab) => urlMatches(tab.url, focusUrl)) : null;
  const tab = wanted || tabsInGroup[0];
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(windowId, { focused: true });
}

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.action !== 'sync-tab-groups') return undefined;
  const windowId = sender?.tab?.windowId;
  if (windowId == null) return undefined;
  const groups = Array.isArray(message.groups) ? message.groups : [];
  return (async () => {
    try {
      await syncTabGroups(windowId, groups);
      if (message.focusGroup) await focusGroup(windowId, groups, message.focusGroup, message.focusUrl, Boolean(message.collapseOthers));
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  })();
});
