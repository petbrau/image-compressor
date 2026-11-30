// Loaded as a classic script by the background page, compose editor and options page.
// Guarded because compose scripts can be injected more than once.
if (!globalThis.imageCompressorShared) {
  const PRESET_DEFAULTS = Object.freeze([200, 400, 600, 800, 1000]);
  const PRESET_MIN = 1;
  const PRESET_MAX = 10000;

  globalThis.imageCompressorShared = Object.freeze({
    DEFAULT_QUALITY: 0.6,
    MIN_QUALITY: 0.3,
    PRESET_DEFAULTS,
    PRESET_MIN,
    PRESET_MAX,
    PRESET_KEYS: Object.freeze({ width: 'imageWidthPresets', height: 'imageHeightPresets' }),
    getPresetValue(savedValue, index) {
      return Number.isInteger(savedValue) && savedValue >= PRESET_MIN && savedValue <= PRESET_MAX
        ? savedValue
        : PRESET_DEFAULTS[index];
    }
  });
}
