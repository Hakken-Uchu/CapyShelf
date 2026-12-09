// Récupère les 1 000 images de boîtes (public/covers/*.webp, ~34 Mo)
// qui ne sont pas versionnées dans Git. Source : le site déployé.
// Usage : node scripts/fetch-covers.mjs  (lancé automatiquement au build)
import { readdir, readFile, mkdir, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const coversDir = path.join(root, 'public', 'covers');
const BASE = process.env.COVERS_BASE_URL || 'https://capyshelf.vercel.app/covers';

const ids = new Set();
for (const f of await readdir(path.join(root, 'src'))) {
  if (!/^catalog-\d+\.js$/.test(f)) continue;
  const txt = await readFile(path.join(root, 'src', f), 'utf8');
  for (const m of txt.matchAll(/"i":(\d+)/g)) ids.add(m[1]);
}
await mkdir(coversDir, { recursive: true });
const missing = [];
for (const id of ids) {
  try { await access(path.join(coversDir, `${id}.webp`)); }
  catch { missing.push(id); }
}
if (!missing.length) { console.log(`covers: ${ids.size} déjà présentes`); process.exit(0); }
console.log(`covers: téléchargement de ${missing.length}/${ids.size} depuis ${BASE}`);
let ok = 0, fail = 0, idx = 0;
async function worker() {
  while (idx < missing.length) {
    const id = missing[idx++];
    try {
      const r = await fetch(`${BASE}/${id}.webp`);
      if (!r.ok) throw new Error(r.status);
      await writeFile(path.join(coversDir, `${id}.webp`), Buffer.from(await r.arrayBuffer()));
      ok++;
    } catch { fail++; }
  }
}
await Promise.all(Array.from({ length: 16 }, worker));
console.log(`covers: ${ok} téléchargées, ${fail} échecs`);
if (fail) console.warn('covers: certaines boîtes manquent, le jeu reste jouable pour les autres');
