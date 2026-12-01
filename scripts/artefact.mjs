// Prépare dist-artefact/ : le site compilé, adapté à une page hébergée par Claude (artefact).
// – les modèles sont convertis en fichiers texte de 32 Mo au plus (types et taille acceptés) ;
// – le doublon du moteur WebAssembly émis par Vite dans assets/ est retiré.
// Usage : npm run build && node scripts/artefact.mjs
import fs from 'node:fs';
import path from 'node:path';

const root = path.dirname(path.dirname(new URL(import.meta.url).pathname));
const src = path.join(root, 'dist'), out = path.join(root, 'dist-artefact');
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(src, out, { recursive: true });
for (const f of fs.readdirSync(path.join(out, 'assets'))) if (f.endsWith('.wasm')) fs.rmSync(path.join(out, 'assets', f));
// Les artefacts ne servent pas les fichiers .onnx ni les binaires quelconques : chaque modèle est
// converti en fichiers texte (base64) de 24 Mo de données (32 Mo de texte), avec une liste des morceaux.
const PART = 24_000_000; // multiple de 3 : chaque morceau se décode seul
for (const f of ['htdemucs.onnx', 'basic-pitch.onnx']) {
  const model = path.join(out, 'models', f);
  const data = fs.readFileSync(model);
  const parts = [];
  for (let i = 0, n = 0; i < data.length; i += PART, n++) {
    const name = `${f}.part${n}.txt`;
    fs.writeFileSync(path.join(out, 'models', name), data.subarray(i, i + PART).toString('base64'));
    parts.push(name);
  }
  fs.writeFileSync(model + '.parts.json', JSON.stringify({ parts, size: data.length, encoding: 'base64' }));
  fs.rmSync(model);
}
const list = [];
const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else list.push([path.relative(out, p), fs.statSync(p).size]); } };
walk(out);
for (const [f, s] of list) console.log(String(Math.round(s / 1024)).padStart(7), 'ko', f);
