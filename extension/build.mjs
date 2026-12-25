import { readFile, mkdir, copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const root = path.dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(
  await readFile(path.join(root, 'manifest.json'), 'utf8'),
);
if (manifest.manifest_version !== 3) throw Error('MV3 required');
const files = [
  'manifest.json',
  'background.js',
  'content.js',
  'shared.js',
  'popup.html',
  'popup.css',
  'popup.js',
];
await mkdir(path.join(root, 'dist'), { recursive: true });
for (const file of files) {
  if (file.endsWith('.js'))
    execFileSync(process.execPath, ['--check', path.join(root, file)]);
  await copyFile(path.join(root, file), path.join(root, 'dist', file));
}
console.log('Unpacked extension ready: extension/dist');
