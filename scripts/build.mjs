import { access, readdir, readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generatePayloads } from './generate-payloads.mjs';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
await generatePayloads();
for (const page of ['index.html', 'results.html', 'about.html', 'video.html']) await access(resolve(projectRoot, 'public', page));
for (const height of [360, 720, 1080, 1440, 2160]) await access(resolve(projectRoot, 'public', 'assets', 'video', `${height}.mp4`));
const configuration = JSON.parse(await readFile(resolve(projectRoot, 'vercel.json'), 'utf8'));
if (configuration.outputDirectory !== 'public') throw new Error('Static output directory must be public.');

async function checkScripts(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const filename = resolve(directory, entry.name);
    if (entry.isDirectory()) await checkScripts(filename);
    else if (/\.(m?js)$/.test(entry.name)) execFileSync(process.execPath, ['--check', filename], { stdio: 'pipe' });
  }
}
for (const directory of ['api', 'lib', 'public/js', 'scripts']) await checkScripts(resolve(projectRoot, directory));
console.log('Build ready: public/ plus 3 Vercel Functions. No frontend bundler or runtime dependencies.');
