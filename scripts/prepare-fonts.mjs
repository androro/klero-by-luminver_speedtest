import { copyFile, mkdir, readFile, access } from 'node:fs/promises';
import { dirname, resolve, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const fonts = ['geist', 'geist-mono'];

// Copy the package's normal variable-font stylesheet and only the referenced
// web assets, preserving its relative URLs and license. No runtime CDN.
export async function prepareFonts(projectRoot = root) {
  for (const font of fonts) {
    const source = resolve(projectRoot, 'node_modules', '@fontsource-variable', font);
    const target = resolve(projectRoot, 'public', 'assets', 'fonts', font);
    let css;
    try { css = await readFile(resolve(source, 'wght.css'), 'utf8'); }
    catch (error) {
      throw new Error(`Font ${font} belum terpasang. Jalankan npm install sebelum build/dev.`, { cause: error });
    }
    const references = [...css.matchAll(/url\(\s*(['"]?)([^'"\s)]+)\1\s*\)/g)].map(match => match[2]);
    if (!references.length || references.some(path => !/^\.\/files\/[\w.-]+\.woff2?$/.test(path))) {
      throw new Error(`Unexpected stylesheet assets in ${font}.`);
    }
    let license;
    for (const filename of ['LICENSE', 'LICENSE.txt', 'OFL.txt']) {
      try { await access(resolve(source, filename)); license = filename; break; } catch {}
    }
    if (!license) throw new Error(`Missing font license: ${font}`);
    await mkdir(resolve(target, 'files'), { recursive: true });
    for (const path of new Set(references)) {
      await copyFile(resolve(source, path), resolve(target, 'files', basename(path)));
    }
    await copyFile(resolve(source, license), resolve(target, 'LICENSE.txt'));
    await copyFile(resolve(source, 'wght.css'), resolve(target, 'wght.css'));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await prepareFonts();
  console.log('Geist and Geist Mono assets prepared.');
}
