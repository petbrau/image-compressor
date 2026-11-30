const COMPOSE_SCRIPT_ID = 'image-compressor-compose-v1';
const COMPOSE_FILES = ['scripts/composeContentScript.js'];
const MAX_ATTACHMENT_PIXELS = 110000000;
const MENU_PARENT_ID = 'image-compressor-menu-parent-v1';
const PROTECTION_MENU_ID = 'image-compressor-protection-v2';
const SIZE_CONTROLS_MENU_ID = 'image-compressor-size-controls-v1';
const NATIVE_SIZE_MENU_ID = 'image-compressor-native-size-v2';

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
})();

browser.menus.onShown.addListener(async (info, tab) => {
  await contextMenusReady;
  if (!Number.isInteger(tab?.id)) return;

  const composeTabs = await browser.tabs.query({
    type: 'messageCompose',
    windowId: tab.windowId
  });
  const isComposeTab = composeTabs.some(composeTab => composeTab.id === tab.id);
  if (!isComposeTab) {
    await browser.menus.update(MENU_PARENT_ID, { visible: false });
    await browser.menus.update(SIZE_CONTROLS_MENU_ID, { visible: false });
    await browser.menus.update(PROTECTION_MENU_ID, { visible: false });
    await browser.menus.update(NATIVE_SIZE_MENU_ID, { visible: false });
    await browser.menus.refresh();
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
    await browser.menus.refresh();
  } catch {
    await browser.menus.update(MENU_PARENT_ID, { visible: false });
    await browser.menus.update(SIZE_CONTROLS_MENU_ID, { visible: false });
    await browser.menus.update(PROTECTION_MENU_ID, { visible: false });
    await browser.menus.update(NATIVE_SIZE_MENU_ID, { visible: false });
    await browser.menus.refresh();
  }
});

browser.menus.onClicked.addListener(async (info, tab) => {
  await contextMenusReady;
  if (!Number.isInteger(tab?.id)) return;

  const messageType = info.menuItemId === PROTECTION_MENU_ID
    ? 'toggleContextImageProtection'
    : info.menuItemId === SIZE_CONTROLS_MENU_ID
      ? 'showContextImageSizeControls'
      : info.menuItemId === NATIVE_SIZE_MENU_ID
        ? 'restoreContextImageNativeSize'
        : null;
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

// Returns true when processing failed.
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
    if (bitmap.width * bitmap.height > MAX_ATTACHMENT_PIXELS) return false;

    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    if (!context) return true;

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
    return true;
  } finally {
    bitmap?.close();
  }
}

async function compressImageAttachments(tabId, quality) {
  try {
    const attachments = await browser.compose.listAttachments(tabId);
    let failed = false;
    for (const attachment of attachments) {
      if (await compressImageAttachment(tabId, attachment, quality)) failed = true;
    }
    return failed;
  } catch (error) {
    console.warn('Image attachments could not be processed:', error);
    return true;
  }
}

async function notifySendProcessingWarning(tabId) {
  try {
    await browser.notifications.create(`image-compressor-warning-${tabId}`, {
      type: 'basic',
      iconUrl: browser.runtime.getURL('ui/icons/icon-96.png'),
      title: browser.i18n.getMessage('sendProcessingWarningTitle'),
      message: browser.i18n.getMessage('sendProcessingWarningMessage')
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

const registrationPromise = registerComposeScript();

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

  try {
    const settings = await browser.storage.local.get(['quality', 'compressImageAttachments']);
    const quality = typeof settings.quality === 'number'
      ? Math.min(1, Math.max(0.3, settings.quality))
      : 0.60;

    try {
      await registrationPromise;
      await injectComposeTab(tab.id);
    } catch (error) {
      console.warn('Compose script registration or injection failed; retrying injection:', error);
      await browser.scripting.executeScript({
        target: { tabId: tab.id },
        files: COMPOSE_FILES
      });
    }

    const inlineResult = await browser.tabs.sendMessage(tab.id, {
      type: 'prepareSend',
      quality
    });
    let processingFailed = inlineResult?.failed === true;
    if (settings.compressImageAttachments === true) {
      processingFailed = await compressImageAttachments(tab.id, quality) || processingFailed;
    }

    const details = await browser.compose.getComposeDetails(tab.id);
    const result = { cancel: false };
    if (details?.isPlainText === false && typeof details.body === 'string') {
      await browser.compose.setComposeDetails(tab.id, { body: details.body });
      result.details = { body: details.body };
    }
    if (processingFailed) await notifySendProcessingWarning(tab.id);
    return result;
  } catch (error) {
    console.warn('Pre-send image recomputation failed:', error);
    await notifySendProcessingWarning(tab.id);
  }

  return { cancel: false };
}

browser.compose.onBeforeSend.addListener(sendPrepareSend);
browser.runtime.onInstalled.addListener(injectOpenComposeTabs);
browser.runtime.onStartup.addListener(injectOpenComposeTabs);
