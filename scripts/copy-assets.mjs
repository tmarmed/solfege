// Copie dans public/ les fichiers lourds fournis par npm (non versionnés dans git) :
// le moteur ONNX Runtime (WebAssembly) et le modèle de séparation Demucs.
import fs from 'node:fs';
import path from 'node:path';
import { fichiersWhisper, modeleWhisper } from './whisper.mjs';

const root = path.dirname(path.dirname(new URL(import.meta.url).pathname));
const copy = (from, to) => {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  if (fs.existsSync(to) && fs.statSync(to).size === fs.statSync(from).size) return;
  fs.copyFileSync(from, to);
  console.log('copié', path.relative(root, to));
};
const ortDist = path.join(root, 'node_modules/onnxruntime-web/dist');
for (const f of fs.readdirSync(ortDist)) {
  // la variante « asyncify » est celle qu'utilise onnxruntime-web/webgpu (WebGPU + repli WebAssembly)
  if (/^ort-wasm-simd-threaded\.asyncify\.(mjs|wasm)$/.test(f)) copy(path.join(ortDist, f), path.join(root, 'public/ort', f));
}
copy(path.join(root, 'node_modules/demucs/htdemucs.onnx'), path.join(root, 'public/models/htdemucs.onnx'));

// Exemples du mode démo : l'audio vient du corpus de test (pour ne pas le dupliquer dans git).
const exemples = path.join(root, 'public/exemples/index.json');
if (fs.existsSync(exemples)) {
  for (const e of JSON.parse(fs.readFileSync(exemples, 'utf8'))) {
    const name = e.id.replace(/^exemple-/, '') + '.ogg';
    copy(path.join(root, 'tests/corpus', name), path.join(root, 'public/exemples', name));
  }
}

// Exemples du mode démo de Balade : les photos viennent des photos de test (pour ne pas les dupliquer dans git).
const exemplesBalade = path.join(root, 'public/exemples-balade/index.json');
if (fs.existsSync(exemplesBalade)) {
  for (const e of JSON.parse(fs.readFileSync(exemplesBalade, 'utf8'))) {
    const name = e.id.replace(/^exemple-/, '') + '.jpg';
    copy(path.join(root, 'tests/balade', name), path.join(root, 'public/exemples-balade', name));
  }
}

// Exemples du mode démo d'À retenir : les photos viennent des pages de test.
const exemplesARetenir = path.join(root, 'public/exemples-aretenir/index.json');
if (fs.existsSync(exemplesARetenir)) {
  for (const e of JSON.parse(fs.readFileSync(exemplesARetenir, 'utf8'))) {
    for (const f of e.fichiers) {
      const name = f.fileId.split('|')[2];
      if (f.kind === 'image') copy(path.join(root, 'tests/aretenir', name), path.join(root, 'public/exemples-aretenir', name));
    }
  }
}

// À retenir et Texte d'une photo : l'outil de lecture du texte (Tesseract) et ses langues, servis par l'application elle-même.
const ocr = path.join(root, 'public/ocr');
copy(path.join(root, 'node_modules/tesseract.js/dist/worker.min.js'), path.join(ocr, 'worker.min.js'));
for (const variante of ['', 'simd-', 'relaxedsimd-']) {
  const f = `tesseract-core-${variante}lstm.wasm.js`;
  copy(path.join(root, 'node_modules/tesseract.js-core', f), path.join(ocr, f));
}
// Langues : le français (À retenir, Texte d'une photo), l'anglais et l'arabe (Texte d'une photo).
for (const langue of ['fra', 'eng', 'ara']) {
  copy(path.join(root, `node_modules/@tesseract.js-data/${langue}/4.0.0_best_int/${langue}.traineddata.gz`), path.join(ocr, `${langue}.traineddata.gz`));
}

// Transcription : le modèle Whisper « base » (~160 Mo), trop gros pour git : téléchargé une fois
// (scripts/whisper.mjs). Sans réseau, la transcription est seulement indisponible : la compilation continue.
const whisper = path.join(root, 'public/models/whisper');
if (!fichiersWhisper('base').every((f) => fs.existsSync(path.join(whisper, f)))) {
  try {
    const dossier = await modeleWhisper('base');
    for (const f of fichiersWhisper('base')) copy(path.join(dossier, f), path.join(whisper, f));
  } catch (e) {
    console.warn(`Modèle de transcription indisponible (${e.message}) : la transcription ne marchera pas sur ce site.`);
  }
}
fs.mkdirSync(whisper, { recursive: true });
fs.writeFileSync(path.join(whisper, 'modele.json'), JSON.stringify({ nom: 'base' }));
