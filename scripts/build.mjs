import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { createZip } from './zip.mjs';

const root = resolve(import.meta.dirname, '..');
const outputDir = resolve(root, 'distribution');
const temporaryDir = resolve(outputDir, 'temporary');

const manifestPath = resolve(root, 'manifest.json');
if (!existsSync(manifestPath)) {
  throw new Error('manifest.json was not found');
}

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const packageJson = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const packageVersion = packageJson.version;
if (manifest.version !== packageVersion) {
  throw new Error(`Version mismatch: manifest.json ${manifest.version}, package.json ${packageVersion}`);
}

const xpiFile = resolve(outputDir, `${packageJson.name}-${packageVersion}-tb.xpi`);
const sourceZipFile = resolve(outputDir, `source_files_${packageVersion}.zip`);

rmSync(outputDir, { recursive: true, force: true });
mkdirSync(temporaryDir, { recursive: true });

const runtimeFiles = [
  'manifest.json',
  'scripts/background.js',
  'scripts/composeContentScript.js',
  'scripts/shared.js',
  'ui',
  '_locales',
  'LICENSE'
];

for (const file of runtimeFiles) {
  cpSync(resolve(root, file), resolve(temporaryDir, file), { recursive: true });
}

createZip(xpiFile, temporaryDir, runtimeFiles);

const sourceFiles = [
  'manifest.json',
  'package.json',
  'package-lock.json',
  'scripts',
  'tests',
  'ui',
  '_locales',
  'README.md',
  'LICENSE'
];

createZip(sourceZipFile, root, sourceFiles);

console.log(`Distribution created: ${outputDir} (version ${manifest.version})`);
console.log(`Temporary installation: ${temporaryDir}`);
console.log(`XPI: ${xpiFile}`);
console.log(`Source ZIP: ${sourceZipFile}`);
