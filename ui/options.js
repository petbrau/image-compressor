const qInput = document.querySelector('#quality');
const qSpan = document.querySelector('#qVal');
const compressImageAttachmentsInput = document.querySelector('#compressImageAttachments');
const protectInput = document.querySelector('#protectOriginalImages');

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

const presetDefaults = [200, 400, 600, 800, 1000];
const presetKeys = { width: 'imageWidthPresets', height: 'imageHeightPresets' };
const presetInputs = Object.fromEntries(Object.keys(presetKeys).map(axis => [
  axis, Array.from(document.querySelectorAll(`[data-preset="${axis}"]`))
]));

browser.storage.local.get(Object.values(presetKeys)).then(data => {
  for (const [axis, inputs] of Object.entries(presetInputs)) {
    const saved = data[presetKeys[axis]];
    inputs.forEach((input, index) => {
      const value = saved?.[index];
      input.value = String(Number.isInteger(value) && value >= 1 && value <= 100000 ? value : presetDefaults[index]);
    });
  }
}).catch(error => {
  console.warn(browser.i18n.getMessage('loadError'), error);
}).finally(() => {
  for (const [axis, inputs] of Object.entries(presetInputs)) {
    inputs.forEach((input, index) => {
      input.setAttribute('aria-label', `${browser.i18n.getMessage(axis === 'width' ? 'imageWidth' : 'imageHeight')} ${index + 1}`);
      input.disabled = false;
      input.addEventListener('change', () => {
        const rawValue = input.value.trim();
        const parsedValue = rawValue === '' ? NaN : Number(rawValue);
        const normalizedValue = Number.isFinite(parsedValue)
          ? Math.min(100000, Math.max(1, Math.round(parsedValue)))
          : 1;

        input.value = String(normalizedValue);

        if (inputs.every(field => field.value !== '' && field.validity.valid)) {
          browser.storage.local.set({ [presetKeys[axis]]: inputs.map(field => Number(field.value)) });
        }
      });
    });
  }
});

if (compressImageAttachmentsInput) {
  compressImageAttachmentsInput.addEventListener('change', () => {
    browser.storage.local.set({ compressImageAttachments: compressImageAttachmentsInput.checked });
  });

  browser.storage.local.get(['compressImageAttachments']).then(data => {
    compressImageAttachmentsInput.checked = data.compressImageAttachments === true;
  }).catch(error => {
    console.warn(browser.i18n.getMessage('loadError'), error);
    compressImageAttachmentsInput.checked = false;
  });
}

if (protectInput) {
  protectInput.addEventListener('change', () => {
    browser.storage.local.set({ protectOriginalImages: protectInput.checked });
  });

  browser.storage.local.get(['protectOriginalImages']).then(data => {
    protectInput.checked = data.protectOriginalImages !== false;
  }).catch(error => {
    console.warn(browser.i18n.getMessage('loadError'), error);
    protectInput.checked = true;
  });
}

if (qInput && qSpan) {
  function updateDisplay() {
    const pct = Math.round(qInput.value * 100);
    qSpan.textContent = `${pct}%`;
  }

  qInput.addEventListener('input', () => {
    updateDisplay();
    browser.storage.local.set({ quality: parseFloat(qInput.value) });
  });

  browser.storage.local.get(['quality']).then(data => {
    if (typeof data.quality === 'number') {
      qInput.value = String(data.quality);
    }
    updateDisplay();
  }).catch(error => {
    console.warn(browser.i18n.getMessage('loadError'), error);
    updateDisplay();
  });
}
