import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const outputDir = resolve(root, 'distribution');
const temporaryDir = resolve(outputDir, 'temporary');
const xpiFile = resolve(outputDir, 'image-compressor.xpi');
const sourceZipFile = resolve(outputDir, 'image-compressor-source.zip');

const manifestPath = resolve(root, 'manifest.json');
if (!existsSync(manifestPath)) {
  throw new Error('manifest.json was not found');
}

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

rmSync(outputDir, { recursive: true, force: true });
mkdirSync(temporaryDir, { recursive: true });
mkdirSync(resolve(temporaryDir, 'scripts'), { recursive: true });

const runtimeFiles = [
  'manifest.json',
  'scripts/background.js',
  'scripts/composeContentScript.js',
  'ui',
  '_locales',
  'LICENSE'
];

for (const file of runtimeFiles) {
  cpSync(resolve(root, file), resolve(temporaryDir, file), { recursive: true });
}

execFileSync('zip', ['-r', xpiFile, '.'], {
  cwd: temporaryDir,
  stdio: 'inherit'
});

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

execFileSync('zip', ['-r', sourceZipFile, ...sourceFiles], {
  cwd: root,
  stdio: 'inherit'
});

console.log(`Distribution created: ${outputDir} (version ${manifest.version})`);
console.log(`Temporary installation: ${temporaryDir}`);
console.log(`XPI: ${xpiFile}`);
console.log(`Source ZIP: ${sourceZipFile}`);
