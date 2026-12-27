// Decode Academix cinematic assets from base64 text chunks in
// assets/cinematic-b64/ into public/cinematic/.
//
// Why: the GitHub connector used to push this repo only accepts UTF-8
// text files, so the MP4/WebP clips cannot be pushed as binaries.
// Storing them base64-encoded keeps every Git-triggered Vercel build
// self-contained; this prebuild step restores the real files so clips
// serve same-origin from public/cinematic/.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = join(root, 'assets', 'cinematic-b64');
const outDir = join(root, 'public', 'cinematic');
const manifest = JSON.parse(readFileSync(join(srcDir, 'manifest.json'), 'utf8'));

mkdirSync(outDir, { recursive: true });
let decoded = 0;
for (const entry of manifest) {
  const outPath = join(outDir, entry.name);
  if (existsSync(outPath)) {
    const existing = readFileSync(outPath);
    if (
      existing.length === entry.size &&
      createHash('sha256').update(existing).digest('hex') === entry.sha256
    ) {
      continue;
    }
  }
  const data = Buffer.from(
    readFileSync(join(srcDir, `${entry.name}.b64`), 'utf8'),
    'base64',
  );
  if (
    data.length !== entry.size ||
    createHash('sha256').update(data).digest('hex') !== entry.sha256
  ) {
    throw new Error(`Cinematic asset failed integrity check: ${entry.name}`);
  }
  writeFileSync(outPath, data);
  decoded += 1;
}
console.log(
  `cinematic assets: ${manifest.length} total, ${decoded} decoded, ${manifest.length - decoded} already present`,
);

// Landing binaries (feature images, fonts, OG image) travel the same way:
// base64 text in assets/landing-b64/, restored to their public/ paths.
const landingDir = join(root, 'assets', 'landing-b64');
if (existsSync(join(landingDir, 'manifest.json'))) {
  const landing = JSON.parse(readFileSync(join(landingDir, 'manifest.json'), 'utf8'));
  let restored = 0;
  for (const entry of landing) {
    const outPath = join(root, entry.path);
    if (existsSync(outPath)) {
      const existing = readFileSync(outPath);
      if (existing.length === entry.size && createHash('sha256').update(existing).digest('hex') === entry.sha256) continue;
    }
    const data = Buffer.from(readFileSync(join(landingDir, `${entry.name}.b64`), 'utf8'), 'base64');
    if (data.length !== entry.size || createHash('sha256').update(data).digest('hex') !== entry.sha256) {
      throw new Error(`Landing asset failed integrity check: ${entry.path}`);
    }
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, data);
    restored += 1;
  }
  console.log(`landing assets: ${landing.length} total, ${restored} decoded`);
}
