# Image Compressor

Automatically resizes newly inserted images to fit the visible width of a Thunderbird compose window. The original resolution remains available while composing, allowing images to be resized freely before sending.

Before sending, only images whose width or height is smaller than the original are recomputed. Images in signatures, quoted replies, forwarded messages, and attachments remain unchanged.

This add-on uses Thunderbird's Manifest V3 implementation.


## Features

- one-time resizing of newly inserted images
- proportional `width` and `height` values
- no automatic resizing when the compose window is resized later
- preservation of manual image-size changes
- recomputation of reduced JPEG and PNG images immediately before sending
- configurable JPEG compression quality
- optional recompression of JPEG and PNG image attachments before sending
- protection for images in signatures, quoted replies, and forwarded messages
- attachments are not modified unless image attachment compression is enabled


## Settings

The add-on settings allow the image quality to be adjusted. The default is 60%. From 50% through 99%, the recomputation size is calculated as: desired display size + (original size - desired display size) × (((percentage - 50) × 99/50) / 100). This gives a factor of 0 at 50% and 0.9702 at 99%. The image itself retains its desired display size. Setting 100% preserves the original image data without recomputation.

When image attachment compression is enabled, JPEG and PNG attachments are re-encoded at their original pixel dimensions. An attachment is replaced only if the result is smaller. Re-encoding removes metadata such as EXIF; other attachment formats are left unchanged.


## Building

Requirements:

- Node.js 22 or newer
- npm
- `zip`

1. Open the repository.
2. Install dependencies:

   ```sh
   npm ci
   ```

   No external npm dependencies are required, but the committed lockfile ensures a reproducible clean install.

3. Build the add-on:

   ```sh
   npm run build
   ```

Every build recreates the `distribution/` directory and generates:

- `image-compressor.xpi` — the installable Thunderbird add-on
- `image-compressor-source.zip` — the source archive
- `temporary/` — extracted files for a temporary installation

To install it in Thunderbird:

1. Open **Add-ons and Themes**.
2. Select **Install Add-on From File** from the gear menu.
3. Select `distribution/image-compressor.xpi`.

For temporary installation, load `distribution/temporary/manifest.json` in Thunderbird's debugging view.


## Project Structure

- `scripts/background.js` — compose script registration and pre-send processing
- `scripts/composeContentScript.js` — image resizing and pixel recomputation
- `ui/` — settings page, options script, and add-on icons
- `scripts/build.mjs` — distribution generation


## License

See `LICENSE`.
