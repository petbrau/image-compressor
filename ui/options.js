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
