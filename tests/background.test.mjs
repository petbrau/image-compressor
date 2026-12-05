import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const sharedSource = readFileSync(new URL('../scripts/shared.js', import.meta.url), 'utf8');
const backgroundSource = readFileSync(new URL('../scripts/background.js', import.meta.url), 'utf8');

function createHarness({
  getComposeDetails,
  listAttachments,
  messageResponse = { ready: true },
  attachmentFile = { name: 'large.png', type: 'image/png', size: 1000 },
  attachmentBitmap = { width: 11000001, height: 10, close() {} },
  attachmentBlob = { size: 1000 },
  registerScripts,
  sessionStore = new Map(),
  settings = { quality: 0.6 }
} = {}) {
  const calls = {
    messages: [],
    notifications: [],
    scriptInjections: 0,
    menuItems: [],
    createdTabs: [],
    updatedTabs: [],
    focusedWindows: [],
    removedTabs: []
  };
  const beforeSend = {
    listener: null,
    addListener(listener) {
      this.listener = listener;
    }
  };
  const createEvent = () => ({
    listener: null,
    addListener(listener) {
      this.listener = listener;
    }
  });
  const menuShown = createEvent();
  const menuClicked = createEvent();
  const tabActivated = createEvent();
  const tabRemoved = createEvent();
  const runtimeConnect = createEvent();
  const windowFocusChanged = createEvent();
  const installEvent = createEvent();
  const startupEvent = createEvent();
  const browser = {
    compose: {
      onBeforeSend: beforeSend,
      getComposeDetails: getComposeDetails ?? (async () => ({
        isPlainText: false,
        body: '<p>message</p>'
      })),
      setComposeDetails: async () => {},
      listAttachments: listAttachments ?? (async () => []),
      getAttachmentFile: async () => attachmentFile
    },
    i18n: {
      getMessage: (key, substitutions) => substitutions?.length
        ? `${key}: ${substitutions.join(', ')}`
        : key
    },
    menus: {
      removeAll: async () => {},
      create: async item => calls.menuItems.push(item),
      update: async () => {},
      refresh: async () => {},
      onShown: menuShown,
      onClicked: menuClicked
    },
    notifications: {
      create: async (...args) => calls.notifications.push(args)
    },
    runtime: {
      getURL: path => `moz-extension://test/${path}`,
      onInstalled: installEvent,
      onStartup: startupEvent,
      onConnect: runtimeConnect
    },
    windows: {
      WINDOW_ID_NONE: -1,
      update: async (...args) => calls.focusedWindows.push(args),
      onFocusChanged: windowFocusChanged
    },
    scripting: {
      compose: { registerScripts: registerScripts ?? (async () => {}) },
      executeScript: async () => {
        calls.scriptInjections += 1;
      }
    },
    storage: {
      local: { get: async () => settings },
      session: {
        get: async key => ({ [key]: sessionStore.get(key) }),
        set: async values => {
          for (const [key, value] of Object.entries(values)) sessionStore.set(key, value);
        }
      }
    },
    tabs: {
      query: async () => [],
      sendMessage: async (tabId, message) => {
        calls.messages.push({ tabId, message });
        return messageResponse;
      },
      create: async tab => {
        calls.createdTabs.push(tab);
        return { id: 99, windowId: 50 };
      },
      update: async (...args) => calls.updatedTabs.push(args),
      remove: async tabId => {
        calls.removedTabs.push(tabId);
        await tabRemoved.listener?.(tabId);
      },
      getCurrent: async () => ({ id: 99 }),
      onActivated: tabActivated,
      onRemoved: tabRemoved
    }
  };

  const context = runInNewContext(`${sharedSource}\n${backgroundSource}\nglobalThis.__beforeSend = sendPrepareSend;`, {
    browser,
    URL,
    createImageBitmap: async () => attachmentBitmap,
    OffscreenCanvas: class {
      getContext() {
        return { drawImage() {} };
      }

      async convertToBlob() {
        return attachmentBlob;
      }
    },
    console: { warn() {} }
  });

  function sendSettingsAction(tabId, message) {
    const portMessage = createEvent();
    runtimeConnect.listener({
      name: 'image-compressor-settings-actions',
      sender: { tab: { id: tabId } },
      onMessage: portMessage
    });
    portMessage.listener(message);
  }

  return {
    calls,
    sessionStore,
    onBeforeSend: beforeSend.listener,
    onMenuClicked: menuClicked.listener,
    onTabActivated: tabActivated.listener,
    onWindowFocusChanged: windowFocusChanged.listener,
    onTabRemoved: tabRemoved.listener,
    onRuntimeConnect: runtimeConnect.listener,
    sendSettingsAction,
    context
  };
}

test('pre-send processes inline images once on the successful path', async () => {
  const harness = createHarness();
  const result = await harness.onBeforeSend({ id: 7 });

  assert.equal(harness.calls.messages.length, 1);
  assert.equal(harness.calls.messages[0].message.type, 'prepareSend');
  assert.equal(result.cancel, false);
  assert.equal(harness.calls.notifications.length, 0);
});

test('invalid saved quality falls back to the default', async () => {
  for (const quality of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    const harness = createHarness({ settings: { quality } });
    await harness.onBeforeSend({ id: 16 });

    assert.equal(harness.calls.messages[0].message.quality, 0.6);
  }
});

test('late compose failure does not repeat image processing and notifies the user', async () => {
  const harness = createHarness({
    getComposeDetails: async () => {
      throw new Error('compose details unavailable');
    }
  });
  const result = await harness.onBeforeSend({ id: 9 });

  assert.equal(harness.calls.messages.length, 1);
  assert.equal(harness.calls.messages[0].message.type, 'prepareSend');
  assert.equal(harness.calls.notifications.length, 1);
  assert.equal(harness.calls.notifications[0][0], 'image-compressor-warning-9');
  assert.match(harness.calls.notifications[0][1].message, /Message/);
  assert.match(harness.calls.notifications[0][1].message, /compose details unavailable/);
  assert.equal(result.cancel, false);
});

test('inline image processing failures include the image name and reason', async () => {
  const harness = createHarness({
    messageResponse: {
      ready: true,
      failures: [{ file: 'photo.jpg', reason: 'processingReasonImageLoadFailed' }]
    }
  });
  await harness.onBeforeSend({ id: 10 });

  assert.equal(harness.calls.notifications.length, 1);
  assert.match(harness.calls.notifications[0][1].message, /photo\.jpg/);
  assert.match(harness.calls.notifications[0][1].message, /processingReasonImageLoadFailed/);
});

test('legacy inline failure responses still produce a descriptive warning', async () => {
  const harness = createHarness({ messageResponse: { ready: true, failed: true } });
  await harness.onBeforeSend({ id: 14 });

  assert.equal(harness.calls.notifications.length, 1);
  assert.match(harness.calls.notifications[0][1].message, /processingFileInlineImages/);
  assert.match(harness.calls.notifications[0][1].message, /processingReasonDetailsUnavailable/);
});

test('oversized image attachments include their name and pixel limit reason', async () => {
  const harness = createHarness({
    listAttachments: async () => [{ id: 'large-image', name: 'panorama.png' }],
    settings: { quality: 0.6, compressImageAttachments: true }
  });
  await harness.onBeforeSend({ id: 13 });

  assert.equal(harness.calls.notifications.length, 1);
  assert.match(harness.calls.notifications[0][1].message, /panorama\.png/);
  assert.match(harness.calls.notifications[0][1].message, /processingReasonPixelLimit: 110/);
});

test('attachments with no size reduction do not notify the user', async () => {
  const harness = createHarness({
    listAttachments: async () => [{ id: 'already-small', name: 'small.png' }],
    attachmentBitmap: { width: 100, height: 100, close() {} },
    settings: { quality: 0.6, compressImageAttachments: true }
  });
  await harness.onBeforeSend({ id: 15 });

  assert.equal(harness.calls.notifications.length, 0);
});

test('attachment listing failures notify the user', async () => {
  const harness = createHarness({
    listAttachments: async () => {
      throw new Error('attachments unavailable');
    },
    settings: { quality: 0.6, compressImageAttachments: true }
  });
  await harness.onBeforeSend({ id: 12 });

  assert.equal(harness.calls.notifications.length, 1);
});

test('script injection fallback still prepares the message only once', async () => {
  const harness = createHarness({
    registerScripts: async () => {
      throw new Error('registration unavailable');
    }
  });
  const result = await harness.onBeforeSend({ id: 11 });

  assert.equal(harness.calls.scriptInjections, 1);
  assert.equal(harness.calls.messages.length, 1);
  assert.equal(result.cancel, false);
});

test('settings menu follows the size controls after a separator', async () => {
  const harness = createHarness();
  await new Promise(resolve => setImmediate(resolve));

  const menuIds = harness.calls.menuItems.map(item => item.id);
  const sizeIndex = menuIds.indexOf('image-compressor-size-controls-v1');
  assert.equal(harness.calls.menuItems[sizeIndex + 1].type, 'separator');
  assert.equal(menuIds[sizeIndex + 2], 'image-compressor-settings-v1');
});

test('returning from settings focuses the source tab and closes settings', async () => {
  const harness = createHarness();
  await harness.onMenuClicked(
    { menuItemId: 'image-compressor-settings-v1' },
    { id: 7, windowId: 3 }
  );

  assert.equal(harness.calls.createdTabs.length, 1);
  const settingsUrl = new URL(harness.calls.createdTabs[0].url);
  assert.equal(settingsUrl.searchParams.get('returnTabId'), '7');
  assert.equal(settingsUrl.searchParams.get('returnWindowId'), '3');
  assert.equal(harness.calls.createdTabs[0].active, false);
  assert.equal(harness.calls.updatedTabs.length, 1);
  assert.equal(harness.calls.updatedTabs[0][0], 99);
  assert.equal(harness.calls.updatedTabs[0][1].active, true);
  assert.equal(harness.calls.focusedWindows[0][0], 50);
  assert.equal(harness.calls.focusedWindows[0][1].focused, true);

  await harness.onTabActivated({ tabId: 99 });
  assert.deepEqual(harness.calls.removedTabs, []);
  harness.sendSettingsAction(
    99,
    { type: 'returnFromSettings', returnTabId: 7, returnWindowId: 3 },
  );
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(harness.calls.focusedWindows[1][0], 3);
  assert.equal(harness.calls.focusedWindows[1][1].focused, true);
  assert.equal(harness.calls.updatedTabs[1][0], 7);
  assert.equal(harness.calls.updatedTabs[1][1].active, true);
  assert.deepEqual(harness.calls.removedTabs, [99]);
  await harness.onTabActivated({ tabId: 7 });
  assert.deepEqual(harness.calls.removedTabs, [99]);
});

test('settings tab closes when a different tab is selected', async () => {
  const harness = createHarness();
  await harness.onMenuClicked(
    { menuItemId: 'image-compressor-settings-v1' },
    { id: 7, windowId: 3 }
  );

  await harness.onTabActivated({ tabId: 8 });
  assert.deepEqual(harness.calls.removedTabs, [99]);
});

test('settings tab tracking survives background page restart', async () => {
  const sessionStore = new Map();
  const firstBackground = createHarness({ sessionStore });
  await firstBackground.onMenuClicked(
    { menuItemId: 'image-compressor-settings-v1' },
    { id: 7, windowId: 3 }
  );

  const restartedBackground = createHarness({ sessionStore });
  await restartedBackground.onTabActivated({ tabId: 8 });

  assert.deepEqual(restartedBackground.calls.removedTabs, [99]);
});

test('settings tab closes when focus moves to another window', async () => {
  const harness = createHarness();
  await harness.onMenuClicked(
    { menuItemId: 'image-compressor-settings-v1' },
    { id: 7, windowId: 3 }
  );

  await harness.onWindowFocusChanged(3);
  assert.deepEqual(harness.calls.removedTabs, [99]);
});