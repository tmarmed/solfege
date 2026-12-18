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
  ecole: ['ocr', 'exemples-ecole', 'manifest-ecole.webmanifest', 'favicon-ecole.svg', 'apple-touch-icon-ecole.png', 'icone-ecole-192.png', 'icone-ecole-512.png'],
  recherche: ['exemples-recherche'],
  // Les services de l'Atelier (src/services) ne sont publiés qu'avec l'atelier.
  karaoke: ['models/htdemucs.onnx', 'ort'],
  transcription: ['models/whisper', 'ort'],
  texte: ['ocr'],
  detourage: ['models/u2netp.onnx', 'ort'],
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
// Demi-précision (F16=htdemucs.onnx) : les poids du modèle (nombres à virgule sur 4 octets) voyagent sur
// 2 octets, et le navigateur les remet sur 4 avant de charger le modèle (src/socle/modeles.ts). Le fichier
// est deux fois plus léger, pour tenir dans la limite d'un lien Claude (256 Mo) ; le reste du fichier est inchangé.
const F16 = (process.env.F16 ?? '').split(',').map((f) => f.trim()).filter(Boolean);
function varint(b, i) { let v = 0, m = 1, x; do { x = b[i++]; v += (x & 0x7f) * m; m *= 128; } while (x & 0x80); return [v, i]; }
function champs(b, debut, fin, rappel) {
  for (let i = debut; i < fin;) {
    let cle; [cle, i] = varint(b, i);
    const no = Math.floor(cle / 8), type = cle & 7;
    if (type === 0) { let v; [v, i] = varint(b, i); rappel(no, type, v, v); }
    else if (type === 1) i += 8;
    else if (type === 5) i += 4;
    else if (type === 2) { let n; [n, i] = varint(b, i); rappel(no, type, i, i + n); i += n; }
    else throw new Error('protobuf inattendu');
  }
}
/** Plages [début, longueur] des poids float32 du modèle ONNX (initialiseurs du graphe). */
function poidsFloat32(b) {
  const plages = [];
  champs(b, 0, b.length, (no, t, d, f) => {
    if (no !== 7 || t !== 2) return; // ModelProto.graph
    champs(b, d, f, (no2, t2, d2, f2) => {
      if (no2 !== 5 || t2 !== 2) return; // GraphProto.initializer
      let type = 0, brut = null;
      champs(b, d2, f2, (no3, t3, d3, f3) => {
        if (no3 === 2 && t3 === 0) type = d3;
        if ((no3 === 9 || no3 === 4) && t3 === 2) brut = [d3, f3 - d3];
      });
      if (type === 1 && brut && brut[1] >= 4096 && brut[1] % 4 === 0) plages.push(brut);
    });
  });
  return plages.sort((a, b2) => a[0] - b2[0]);
}
const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
function versF16(x) {
  f32[0] = x; const v = u32[0];
  const signe = (v >>> 16) & 0x8000, e = ((v >>> 23) & 0xff) - 112, m = (v & 0x7fffff) | 0x800000;
  if (((v >>> 23) & 0xff) === 0xff) return signe | 0x7c00 | (v & 0x7fffff ? 0x200 : 0);
  if (e >= 31) return signe | 0x7c00;
  const decalage = e > 0 ? 13 : 14 - e; // e <= 0 : nombre sous-normal en demi-précision
  if (decalage > 24) return signe;
  let h = m >>> decalage;
  const reste = m & ((1 << decalage) - 1), moitie = 1 << (decalage - 1);
  if (reste > moitie || (reste === moitie && (h & 1))) h++; // arrondi au plus proche, pair en cas d'égalité
  return signe | (e > 0 ? ((e << 10) + h - 0x400) : h);
}
function demiPrecision(data) {
  const plages = poidsFloat32(data);
  const morceaux = []; let pos = 0;
  for (const [d, n] of plages) {
    morceaux.push(data.subarray(pos, d));
    const src = new DataView(data.buffer, data.byteOffset + d, n), dst = Buffer.alloc(n / 2);
    for (let k = 0; k < n / 4; k++) dst.writeUInt16LE(versF16(src.getFloat32(k * 4, true)), k * 2);
    morceaux.push(dst); pos = d + n;
  }
  morceaux.push(data.subarray(pos));
  return { donnees: Buffer.concat(morceaux), plages };
}
function emballer(fichier) {
  let data = fs.readFileSync(fichier);
  const taille = data.length;
  let f16 = undefined;
  if (F16.includes(path.basename(fichier))) { const r = demiPrecision(data); data = r.donnees; f16 = r.plages; }
  const f = path.basename(fichier);
  const parts = [], sizes = [];
  for (let i = 0, n = 0; i < data.length; i += PART, n++) {
    const name = `${f}.part${n}.wasm`;
    const chunk = data.subarray(i, i + PART);
    fs.writeFileSync(path.join(path.dirname(fichier), name), wasmData(chunk));
    parts.push(name); sizes.push(chunk.length);
  }
  fs.writeFileSync(fichier + '.parts.json', JSON.stringify({ parts, sizes, size: taille, encoding: 'wasm', ...(f16 ? { f16 } : {}) }));
  fs.rmSync(fichier);
}
// Transcription : WHISPER=aucun (lien Claude, trop petit pour ce modèle) le retire, et l'application le dit ;
// WHISPER=tiny prend le modèle « tiny », plus léger que « base » (par défaut).
const whisper = path.join(out, 'models/whisper');
const modeleVoulu = (process.env.WHISPER ?? '').trim();
if (fs.existsSync(whisper) && modeleVoulu === 'aucun') {
  fs.rmSync(whisper, { recursive: true, force: true });
  fs.mkdirSync(whisper, { recursive: true });
  fs.writeFileSync(path.join(whisper, 'modele.json'), JSON.stringify({ nom: 'aucun' }));
} else if (fs.existsSync(whisper) && modeleVoulu && modeleVoulu !== 'base') {
  const { fichiersWhisper, modeleWhisper } = await import('./whisper.mjs');
  const dossier = await modeleWhisper(modeleVoulu);
  fs.rmSync(whisper, { recursive: true, force: true });
  fs.mkdirSync(whisper, { recursive: true });
  for (const f of fichiersWhisper(modeleVoulu)) fs.copyFileSync(path.join(dossier, f), path.join(whisper, f));
  fs.writeFileSync(path.join(whisper, 'modele.json'), JSON.stringify({ nom: modeleVoulu }));
}
if (fs.existsSync(whisper)) for (const f of fs.readdirSync(whisper)) if (!f.endsWith('.json')) emballer(path.join(whisper, f));
for (const f of ['htdemucs.onnx', 'basic-pitch.onnx', 'profondeur.onnx', 'u2netp.onnx']) {
  const model = path.join(out, 'models', f);
  if (fs.existsSync(model)) emballer(model);
}
// École et Texte d'une photo : les langues de l'outil de lecture des photos (binaires).
for (const f of ['ocr/fra.traineddata.gz', 'ocr/eng.traineddata.gz', 'ocr/ara.traineddata.gz']) {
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
