// Modèles Whisper de sherpa-onnx (version int8) : téléchargés une fois depuis leur publication GitHub,
// gardés dans node_modules/.cache/whisper, puis extraits. « base » pour le site, « tiny » (plus léger)
// pour le lien Claude. Utilisé par copy-assets.mjs et artefact.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = path.dirname(path.dirname(new URL(import.meta.url).pathname));

/** Noms des 3 fichiers d'un modèle (« base-encoder.int8.onnx »…). */
export const fichiersWhisper = (nom) => [`${nom}-encoder.int8.onnx`, `${nom}-decoder.int8.onnx`, `${nom}-tokens.txt`];

/** Dossier où se trouvent les fichiers du modèle (téléchargés et extraits si besoin). */
export async function modeleWhisper(nom) {
  const cache = path.join(root, 'node_modules/.cache/whisper');
  const dossier = path.join(cache, `sherpa-onnx-whisper-${nom}`);
  if (fichiersWhisper(nom).every((f) => fs.existsSync(path.join(dossier, f)))) return dossier;
  const archive = path.join(cache, `sherpa-onnx-whisper-${nom}.tar.bz2`);
  fs.mkdirSync(cache, { recursive: true });
  if (!fs.existsSync(archive)) {
    console.log(`téléchargement du modèle de transcription (Whisper ${nom})…`);
    const r = await fetch(`https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-${nom}.tar.bz2`);
    if (!r.ok) throw new Error(`erreur ${r.status}`);
    fs.writeFileSync(archive + '.tmp', Buffer.from(await r.arrayBuffer()));
    fs.renameSync(archive + '.tmp', archive);
  }
  execFileSync('tar', ['xjf', archive, '-C', cache, ...fichiersWhisper(nom).map((f) => `sherpa-onnx-whisper-${nom}/${f}`)]);
  return dossier;
}
