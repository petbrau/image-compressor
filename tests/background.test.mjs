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
      listAttachments: listAttachments ?? (async () => [])
    },
    i18n: { getMessage: key => key },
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
  assert.equal(result.cancel, false);
});

test('inline image processing failures notify the user', async () => {
  const harness = createHarness({ messageResponse: { ready: true, failed: true } });
  await harness.onBeforeSend({ id: 10 });

  assert.equal(harness.calls.notifications.length, 1);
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