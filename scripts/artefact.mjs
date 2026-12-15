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
// Une compilation = une application du socle, ou toutes (atelier) (VITE_APPLICATION, voir src/applications.tsx) :
// on ne garde que ses modèles d'IA et ses fichiers.
const application = (process.env.VITE_APPLICATION ?? '').trim().toLowerCase() || 'atelier';
const FICHIERS = {
  solfege: ['models/htdemucs.onnx', 'models/basic-pitch.onnx', 'exemples', 'manifest.webmanifest', 'favicon.svg', 'apple-touch-icon.png', 'icone-192.png', 'icone-512.png', 'ort'],
  balade: ['models/profondeur.onnx', 'exemples-balade', 'manifest-balade.webmanifest', 'favicon-balade.svg', 'apple-touch-icon-balade.png', 'icone-balade-192.png', 'icone-balade-512.png', 'ort'],
  aretenir: ['models/aretenir', 'ocr', 'exemples-aretenir', 'manifest-aretenir.webmanifest', 'favicon-aretenir.svg', 'apple-touch-icon-aretenir.png', 'icone-aretenir-192.png', 'icone-aretenir-512.png'],
  recherche: ['exemples-recherche'],
};
// L'atelier (par défaut) réunit toutes les applications : il garde tout.
FICHIERS.atelier = [...Object.values(FICHIERS).flat(), 'manifest-atelier.webmanifest', 'favicon-atelier.svg', 'apple-touch-icon-atelier.png', 'icone-atelier-192.png', 'icone-atelier-512.png'];
// Les fichiers des autres applications sont retirés (ceux que l'application partage restent).
const AUTRES = [...new Set(Object.entries(FICHIERS).filter(([a]) => a !== application).flatMap(([, f]) => f))].filter((f) => !FICHIERS[application].includes(f));
for (const f of AUTRES) fs.rmSync(path.join(out, f), { recursive: true, force: true });
// VITE_SEPARATION=non : sans le modèle de séparation de Solfège (170 Mo), pour que l'atelier tienne dans un artefact (256 Mo).
if ((process.env.VITE_SEPARATION ?? '').trim().toLowerCase() === 'non') fs.rmSync(path.join(out, 'models/htdemucs.onnx'), { force: true });
// Les artefacts ne servent pas les fichiers .onnx ni les binaires quelconques : chaque modèle est
// emballé dans des modules WebAssembly ne contenant que des données (28 Mo chacun), avec la liste des morceaux.
const leb = (n) => { const o = []; do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; o.push(b); } while (n); return o; };
function wasmData(bytes) {
  const section = (id, body) => Buffer.concat([Buffer.from([id, ...leb(body.length)]), body]);
  const memory = section(5, Buffer.from([1, 0, ...leb(Math.ceil(bytes.length / 65536))]));
  const exports_ = section(7, Buffer.from([1, 1, 0x6d, 2, 0])); // export « m » : la mémoire 0
  const data = section(11, Buffer.concat([Buffer.from([1, 0, 0x41, 0, 0x0b, ...leb(bytes.length)]), bytes]));
  return Buffer.concat([Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]), memory, exports_, data]);
}
// Taille des morceaux (Mo) : 28 par défaut (artefact Claude), plus petite pour un CDN qui préfère les petits fichiers.
const PART = Math.round(Number(process.env.CHUNK_MB || 28) * 1024 * 1024);
function emballer(fichier) {
  const data = fs.readFileSync(fichier);
  const f = path.basename(fichier);
  const parts = [], sizes = [];
  for (let i = 0, n = 0; i < data.length; i += PART, n++) {
    const name = `${f}.part${n}.wasm`;
    const chunk = data.subarray(i, i + PART);
    fs.writeFileSync(path.join(path.dirname(fichier), name), wasmData(chunk));
    parts.push(name); sizes.push(chunk.length);
  }
  fs.writeFileSync(fichier + '.parts.json', JSON.stringify({ parts, sizes, size: data.length, encoding: 'wasm' }));
  fs.rmSync(fichier);
}
for (const f of ['htdemucs.onnx', 'basic-pitch.onnx', 'profondeur.onnx']) {
  const model = path.join(out, 'models', f);
  if (fs.existsSync(model)) emballer(model);
}
// À retenir : la langue de l'outil de lecture et les vecteurs du vocabulaire (binaires).
for (const f of ['ocr/fra.traineddata.gz', 'models/aretenir/vecteurs-fr.bin']) {
  if (fs.existsSync(path.join(out, f))) emballer(path.join(out, f));
}
// Lieux en 3D des exemples de Balade (.spz) : même emballage (fichiers binaires refusés tels quels).
const dirBalade = path.join(out, 'exemples-balade');
if (fs.existsSync(dirBalade)) for (const f of fs.readdirSync(dirBalade)) if (f.endsWith('.spz')) emballer(path.join(dirBalade, f));
// Site livré (VITE_DEMO=non) : pas de démo, donc pas d'exemples de démo. On ne garde que l'exemple
// déposé dans l'historique Google à la première connexion (Amazing Grace).
if (application === 'solfege' && (process.env.VITE_DEMO ?? '').trim().toLowerCase() === 'non') {
  const garder = '09_groupe_complet';
  const dir = path.join(out, 'exemples');
  for (const f of fs.readdirSync(dir)) if (!f.startsWith(garder)) fs.rmSync(path.join(dir, f));
  const index = JSON.parse(fs.readFileSync(path.join(src, 'exemples/index.json'), 'utf8')).filter((e) => e.id === `exemple-${garder}`);
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(index));
}
// Balade livrée (VITE_DEMO=non) : pas de mode démo, donc pas d'exemples.
if (application === 'balade' && (process.env.VITE_DEMO ?? '').trim().toLowerCase() === 'non') {
  fs.rmSync(path.join(out, 'exemples-balade'), { recursive: true, force: true });
}
const list = [];
const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else list.push([path.relative(out, p), fs.statSync(p).size]); } };
walk(out);
for (const [f, s] of list) console.log(String(Math.round(s / 1024)).padStart(7), 'ko', f);
