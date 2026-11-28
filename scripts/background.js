const COMPOSE_SCRIPT_ID = 'image-compressor-compose-v1';
const COMPOSE_FILES = ['scripts/composeContentScript.js'];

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
    await registrationPromise;

    await injectComposeTab(tab.id);
    const settings = await browser.storage.local.get(['quality']);
    const quality = typeof settings.quality === 'number'
      ? Math.min(1, Math.max(0.3, settings.quality))
      : 0.60;

    await browser.tabs.sendMessage(tab.id, {
      type: 'prepareSend',
      quality
    });
    
    const details = await browser.compose.getComposeDetails(tab.id);
    if (details?.isPlainText === false && typeof details.body === 'string') {
      await browser.compose.setComposeDetails(tab.id, { body: details.body });

      return {
        cancel: false,
        details: { body: details.body }
      };
    }
  } catch (error) {
    console.warn('Pre-send image recomputation failed:', error);

    try {
      await browser.scripting.executeScript({
        target: { tabId: tab.id },
        files: COMPOSE_FILES
      });
      const settings = await browser.storage.local.get(['quality']);
      const quality = typeof settings.quality === 'number'
        ? Math.min(1, Math.max(0.3, settings.quality))
        : 0.60;

      await browser.tabs.sendMessage(tab.id, { type: 'prepareSend', quality });

      const details = await browser.compose.getComposeDetails(tab.id);
      if (details?.isPlainText === false && typeof details.body === 'string') {
        await browser.compose.setComposeDetails(tab.id, { body: details.body });

        return {
          cancel: false,
          details: { body: details.body }
        };
      }
    } catch (retryError) {
      console.warn('Compose pre-send retry failed:', retryError);
    }
  }

  return { cancel: false };
}

browser.compose.onBeforeSend.addListener(sendPrepareSend);
browser.runtime.onInstalled.addListener(injectOpenComposeTabs);
browser.runtime.onStartup.addListener(injectOpenComposeTabs);
