const COMPOSE_SCRIPT_ID = 'image-compressor-compose-v1';
const COMPOSE_FILES = ['scripts/shared.js', 'scripts/composeContentScript.js'];
const { DEFAULT_QUALITY, MIN_QUALITY } = globalThis.imageCompressorShared;
const MAX_ATTACHMENT_PIXELS = 110000000;
const MENU_PARENT_ID = 'image-compressor-menu-parent-v1';
const PROTECTION_MENU_ID = 'image-compressor-protection-v2';
const SIZE_CONTROLS_MENU_ID = 'image-compressor-size-controls-v1';
const NATIVE_SIZE_MENU_ID = 'image-compressor-native-size-v2';
const SETTINGS_SEPARATOR_ID = 'image-compressor-settings-separator-v1';
const SETTINGS_MENU_ID = 'image-compressor-settings-v1';
const MENU_MESSAGE_TYPES = {
  [PROTECTION_MENU_ID]: 'toggleContextImageProtection',
  [SIZE_CONTROLS_MENU_ID]: 'showContextImageSizeControls',
  [NATIVE_SIZE_MENU_ID]: 'restoreContextImageNativeSize'
};
const settingsTabs = new Map();
const settingsTabsReturning = new Set();
const settingsTabsClosing = new Set();
const SETTINGS_TABS_STORAGE_KEY = 'settingsTabs';
let settingsTabsWrites = Promise.resolve();
const settingsTabsReady = browser.storage.session.get(SETTINGS_TABS_STORAGE_KEY).then(data => {
  const savedTabs = data[SETTINGS_TABS_STORAGE_KEY];
  if (!Array.isArray(savedTabs)) return;

  for (const [tabId, sourceTab] of savedTabs) {
    if (!Number.isInteger(tabId)) continue;
    if (
      sourceTab === null
      || Number.isInteger(sourceTab?.tabId)
      || Number.isInteger(sourceTab?.settingsWindowId)
    ) {
      settingsTabs.set(tabId, sourceTab);
    }
  }
}).catch(error => {
  console.warn('Settings tabs could not be restored:', error);
});

function persistSettingsTabs() {
  settingsTabsWrites = settingsTabsWrites.catch(error => {
    console.warn('Settings tab state could not be saved:', error);
  }).then(() =>
    browser.storage.session.set({
      [SETTINGS_TABS_STORAGE_KEY]: [...settingsTabs]
    })
  );
  return settingsTabsWrites;
}

async function closeSettingsTabs(shouldClose) {
  await settingsTabsReady;
  let changed = false;
  for (const [settingsTabId, settingsTab] of settingsTabs) {
    if (
      !shouldClose(settingsTabId, settingsTab)
      || settingsTabsReturning.has(settingsTabId)
      || settingsTabsClosing.has(settingsTabId)
    ) continue;

    settingsTabsClosing.add(settingsTabId);
    try {
      await browser.tabs.remove(settingsTabId);
      settingsTabs.delete(settingsTabId);
      changed = true;
    } catch (error) {
      console.warn('Settings tab could not be closed:', error);
    } finally {
      settingsTabsClosing.delete(settingsTabId);
    }
  }

  if (changed) {
    try {
      await persistSettingsTabs();
    } catch (error) {
      console.warn('Settings tab state could not be saved:', error);
    }
  }
}

const contextMenusReady = (async () => {
  await browser.menus.removeAll();

  await browser.menus.create({
    id: MENU_PARENT_ID,
    title: browser.i18n.getMessage('extensionName'),
    contexts: ['image']
  });

  await browser.menus.create({
    id: PROTECTION_MENU_ID,
    title: browser.i18n.getMessage('compressionProtection'),
    parentId: MENU_PARENT_ID,
    icons: { 16: 'ui/icons/checkbox-empty.svg' },
    contexts: ['image']
  });

  await browser.menus.create({
    id: NATIVE_SIZE_MENU_ID,
    title: browser.i18n.getMessage('restoreNativeSize'),
    parentId: MENU_PARENT_ID,
    contexts: ['image']
  });

  await browser.menus.create({
    id: SIZE_CONTROLS_MENU_ID,
    title: browser.i18n.getMessage('adjustImageSize'),
    parentId: MENU_PARENT_ID,
    contexts: ['image']
  });

  await browser.menus.create({
    id: SETTINGS_SEPARATOR_ID,
    type: 'separator',
    parentId: MENU_PARENT_ID,
    contexts: ['image']
  });

  await browser.menus.create({
    id: SETTINGS_MENU_ID,
    title: browser.i18n.getMessage('openSettings'),
    parentId: MENU_PARENT_ID,
    contexts: ['image']
  });
})();

async function hideAllMenus() {
  await Promise.all([
    MENU_PARENT_ID,
    SIZE_CONTROLS_MENU_ID,
    PROTECTION_MENU_ID,
    NATIVE_SIZE_MENU_ID,
    SETTINGS_SEPARATOR_ID,
    SETTINGS_MENU_ID
  ].map(id => browser.menus.update(id, { visible: false })));
  await browser.menus.refresh();
}

browser.menus.onShown.addListener(async (info, tab) => {
  await contextMenusReady;
  if (!Number.isInteger(tab?.id)) return;

  const composeTabs = await browser.tabs.query({
    type: 'messageCompose',
    windowId: tab.windowId
  });
  const isComposeTab = composeTabs.some(composeTab => composeTab.id === tab.id);
  if (!isComposeTab) {
    await hideAllMenus();
    return;
  }

  try {
    const state = await browser.tabs.sendMessage(tab.id, {
      type: 'getContextImageProtection'
    });
    const isProtected = state?.protected === true;
    const isUnprotected = state?.protected === false;
    const shouldRestoreNativeSize = isUnprotected && state?.nonNativeSize === true;
    await browser.menus.update(MENU_PARENT_ID, { visible: isProtected || isUnprotected });
    await browser.menus.update(SIZE_CONTROLS_MENU_ID, { visible: true, enabled: isUnprotected });
    await browser.menus.update(PROTECTION_MENU_ID, {
      visible: isProtected || isUnprotected,
      icons: {
        16: isProtected ? 'ui/icons/checkbox-checked.svg' : 'ui/icons/checkbox-empty.svg'
      }
    });
    await browser.menus.update(NATIVE_SIZE_MENU_ID, { visible: true, enabled: shouldRestoreNativeSize });
    await browser.menus.update(SETTINGS_SEPARATOR_ID, { visible: true });
    await browser.menus.update(SETTINGS_MENU_ID, { visible: true });
    await browser.menus.refresh();
  } catch {
    await hideAllMenus();
  }
});

async function openSettingsTab(sourceTab) {
  await settingsTabsReady;
  const settingsUrl = new URL(browser.runtime.getURL('ui/options.html'));
  settingsUrl.searchParams.set('returnTabId', String(sourceTab.id));
  if (Number.isInteger(sourceTab.windowId)) {
    settingsUrl.searchParams.set('returnWindowId', String(sourceTab.windowId));
  }
  const settingsTab = await browser.tabs.create({
    url: settingsUrl.href,
    active: false
  });
  if (!Number.isInteger(settingsTab?.id)) {
    throw new Error('The settings tab could not be identified.');
  }

  settingsTabs.set(settingsTab.id, {
    tabId: sourceTab.id,
    windowId: sourceTab.windowId,
    settingsWindowId: settingsTab.windowId
  });
  await persistSettingsTabs();
  if (Number.isInteger(settingsTab.windowId)) {
    await browser.windows.update(settingsTab.windowId, { focused: true });
  }
  await browser.tabs.update(settingsTab.id, { active: true });
}

async function registerSettingsTab(settingsTabId, settingsWindowId) {
  await settingsTabsReady;
  if (!settingsTabs.has(settingsTabId)) {
    settingsTabs.set(settingsTabId, { settingsWindowId });
  }
  await persistSettingsTabs();
}

async function returnFromSettings(settingsTabId, sourceTabId, sourceWindowId) {
  await settingsTabsReady;
  const registeredSource = settingsTabs.get(settingsTabId);
  const tabId = Number.isInteger(registeredSource?.tabId)
    ? registeredSource.tabId
    : sourceTabId;
  if (!Number.isInteger(tabId) || tabId < 0) return;
  const windowId = Number.isInteger(registeredSource?.windowId)
    ? registeredSource.windowId
    : sourceWindowId;
  settingsTabs.set(settingsTabId, {
    tabId,
    windowId,
    settingsWindowId: registeredSource?.settingsWindowId
  });

  settingsTabsReturning.add(settingsTabId);
  try {
    if (Number.isInteger(windowId)) {
      await browser.windows.update(windowId, { focused: true });
    }
    await browser.tabs.update(tabId, { active: true });
    await browser.tabs.remove(settingsTabId);
  } catch (error) {
    settingsTabsReturning.delete(settingsTabId);
    throw error;
  }
  settingsTabsReturning.delete(settingsTabId);
  settingsTabs.delete(settingsTabId);
  await persistSettingsTabs();
}

async function closeSettingsTab(settingsTabId) {
  await settingsTabsReady;
  settingsTabsReturning.add(settingsTabId);
  try {
    await browser.tabs.remove(settingsTabId);
  } catch (error) {
    settingsTabsReturning.delete(settingsTabId);
    throw error;
  }
  settingsTabsReturning.delete(settingsTabId);
  settingsTabs.delete(settingsTabId);
  await persistSettingsTabs();
}

browser.runtime.onConnect.addListener(port => {
  if (port.name !== 'image-compressor-settings-actions') return;

  port.onMessage.addListener(message => {
    const settingsTabId = port.sender?.tab?.id;
    if (!Number.isInteger(settingsTabId)) return;

    if (message?.type === 'registerSettingsTab') {
      void registerSettingsTab(settingsTabId, port.sender.tab.windowId).catch(error => {
        console.warn('Settings tab could not be registered:', error);
      });
      return;
    }

    if (message?.type === 'returnFromSettings') {
      void returnFromSettings(
        settingsTabId,
        message.returnTabId,
        message.returnWindowId
      ).catch(error => {
        console.warn('The previous tab could not be activated:', error);
      });
      return;
    }

    if (message?.type === 'closeSettingsTab') {
      void closeSettingsTab(settingsTabId).catch(error => {
        console.warn('Settings tab could not be closed:', error);
      });
    }
  });
});

browser.tabs.onActivated.addListener(({ tabId }) => {
  return closeSettingsTabs(settingsTabId => settingsTabId !== tabId);
});

browser.windows.onFocusChanged.addListener(windowId => {
  if (windowId === browser.windows.WINDOW_ID_NONE) return;
  return closeSettingsTabs((settingsTabId, settingsTab) =>
    settingsTabId !== undefined
    && Number.isInteger(settingsTab?.settingsWindowId)
    && settingsTab.settingsWindowId !== windowId
  );
});

browser.tabs.onRemoved.addListener(async tabId => {
  await settingsTabsReady;
  settingsTabsReturning.delete(tabId);
  settingsTabsClosing.delete(tabId);
  if (!settingsTabs.delete(tabId)) return;
  try {
    await persistSettingsTabs();
  } catch (error) {
    console.warn('Settings tab state could not be saved:', error);
  }
});

browser.menus.onClicked.addListener(async (info, tab) => {
  await contextMenusReady;
  if (!Number.isInteger(tab?.id)) return;

  if (info.menuItemId === SETTINGS_MENU_ID) {
    try {
      await openSettingsTab(tab);
    } catch (error) {
      console.warn('Settings could not be opened:', error);
    }
    return;
  }

  const messageType = MENU_MESSAGE_TYPES[info.menuItemId];
  if (!messageType) return;

  try {
    await browser.tabs.sendMessage(tab.id, { type: messageType });
  } catch (error) {
    console.warn('Image protection could not be changed:', error);
  }
});

function getImageMimeType(file, name) {
  const fileType = file.type.toLowerCase();
  if (fileType === 'image/jpeg' || fileType === 'image/png') return fileType;

  const extension = name.toLowerCase().match(/\.(jpe?g|png)$/)?.[1];
  if (extension === 'jpg' || extension === 'jpeg') return 'image/jpeg';
  if (extension === 'png') return 'image/png';
  return null;
}

function makeProcessingIssue(file, reason, detail) {
  return { file, reason, ...(detail ? { detail: String(detail) } : {}) };
}

async function compressImageAttachment(tabId, attachment, quality) {
  if (quality >= 1) return false;

  let bitmap;
  let name = attachment.name || 'attachment';
  try {
    const file = await browser.compose.getAttachmentFile(attachment.id);
    name = attachment.name || file.name;
    const mimeType = getImageMimeType(file, name);
    if (!mimeType) return false;

    bitmap = await createImageBitmap(file);
    if (bitmap.width * bitmap.height > MAX_ATTACHMENT_PIXELS) {
      return makeProcessingIssue(name, 'processingReasonPixelLimit', Math.round(MAX_ATTACHMENT_PIXELS / 1000000));
    }

    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    if (!context) return makeProcessingIssue(name, 'processingReasonCanvasUnavailable');

    context.drawImage(bitmap, 0, 0);
    const blob = await canvas.convertToBlob({
      type: mimeType,
      ...(mimeType === 'image/jpeg' ? { quality: Math.min(0.95, quality) } : {})
    });
    if (blob.size >= file.size) return false;

    const compressedFile = new File([blob], name, {
      type: mimeType,
      lastModified: file.lastModified
    });
    await browser.compose.updateAttachment(tabId, attachment.id, {
      file: compressedFile,
      name
    });
    return false;
  } catch (error) {
    console.warn(`Image attachment could not be compressed: ${name}`, error);
    return makeProcessingIssue(name, 'processingReasonProcessingFailed', error?.message || error);
  } finally {
    bitmap?.close();
  }
}

async function compressImageAttachments(tabId, quality) {
  try {
    const attachments = await browser.compose.listAttachments(tabId);
    const issues = [];
    for (const attachment of attachments) {
      const issue = await compressImageAttachment(tabId, attachment, quality);
      if (issue) issues.push(issue);
    }
    return issues;
  } catch (error) {
    console.warn('Image attachments could not be processed:', error);
    return [makeProcessingIssue(
      browser.i18n.getMessage('processingFileAttachments'),
      'processingReasonAttachmentsUnavailable',
      error?.message || error
    )];
  }
}

async function notifySendProcessingWarning(tabId, issues) {
  try {
    const details = issues.map(issue => {
      const reason = browser.i18n.getMessage(issue.reason, issue.detail ? [issue.detail] : undefined);
      return `${issue.file}: ${reason || issue.reason}`;
    });
    await browser.notifications.create(`image-compressor-warning-${tabId}`, {
      type: 'basic',
      iconUrl: browser.runtime.getURL('ui/icons/icon-96.png'),
      title: browser.i18n.getMessage('sendProcessingWarningTitle'),
      message: `${browser.i18n.getMessage('sendProcessingWarningMessage')}\n${details.join('\n')}`
    });
  } catch (error) {
    console.warn('Image processing warning could not be displayed:', error);
  }
}

async function registerComposeScript() {
  try {
    await browser.scripting.compose.registerScripts([{
      id: COMPOSE_SCRIPT_ID,
      js: COMPOSE_FILES,
      runAt: 'document_idle'
    }]);
  } catch (error) {
    const message = String(error?.message || error);
    if (!/already registered|already exists/i.test(message)) throw error;
  }
}

// A failed registration is non-fatal: sending injects the script explicitly.
const registrationPromise = registerComposeScript().catch(error => {
  console.warn('Compose script registration failed:', error);
});

async function injectComposeTab(tabId) {
  if (!Number.isInteger(tabId)) return;

  await browser.scripting.executeScript({
    target: { tabId },
    files: COMPOSE_FILES
  });
}

async function injectOpenComposeTabs() {
  const tabs = await browser.tabs.query({ type: 'messageCompose' });
  await Promise.allSettled(tabs.map(tab => injectComposeTab(tab.id)));
}

async function sendPrepareSend(tab) {
  if (!Number.isInteger(tab?.id)) return { cancel: false };

  const issues = [];
  try {
    const settings = await browser.storage.local.get(['quality', 'compressImageAttachments']);
    const quality = Number.isFinite(settings.quality)
      ? Math.min(1, Math.max(MIN_QUALITY, settings.quality))
      : DEFAULT_QUALITY;

    await registrationPromise;
    await injectComposeTab(tab.id);

    const inlineResult = await browser.tabs.sendMessage(tab.id, {
      type: 'prepareSend',
      quality
    });
    if (Array.isArray(inlineResult?.failures)) issues.push(...inlineResult.failures);
    else if (inlineResult?.failed === true) {
      issues.push(makeProcessingIssue(
        browser.i18n.getMessage('processingFileInlineImages'),
        'processingReasonDetailsUnavailable'
      ));
    }
    if (settings.compressImageAttachments === true) {
      issues.push(...await compressImageAttachments(tab.id, quality));
    }

    const details = await browser.compose.getComposeDetails(tab.id);
    const result = { cancel: false };
    if (details?.isPlainText === false && typeof details.body === 'string') {
      await browser.compose.setComposeDetails(tab.id, { body: details.body });
      result.details = { body: details.body };
    }
    if (issues.length) await notifySendProcessingWarning(tab.id, issues);
    return result;
  } catch (error) {
    console.warn('Pre-send image recomputation failed:', error);
    issues.push(makeProcessingIssue(
      browser.i18n.getMessage('processingFileMessage'),
      'processingReasonUnexpected',
      error?.message || error
    ));
    await notifySendProcessingWarning(tab.id, issues);
  }

  return { cancel: false };
}

browser.compose.onBeforeSend.addListener(sendPrepareSend);
browser.runtime.onInstalled.addListener(injectOpenComposeTabs);
browser.runtime.onStartup.addListener(injectOpenComposeTabs);
