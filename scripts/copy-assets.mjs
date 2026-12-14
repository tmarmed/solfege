// Copie dans public/ les fichiers lourds fournis par npm (non versionnés dans git) :
// le moteur ONNX Runtime (WebAssembly) et le modèle de séparation Demucs.
import fs from 'node:fs';
import path from 'node:path';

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

// À retenir : l'outil de lecture du texte (Tesseract) et sa langue, servis par l'application elle-même.
const ocr = path.join(root, 'public/ocr');
copy(path.join(root, 'node_modules/tesseract.js/dist/worker.min.js'), path.join(ocr, 'worker.min.js'));
for (const variante of ['', 'simd-', 'relaxedsimd-']) {
  const f = `tesseract-core-${variante}lstm.wasm.js`;
  copy(path.join(root, 'node_modules/tesseract.js-core', f), path.join(ocr, f));
}
copy(path.join(root, 'node_modules/@tesseract.js-data/fra/4.0.0_best_int/fra.traineddata.gz'), path.join(ocr, 'fra.traineddata.gz'));
