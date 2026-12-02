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
  settings = { quality: 0.6 }
} = {}) {
  const calls = { messages: [], notifications: [], scriptInjections: 0 };
  const beforeSend = {
    listener: null,
    addListener(listener) {
      this.listener = listener;
    }
  };
  const event = { addListener() {} };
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
      create: async () => {},
      update: async () => {},
      refresh: async () => {},
      onShown: event,
      onClicked: event
    },
    notifications: {
      create: async (...args) => calls.notifications.push(args)
    },
    runtime: {
      getURL: path => path,
      onInstalled: event,
      onStartup: event
    },
    scripting: {
      compose: { registerScripts: registerScripts ?? (async () => {}) },
      executeScript: async () => {
        calls.scriptInjections += 1;
      }
    },
    storage: { local: { get: async () => settings } },
    tabs: {
      query: async () => [],
      sendMessage: async (tabId, message) => {
        calls.messages.push({ tabId, message });
        return messageResponse;
      }
    }
  };

  const context = runInNewContext(`${sharedSource}\n${backgroundSource}\nglobalThis.__beforeSend = sendPrepareSend;`, {
    browser,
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

  return { calls, onBeforeSend: beforeSend.listener, context };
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