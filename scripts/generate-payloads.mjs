import { randomBytes } from 'node:crypto';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const PAYLOADS = Object.freeze([
  { name: '4kb.bin', bytes: 4_000 },
  { name: '16kb.bin', bytes: 16_000 },
  { name: '64kb.bin', bytes: 64_000 },
  { name: '256kb.bin', bytes: 256_000 },
  { name: '1mb.bin', bytes: 1_000_000 },
  { name: '5mb.bin', bytes: 5_000_000 },
  { name: '10mb.bin', bytes: 10_000_000 },
]);

export async function generatePayloads({ force = false } = {}) {
  const directory = resolve(projectRoot, 'public/assets/payloads');
  await mkdir(directory, { recursive: true });
  for (const payload of PAYLOADS) {
    const filename = resolve(directory, payload.name);
    const existing = await stat(filename).catch(() => null);
    if (!force && existing?.size === payload.bytes) continue;
    // Crypto-random bytes avoid artificial throughput from compressible zeros.
    // Each file is generated once and remains a static CDN asset at runtime.
    await writeFile(filename, randomBytes(payload.bytes));
  }
  return PAYLOADS;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await generatePayloads({ force: process.argv.includes('--force') });
  console.log('Static payloads ready: 4 KB through 10 MB (decimal bytes).');
}
