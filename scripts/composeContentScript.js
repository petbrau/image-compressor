if (globalThis.__imageCompressorComposeLoaded) {
  // Script has already been injected; do not create a second observer or listener.
} else {
  globalThis.__imageCompressorComposeLoaded = true;

  const { DEFAULT_QUALITY, PRESET_DEFAULTS, PRESET_KEYS, getPresetValue } = globalThis.imageCompressorShared;

  const managedImages = new WeakSet();
  const ignoredImages = new WeakSet();
  const initialImages = new WeakSet(document.querySelectorAll('img'));
  const individualProtection = new WeakMap();
  const lockedImageStates = new WeakMap();
  const recomputedSources = new WeakMap();
  let contextMenuImage = null;
  let closeSizeControls = () => {};

  let protectOriginalImages = true;
  let initializationComplete = false;
  const initializationPromise = browser.storage.local.get('protectOriginalImages').then(data => {
    protectOriginalImages = data.protectOriginalImages !== false;
    snapshotProtectedImages();
    initializationComplete = true;
  }).catch(() => {
    snapshotProtectedImages();
    initializationComplete = true;
  });

  function snapshotLockedImage(img) {
    lockedImageStates.set(img, {
      width: img.getAttribute('width'),
      height: img.getAttribute('height'),
      styleWidth: img.style.width,
      styleHeight: img.style.height,
      styleMaxWidth: img.style.maxWidth,
      styleMaxHeight: img.style.maxHeight
    });
  }

  function snapshotProtectedImages() {
    document.querySelectorAll('img').forEach(img => {
      if (!initialImages.has(img)) return;
      if (protectOriginalImages) ignoredImages.add(img);
      if (isProtectedImage(img)) snapshotLockedImage(img);
    });
  }

  function isProtectedImage(img) {
    let parent = img.parentElement;
    while (parent) {
      if (parent.classList.contains('moz-signature')) return true;
      if (parent.classList.contains('moz-cite-prefix')) return true;
      parent = parent.parentElement;
    }

    if (individualProtection.has(img)) return individualProtection.get(img);
    if (protectOriginalImages && ignoredImages.has(img)) return true;
    return false;
  }

  document.addEventListener('contextmenu', event => {
    const target = event.target instanceof Element ? event.target : null;
    contextMenuImage = target?.closest('img') || null;
  }, true);

  function getEditorWidth() {
    const candidates = [
      document.querySelector('[contenteditable="true"]'),
      document.querySelector('[role="textbox"]'),
      document.querySelector('#compose-editor'),
      document.querySelector('.compose-editor'),
      document.querySelector('.moz-editor'),
      document.body
    ].filter(Boolean);

    for (const candidate of candidates) {
      if (candidate.clientWidth > 0) return Math.max(1, Math.round(candidate.clientWidth * 0.95));
    }
    return Math.max(1, Math.round(window.innerWidth * 0.95));
  }

  function applyFixedSize(img, width, height) {
    img.width = width;
    img.height = height;
    img.style.setProperty('width', `${width}px`, 'important');
    img.style.setProperty('height', `${height}px`, 'important');
    img.style.setProperty('max-width', 'none', 'important');
    img.style.setProperty('max-height', 'none', 'important');
  }

  const SLIDER_LIMIT = 3000;
  const SIZE_CONTROLS_CSS = `
    :host {
      font: 13px sans-serif;
      --button-border: #777;
      --button-bg: #fff;
      --text-color: #222;
      --output-bg: rgba(255, 255, 255, 0.9);
    }
    @media (prefers-color-scheme: dark) {
      :host {
        --button-border: #999;
        --button-bg: #2b2b2b;
        --text-color: #eee;
        --output-bg: rgba(32, 32, 32, 0.9);
      }
    }
    .controls { display: grid; grid-template: 32px 24px 164px / 200px 48px 32px; }
    input { margin: 0; accent-color: #2563a6; cursor: pointer; pointer-events: auto; }
    .width { width: 100%; height: 32px; grid-area: 1 / 1 / 2 / 3; }
    .height { width: 32px; height: 188px; grid-area: 2 / 3 / 4 / 4; writing-mode: vertical-lr; direction: rtl; }
    button { padding: 0; border: 1px solid var(--button-border); background: var(--button-bg); color: var(--text-color); cursor: pointer; pointer-events: auto; }
    .lock { grid-area: 1 / 3; width: 32px; height: 32px; border: 0; background: transparent; font-size: 18px; }
    .undo { grid-area: 2 / 2; margin: 0 2px; font-size: 18px; line-height: 1; }
    .undo:disabled { opacity: 0.5; cursor: default; }
    .presets { display: grid; gap: 2px; pointer-events: auto; }
    .width-presets { grid-area: 2 / 1; grid-template-columns: repeat(5, minmax(0, 1fr)); }
    .height-presets { grid-area: 3 / 2; grid-template-rows: repeat(5, minmax(0, 1fr)); padding: 2px; }
    .presets button { min-width: 0; font-size: 10px; font-variant-numeric: tabular-nums; }
    output { grid-area: 2 / 1 / 4 / 3; place-self: center; max-width: 192px; padding: 4px; background: var(--output-bg); color: var(--text-color); text-align: center; overflow-wrap: anywhere; }
  `;

  function getSliderBounds(size, viewportSize) {
    const min = Math.min(size, Math.max(1, Math.round(viewportSize * 0.1)));
    return {
      min: min > SLIDER_LIMIT ? 10 : min,
      max: Math.min(SLIDER_LIMIT, Math.max(size, Math.round(viewportSize * 1.2)))
    };
  }

  function createControlsHost() {
    const host = document.createElement('div');
    host.contentEditable = 'false';
    host.style.cssText = 'position:fixed;top:0;right:0;z-index:2147483647;width:280px;height:220px;pointer-events:none;';
    const shadow = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = SIZE_CONTROLS_CSS;
    shadow.append(style);
    return { host, shadow };
  }

  function createButton(className, label) {
    const button = document.createElement('button');
    button.type = 'button';
    if (className) button.className = className;
    button.title = label;
    button.setAttribute('aria-label', label);
    return button;
  }

  function showSizeControls(img) {
    closeSizeControls();
    if (!img.isConnected || isProtectedImage(img)) return;

    const rect = img.getBoundingClientRect();
    let width = Math.max(1, Math.round(rect.width));
    let height = Math.max(1, Math.round(rect.height));
    const initialWidth = width;
    const initialHeight = height;
    let ratio = width / height;
    let locked = true;
    const { host, shadow } = createControlsHost();
    const controls = document.createElement('div');
    controls.className = 'controls';
    const widthSlider = document.createElement('input');
    const heightSlider = document.createElement('input');
    widthSlider.type = heightSlider.type = 'range';
    widthSlider.className = 'width';
    heightSlider.className = 'height';
    const updateSliderRanges = () => {
      const widthBounds = getSliderBounds(width, window.innerWidth);
      const heightBounds = getSliderBounds(height, window.innerHeight);
      widthSlider.min = String(widthBounds.min);
      widthSlider.max = String(widthBounds.max);
      heightSlider.min = String(heightBounds.min);
      heightSlider.max = String(heightBounds.max);
      widthSlider.value = String(width);
      heightSlider.value = String(height);
    };
    updateSliderRanges();
    widthSlider.setAttribute('aria-label', browser.i18n.getMessage('imageWidth'));
    heightSlider.setAttribute('aria-label', browser.i18n.getMessage('imageHeight'));
    const lockButton = createButton('lock', browser.i18n.getMessage('lockAspectRatio'));
    const updateLock = () => {
      lockButton.textContent = locked ? '\uD83D\uDD12' : '\uD83D\uDD13';
      lockButton.setAttribute('aria-pressed', String(locked));
    };
    updateLock();
    lockButton.addEventListener('click', () => {
      locked = !locked;
      if (locked) ratio = width / height;
      updateLock();
    });
    const sizeDisplay = document.createElement('output');
    const undoButton = createButton('undo', browser.i18n.getMessage('undoImageSize'));
    undoButton.textContent = '\u21b6';
    const updateSizeDisplay = () => {
      sizeDisplay.textContent = `${width} x ${height} px`;
      undoButton.disabled = width === initialWidth && height === initialHeight;
    };
    updateSizeDisplay();
    undoButton.addEventListener('click', () => {
      if (!img.isConnected || isProtectedImage(img)) {
        closeSizeControls();
        return;
      }
      width = initialWidth;
      height = initialHeight;
      ratio = width / height;
      updateSliderRanges();
      applyFixedSize(img, width, height);
      managedImages.add(img);
      updateSizeDisplay();
    });
    const updateSize = (changedWidth, presetValue) => {
      if (!img.isConnected || isProtectedImage(img)) {
        closeSizeControls();
        return;
      }
      if (changedWidth) {
        width = presetValue ?? Number(widthSlider.value);
        if (locked) height = Math.max(1, Math.round(width / ratio));
      } else {
        height = presetValue ?? Number(heightSlider.value);
        if (locked) width = Math.max(1, Math.round(height * ratio));
      }
      updateSliderRanges();
      applyFixedSize(img, width, height);
      updateSizeDisplay();
      managedImages.add(img);
    };
    widthSlider.addEventListener('input', () => updateSize(true));
    heightSlider.addEventListener('input', () => updateSize(false));
    const widthPresets = document.createElement('div');
    const heightPresets = document.createElement('div');
    widthPresets.className = 'presets width-presets';
    heightPresets.className = 'presets height-presets';
    const renderPresets = (axis, values) => {
      const container = axis === 'width' ? widthPresets : heightPresets;
      container.replaceChildren();
      const presetIndexes = PRESET_DEFAULTS.map((_, index) => index);
      if (axis === 'height') presetIndexes.reverse();
      presetIndexes.forEach(index => {
        const value = getPresetValue(values?.[index], index);
        const label = `${browser.i18n.getMessage(axis === 'width' ? 'imageWidth' : 'imageHeight')}: ${value} px`;
        const button = createButton('', label);
        button.textContent = String(value);
        button.addEventListener('click', () => updateSize(axis === 'width', value));
        container.append(button);
      });
    };
    renderPresets('width');
    renderPresets('height');
    browser.storage.local.get(Object.values(PRESET_KEYS)).then(data => {
      if (!host.isConnected) return;
      for (const [axis, key] of Object.entries(PRESET_KEYS)) renderPresets(axis, data[key]);
    }).catch(() => {});
    const onPresetChange = (changes, areaName) => {
      if (areaName !== 'local') return;
      for (const [axis, key] of Object.entries(PRESET_KEYS)) {
        if (changes[key]) renderPresets(axis, changes[key].newValue);
      }
    };
    browser.storage.onChanged.addListener(onPresetChange);
    controls.append(widthSlider, heightSlider, lockButton, undoButton, sizeDisplay, widthPresets, heightPresets);
    shadow.append(controls);
    const onOutsidePointer = event => {
      if (!event.composedPath().includes(host)) closeSizeControls();
    };
    const onKeyDown = event => {
      if (event.key === 'Escape') closeSizeControls();
    };
    const onResize = () => {
      updateSliderRanges();
    };
    closeSizeControls = () => {
      host.remove();
      document.removeEventListener('pointerdown', onOutsidePointer, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onResize);
      browser.storage.onChanged.removeListener(onPresetChange);
      closeSizeControls = () => {};
    };
    document.documentElement.append(host);
    document.addEventListener('pointerdown', onOutsidePointer, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onResize);
  }

  function applyResponsiveSize(img) {
    if (!(img instanceof HTMLImageElement) || isProtectedImage(img)) return;
    if (!img.naturalWidth || !img.naturalHeight) return;

    const originalWidth = img.naturalWidth;
    const originalHeight = img.naturalHeight;
    const scale = Math.min(1, getEditorWidth() / originalWidth);
    const width = Math.max(1, Math.round(originalWidth * scale));
    const height = Math.max(1, Math.round(originalHeight * scale));

    applyFixedSize(img, width, height);
    img.dataset.imageCompressorManaged = 'true';
    img.dataset.imageCompressorOriginalWidth = String(originalWidth);
    img.dataset.imageCompressorOriginalHeight = String(originalHeight);
    managedImages.add(img);
  }

  function processImage(img) {
    if (!initializationComplete) return;
    if (!(img instanceof HTMLImageElement)) return;
    if (isProtectedImage(img)) {
      if (!lockedImageStates.has(img)) snapshotLockedImage(img);
      return;
    }

    // Images already present in the original message keep their size.
    if (initialImages.has(img)) return;

    // Apply once: do not resize managed images again.
    if (managedImages.has(img)) return;

    if (img.complete && img.naturalWidth > 0) {
      applyResponsiveSize(img);
    } else {
      img.addEventListener('load', () => applyResponsiveSize(img), { once: true });
    }
  }

  function processNode(node) {
    if (node instanceof HTMLImageElement) {
      processImage(node);
    } else if (node instanceof Element) {
      node.querySelectorAll('img').forEach(processImage);
    }
  }

  function restoreLockedImage(img) {
    const state = lockedImageStates.get(img);
    if (!state) return;

    if (state.width === null) img.removeAttribute('width');
    else img.setAttribute('width', state.width);
    if (state.height === null) img.removeAttribute('height');
    else img.setAttribute('height', state.height);

    img.style.width = state.styleWidth;
    img.style.height = state.styleHeight;
    img.style.maxWidth = state.styleMaxWidth;
    img.style.maxHeight = state.styleMaxHeight;

    // Discard the records caused by the restore itself to avoid a restore loop.
    observer.takeRecords();
  }

  const observer = new MutationObserver(mutations => {
    mutations.forEach(mutation => {
        if (mutation.target instanceof HTMLImageElement &&
          isProtectedImage(mutation.target) &&
          lockedImageStates.has(mutation.target)) {
        restoreLockedImage(mutation.target);
        return;
      }

      mutation.addedNodes.forEach(processNode);
    });
  });

  if (document.body) {
    initializationPromise.then(() => {
      document.querySelectorAll('img').forEach(processImage);
      observer.observe(document.body, {
        attributes: true,
        attributeFilter: ['width', 'height', 'style'],
        childList: true,
        characterData: false,
        subtree: true
      });
    });

    document.addEventListener('focusin', event => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (!target.matches('[contenteditable="true"], [role="textbox"], #compose-editor')) return;

      setTimeout(() => {
        document.querySelectorAll('img').forEach(processImage);
      }, 100);
    });
  }

  function getSupportedMimeType(img) {
    for (const source of [img.currentSrc, img.src].filter(Boolean)) {
      const dataMimeType = source.match(/^data:(image\/(?:png|jpeg));/i)?.[1];
      if (dataMimeType) return dataMimeType.toLowerCase();

      try {
        const pathname = new URL(source, document.baseURI).pathname.toLowerCase();
        if (pathname.endsWith('.png')) return 'image/png';
        if (/\.(?:jpe?g)$/.test(pathname)) return 'image/jpeg';
      } catch {
        continue;
      }
    }

    return null;
  }

  function waitForImageLoad(img, timeoutMs = 5000) {
    return new Promise(resolve => {
      let timeoutId;
      const finish = loaded => {
        clearTimeout(timeoutId);
        img.removeEventListener('load', onLoad);
        img.removeEventListener('error', onError);
        resolve(loaded && img.naturalWidth > 0);
      };
      const onLoad = () => finish(true);
      const onError = () => finish(false);

      img.addEventListener('load', onLoad, { once: true });
      img.addEventListener('error', onError, { once: true });
      timeoutId = setTimeout(() => finish(false), timeoutMs);

      if (img.complete) finish(img.naturalWidth > 0);
    });
  }

  function getImageLabel(img, index) {
    if (img.alt.trim()) return img.alt.trim();
    const source = img.currentSrc || img.src || '';
    if (source.startsWith('cid:')) return source.slice(4) || `Inline image ${index + 1}`;
    try {
      const url = new URL(source, document.baseURI);
      if (url.protocol !== 'data:' && url.protocol !== 'blob:') {
        const name = decodeURIComponent(url.pathname.split('/').pop() || '');
        if (name) return name;
      }
    } catch {}
    return `Inline image ${index + 1}`;
  }

  async function recomputeImage(img, quality, index) {
    if (quality >= 1) return null;
    if (isProtectedImage(img)) return null;
    // Do not scale and re-encode again when sending is retried.
    if (recomputedSources.get(img) === img.src) return null;

    const mimeType = getSupportedMimeType(img);
    if (!mimeType) return null;
    const file = getImageLabel(img, index);

    if (!(img.complete && img.naturalWidth > 0)) {
      const loaded = await waitForImageLoad(img);
      if (!loaded) return { file, reason: 'processingReasonImageLoadFailed' };
    }

    const originalWidth = img.naturalWidth;
    const originalHeight = img.naturalHeight;
    const rect = img.getBoundingClientRect();
    const attributeWidth = Number.parseFloat(img.getAttribute('width'));
    const attributeHeight = Number.parseFloat(img.getAttribute('height'));
    const displayWidth = Math.round(attributeWidth > 0 ? attributeWidth : rect.width);
    const displayHeight = Math.round(attributeHeight > 0 ? attributeHeight : rect.height);

    if (!originalWidth || !originalHeight || !displayWidth || !displayHeight) return null;

    const pixelProgress = quality <= 0.5
      ? 0
      : Math.min(1, Math.max(0, (quality - 0.5) * 1.98));
    const displayScale = Math.min(displayWidth / originalWidth, displayHeight / originalHeight);
    const pixelScale = quality <= 0.5
      ? displayScale
      : displayScale + (1 - displayScale) * pixelProgress;
    const targetWidth = Math.max(1, Math.round(originalWidth * pixelScale));
    const targetHeight = Math.max(1, Math.round(originalHeight * pixelScale));

    if (targetWidth >= originalWidth && targetHeight >= originalHeight) return null;

    try {
      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;

      const context = canvas.getContext('2d');
      if (!context) return { file, reason: 'processingReasonCanvasUnavailable' };

      context.drawImage(img, 0, 0, targetWidth, targetHeight);

      const jpegQuality = quality < 0.5
        ? Math.min(0.95, Math.max(0.3, 0.3 + ((quality - 0.3) / 0.19) * 0.65))
        : 0.95;

      img.src = mimeType === 'image/jpeg'
        ? canvas.toDataURL(mimeType, jpegQuality)
        : canvas.toDataURL(mimeType);
      recomputedSources.set(img, img.src);

      img.setAttribute('width', String(displayWidth));
      img.setAttribute('height', String(displayHeight));
      img.style.removeProperty('width');
      img.style.removeProperty('height');
      img.style.setProperty('max-width', 'none', 'important');
      img.style.setProperty('max-height', 'none', 'important');
      return null;
    } catch (error) {
      console.warn('Image could not be recomputed before sending:', error);
      return {
        file,
        reason: 'processingReasonProcessingFailed',
        detail: String(error?.message || error)
      };
    }
  }

  browser.runtime.onMessage.addListener(async message => {
    if (message?.type === 'getContextImageProtection') {
      const img = contextMenuImage?.isConnected ? contextMenuImage : null;
      const isProtected = img ? isProtectedImage(img) : null;
      const rect = img?.getBoundingClientRect();
      return {
        protected: isProtected,
        nonNativeSize: Boolean(
          img?.complete && img.naturalWidth > 0 && rect && (
            Math.abs(rect.width - img.naturalWidth) >= 1 ||
            Math.abs(rect.height - img.naturalHeight) >= 1
          )
        )
      };
    }

    if (message?.type === 'toggleContextImageProtection') {
      if (contextMenuImage?.isConnected) {
        closeSizeControls();
        const shouldProtect = !isProtectedImage(contextMenuImage);
        individualProtection.set(contextMenuImage, shouldProtect);
        if (shouldProtect || isProtectedImage(contextMenuImage)) {
          snapshotLockedImage(contextMenuImage);
        } else {
          lockedImageStates.delete(contextMenuImage);
        }
      }
      return { ready: true };
    }

    if (message?.type === 'showContextImageSizeControls') {
      const img = contextMenuImage;
      if (img?.isConnected && !isProtectedImage(img)) showSizeControls(img);
      return { ready: true };
    }

    if (message?.type === 'restoreContextImageNativeSize') {
      const img = contextMenuImage;
      if (img?.isConnected) {
        if (!(img.complete && img.naturalWidth > 0)) {
          const loaded = await waitForImageLoad(img);
          if (!loaded || !img.isConnected) return { ready: true };
        }

        applyFixedSize(img, img.naturalWidth, img.naturalHeight);
        managedImages.add(img);
      }
      return { ready: true };
    }

    if (!message || message.type !== 'prepareSend') return;

    closeSizeControls();
    const quality = typeof message.quality === 'number' ? message.quality : DEFAULT_QUALITY;
    const images = Array.from(document.images);
    const failures = (await Promise.all(images.map((img, index) => recomputeImage(img, quality, index))))
      .filter(Boolean);

    return { ready: true, failures };
  });

  browser.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local' || !changes.protectOriginalImages) return;

    protectOriginalImages = changes.protectOriginalImages.newValue !== false;
    if (protectOriginalImages) {
      snapshotProtectedImages();
    }
  });
}
