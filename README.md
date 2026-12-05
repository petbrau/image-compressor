# ![Image Compressor add-on icon](ui/icons/icon-96.png) Image Compressor

Image Compressor helps reduce image data in Thunderbird messages while preserving inline images' displayed size during recompression. When you insert an image, it automatically adjusts the displayed dimensions to fit the editor and recomputes reduced images before sending. You can fine-tune image size with width and height sliders, quick-select presets, and an aspect-ratio lock, or restore an image to its native size.

The add-on can also recompress JPEG and PNG file attachments before sending, replacing an attachment only when the new file is smaller. Protection controls keep original images in signatures, quoted replies, and forwarded content unchanged, and let you protect individual images. Image dimensions and compression quality are configurable, so you can choose the balance that works for each message.

## Features

- Automatically resizes newly inserted JPEG and PNG images once to fit the compose editor.
- Preserves the original resolution for editing and manual resizing.
- Recomputes reduced images immediately before sending.
- Preserves proportional width and height and the configured visible display size.
- Offers configurable recomputation from 30% through 100%.
- Optionally recompresses JPEG and PNG attachments before sending.
- Shows a desktop notification if any requested image processing fails; the message is still sent.
- Protects images in signatures, quoted replies, and forwarded message content.
- Includes image context-menu actions to toggle compression protection, restore native size, and adjust image dimensions.
- Uses Thunderbird Manifest V3 and works with Thunderbird 128 or newer.

## Languages

The add-on is available in English, German, Spanish, French, Italian, Japanese, and Polish.

## Settings

Open **Add-ons and Themes** and select **Image Compressor → Settings**.

### JPEG recomputation quality

The default is 60%. The setting controls how strongly a reduced image moves toward its original resolution before sending:

- `50%` recomputes to the displayed pixel size.
- Values above `50%` interpolate toward the original resolution.
- `30%` through `49%` recompute at the displayed size and use a lower JPEG encoding quality.
- `100%` disables recomputation and preserves the original image data.

At 50% and above, JPEG encoding quality is 95%.

The formula for values from 50% through 99% is:

```text
target size = display size + (original size - display size) × ((quality - 50) / 50) × 0.99
```

The displayed dimensions of the image remain unchanged. This setting does not automatically change already inserted images until the message is sent.

### Image attachment compression

When **Compress image attachments** is enabled, JPEG and PNG file attachments are re-encoded without intentional resizing before sending:

- At 100% quality, attachment recompression is disabled.
- The attachment is replaced only when the re-encoded file is smaller.
- Attachments larger than 110 megapixels are skipped to limit memory use.
- EXIF orientation is applied to the image pixels before metadata is removed; stored width and height may therefore swap for rotated images.
- Metadata, including EXIF, is removed after decoding.
- GIF, WebP, and other attachment formats are left unchanged.
- PNG attachments are re-encoded without intentional resizing; orientation metadata may still swap the stored width and height.

Inline images in signatures, quotations, forwarded content, and images covered by protection settings remain unchanged.

### Protect original message images

This setting is enabled by default. It prevents changes to images that were already present when a compose window was initialized, including images in replies and forwarded messages. Signature images and quoted message images are also protected regardless of this setting.

### Image size presets

Configure five width and five height values in pixels. Both rows default to 200, 400, 600, 800, and 1000 pixels. These values appear as buttons beside the image size sliders.

## Context menu

Right-click an image in a compose window to access:

- **Compression protection** — protect or unprotect the selected image. Protected images are skipped during recomputation, and changes to their saved display dimensions are restored.
- **Restore native size** — set the display dimensions to the image's original pixel dimensions. Available for unprotected images when either displayed dimension differs from the original by at least one pixel.
- **Adjust size** — adjust the displayed width and height directly with sliders in the top-right corner of the editor, or select a configured pixel value using the adjacent buttons. The sliders initially range from 10% to 120% of the visible editor window's width and height, respectively, and expand when needed to accommodate the selected dimensions. The lock keeps the current aspect ratio by default; click it to adjust the dimensions independently. The undo button restores the size from when the controls were opened. Click outside the controls or press Escape to close them.
- **Settings** — open the settings page below a separator. Use **Back** to return to the tab that opened it; the settings tab closes automatically when another tab is selected.

The two size actions remain visible but are disabled for protected images. Restoring native size is also disabled when the image is already at its native size.

## Installation

For permanent installation:

1. Open **Add-ons and Themes** in Thunderbird.
2. Select **Install Add-on From File** from the gear menu.
3. Choose `distribution/image-compressor-<version>-tb.xpi`.

For temporary development installation:

1. Open **Add-ons and Themes** in Thunderbird and select **Extensions**.
2. Select **Debug Add-ons** from the gear menu.
3. Click **Load Temporary Add-on** and select `distribution/temporary/manifest.json`.

The temporary add-on remains installed until Thunderbird is closed.

## Building

Requirements:

- Node.js 22.2 or newer
- npm

1. Open the repository.
2. Install dependencies:

   ```sh
   npm ci
   ```

3. Build the add-on:

   ```sh
   npm run build
   ```

4. Run the pre-send regression tests:

   ```sh
   npm test
   ```

Every build recreates `distribution/` and generates:

- `distribution/<package-name>-<version>-tb.xpi` — the installable Thunderbird add-on.
- `distribution/source_files_<version>.zip` — a source archive for distribution.
- `distribution/temporary/` — a temporary-installation copy of the add-on.

The build script requires no third-party npm package dependencies.

## Project structure

- `scripts/background.js` — menu setup, compose-script registration, pre-send processing, and attachment compression.
- `scripts/composeContentScript.js` — compose-editor resizing, protection, native-size restoration, and inline-image recomputation.
- `scripts/shared.js` — constants and helpers shared by the background page, compose editor, and settings page.
- `ui/` — settings page, options logic, and add-on icons.
- `_locales/` — localized extension strings.
- `scripts/build.mjs` — distribution and source archive generation.
- `tests/` — mocked Thunderbird API tests for pre-send processing.

## License

This project is licensed under the Mozilla Public License 2.0. See [LICENSE](LICENSE) for the full license text.
