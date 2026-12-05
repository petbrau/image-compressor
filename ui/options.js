const qInput = document.querySelector('#quality');
const qSpan = document.querySelector('#qVal');
const compressImageAttachmentsInput = document.querySelector('#compressImageAttachments');
const protectInput = document.querySelector('#protectOriginalImages');
const backButtons = document.querySelectorAll('.back-button');

browser.runtime.sendMessage({ type: 'registerSettingsTab' }).catch(error => {
  console.warn('Settings tab could not be registered:', error);
});

const returnTabIdParam = new URLSearchParams(location.search).get('returnTabId');
const returnTabId = returnTabIdParam === null ? NaN : Number(returnTabIdParam);
const returnWindowIdParam = new URLSearchParams(location.search).get('returnWindowId');
const returnWindowId = returnWindowIdParam === null ? NaN : Number(returnWindowIdParam);
async function returnToPreviousTab() {
  try {
    if (Number.isInteger(returnTabId) && returnTabId >= 0) {
      const returned = await browser.runtime.sendMessage({ type: 'returnFromSettings' });
      if (returned === true) return;

      if (Number.isInteger(returnWindowId) && returnWindowId >= 0) {
        await browser.windows.update(returnWindowId, { focused: true });
      }
      await browser.tabs.update(returnTabId, { active: true });
      return;
    }

    const currentTab = await browser.tabs.getCurrent();
    if (Number.isInteger(currentTab?.id)) {
      await browser.tabs.remove(currentTab.id);
    } else {
      window.history.back();
    }
  } catch (error) {
    console.warn('The previous page could not be opened:', error);
  }
}

backButtons.forEach(button => button.addEventListener('click', returnToPreviousTab));

function translatePage() {
  document.querySelectorAll('[data-i18n]').forEach(element => {
    const message = browser.i18n.getMessage(element.dataset.i18n);
    if (message) element.textContent = message;
  });

  document.querySelectorAll('[data-i18n-alt]').forEach(element => {
    const message = browser.i18n.getMessage(element.dataset.i18nAlt);
    if (message) element.alt = message;
  });

  const extensionName = browser.i18n.getMessage('extensionName');
  const settingsTitle = browser.i18n.getMessage('settingsTitle');
  if (extensionName && settingsTitle) {
    document.title = `${extensionName} ${settingsTitle}`;
  }
}

translatePage();

const { PRESET_KEYS, PRESET_MIN, PRESET_MAX, getPresetValue } = globalThis.imageCompressorShared;
const presetInputs = Object.fromEntries(Object.keys(PRESET_KEYS).map(axis => [
  axis, Array.from(document.querySelectorAll(`[data-preset="${axis}"]`))
]));

function updateQualityDisplay() {
  qSpan.textContent = `${Math.round(qInput.value * 100)}%`;
}

function normalizePreset(rawValue) {
  const parsedValue = rawValue === '' ? NaN : Number(rawValue);
  return Number.isFinite(parsedValue)
    ? Math.min(PRESET_MAX, Math.max(PRESET_MIN, Math.round(parsedValue)))
    : PRESET_MIN;
}

function enablePresetInputs() {
  for (const [axis, inputs] of Object.entries(presetInputs)) {
    const axisLabel = browser.i18n.getMessage(axis === 'width' ? 'imageWidth' : 'imageHeight');
    inputs.forEach((input, index) => {
      input.setAttribute('aria-label', `${axisLabel} ${index + 1}`);
      input.disabled = false;
      input.addEventListener('change', () => {
        input.value = String(normalizePreset(input.value.trim()));

        if (inputs.every(field => field.value !== '' && field.validity.valid)) {
          browser.storage.local.set({ [PRESET_KEYS[axis]]: inputs.map(field => Number(field.value)) });
        }
      });
    });
  }
}

async function loadSettings() {
  try {
    const data = await browser.storage.local.get([
      'quality',
      'compressImageAttachments',
      'protectOriginalImages',
      ...Object.values(PRESET_KEYS)
    ]);
    if (typeof data.quality === 'number') qInput.value = String(data.quality);
    compressImageAttachmentsInput.checked = data.compressImageAttachments === true;
    protectInput.checked = data.protectOriginalImages !== false;
    for (const [axis, inputs] of Object.entries(presetInputs)) {
      inputs.forEach((input, index) => {
        input.value = String(getPresetValue(data[PRESET_KEYS[axis]]?.[index], index));
      });
    }
  } catch (error) {
    console.warn(browser.i18n.getMessage('loadError'), error);
    compressImageAttachmentsInput.checked = false;
    protectInput.checked = true;
  }

  updateQualityDisplay();
  enablePresetInputs();
}

compressImageAttachmentsInput.addEventListener('change', () => {
  browser.storage.local.set({ compressImageAttachments: compressImageAttachmentsInput.checked });
});

protectInput.addEventListener('change', () => {
  browser.storage.local.set({ protectOriginalImages: protectInput.checked });
});

// The display follows the slider live; the value is stored once the change is committed.
qInput.addEventListener('input', updateQualityDisplay);
qInput.addEventListener('change', () => {
  browser.storage.local.set({ quality: parseFloat(qInput.value) });
});

loadSettings();
