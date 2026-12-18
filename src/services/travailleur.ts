// Web Worker des services : les calculs d'IA (détourage, séparation de la voix, transcription) tournent
// ici, hors de l'interface. Les modèles passent par le téléchargement commun (src/socle/modeles.ts).

import * as ort from 'onnxruntime-web/webgpu';
import { fetchModel } from '../socle/modeles';
import type { OrtModule, OrtSession } from '../socle/ia/ort';
import { separate } from '../socle/ia/separation';
import { transcrire } from './whisper';
import type { Segment } from './whisper';

export type DemandeCalcul =
  | { type: 'detourage'; images: Uint8ClampedArray[]; cote: number }
  | { type: 'karaoke'; canaux: Float32Array[] }
  | { type: 'transcription'; son: Float32Array; langue: string };

export type ReponseCalcul =
  | { type: 'avancement'; fraction: number; message: string }
  | { type: 'fini'; resultat: unknown }
  | { type: 'erreur'; message: string };

const envoyer = (m: ReponseCalcul, transfert: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfert);
const om = ort as unknown as OrtModule;
const sessions = new Map<string, Promise<OrtSession>>();
let base = '';

async function gpu(): Promise<boolean> {
  const n = navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } };
  return !!n.gpu && !!(await n.gpu.requestAdapter().catch(() => null));
}

/** Session ONNX d'un modèle, ouverte une fois (WebGPU si possible pour les gros modèles). */
function session(chemin: string, nom: string, avancer: (f: number, m: string) => void, webgpu = false): Promise<OrtSession> {
  let s = sessions.get(chemin);
  if (!s) {
    s = (async () => {
      const octets = await fetchModel(base + chemin, nom, avancer);
      avancer(1, `Préparation du modèle « ${nom} »`);
      if (webgpu && (await gpu())) {
        try { return await om.InferenceSession.create(octets, { executionProviders: ['webgpu'] }); } catch { /* repli ci-dessous */ }
      }
      return om.InferenceSession.create(octets, { executionProviders: ['wasm'] });
    })();
    s.catch(() => sessions.delete(chemin));
    sessions.set(chemin, s);
  }
  return s;
}

/** Détourage (U²-Net p) : un masque de 0 à 255 par image, au format du modèle. */
async function detourer(images: Uint8ClampedArray[], cote: number, avancer: (f: number, m: string) => void): Promise<Uint8Array[]> {
  const moyenne = [0.485, 0.456, 0.406], ecart = [0.229, 0.224, 0.225];
  const s = await session('models/u2netp.onnx', 'Détourage', (f, m) => avancer(0.1 * f, m));
  const n = cote * cote;
  const masques: Uint8Array[] = [];
  for (let k = 0; k < images.length; k++) {
    avancer(0.1 + (0.9 * k) / images.length, images.length > 1 ? `Détourage de la photo ${k + 1} sur ${images.length}` : 'Détourage');
    const px = images[k];
    let max = 1e-6;
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) max = Math.max(max, px[i * 4 + c]);
    const entree = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) entree[c * n + i] = (px[i * 4 + c] / max - moyenne[c]) / ecart[c];
    const sortie = await s.run({ [s.inputNames[0]]: new om.Tensor('float32', entree, [1, 3, cote, cote]) });
    const d = sortie[s.outputNames[0]].data as Float32Array;
    let bas = Infinity, haut = -Infinity;
    for (let i = 0; i < n; i++) { if (d[i] < bas) bas = d[i]; if (d[i] > haut) haut = d[i]; }
    const masque = new Uint8Array(n), e = 255 / Math.max(1e-8, haut - bas);
    for (let i = 0; i < n; i++) masque[i] = Math.round((d[i] - bas) * e);
    masques.push(masque);
  }
  return masques;
}

self.onmessage = async (ev: MessageEvent<DemandeCalcul & { base: string }>) => {
  const d = ev.data;
  base = d.base;
  ort.env.wasm.wasmPaths = base + 'ort/';
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  const avancer = (fraction: number, message: string) => envoyer({ type: 'avancement', fraction, message });
  try {
    if (d.type === 'detourage') {
      const masques = await detourer(d.images, d.cote, avancer);
      envoyer({ type: 'fini', resultat: masques }, masques.map((m) => m.buffer));
    } else if (d.type === 'karaoke') {
      const s = await session('models/htdemucs.onnx', 'Séparation', (f, m) => avancer(0.05 * f, m), true);
      avancer(0.05, 'Séparation de la voix');
      const pistes = await separate(om, s, d.canaux, (f) => avancer(0.05 + 0.9 * f, `Séparation de la voix ${Math.round(100 * f)} %`));
      const tout = [...pistes.vocals, ...pistes.drums, ...pistes.bass, ...pistes.other];
      envoyer({ type: 'fini', resultat: pistes }, [...new Set(tout.map((c) => c.buffer))]);
    } else {
      // Le modèle livré avec ce site : « base » (sur le site), « tiny » (plus léger, sur le lien Claude).
      const choix = await fetch(base + 'models/whisper/modele.json').then((r) => r.json() as Promise<{ nom: string }>).catch(() => ({ nom: 'base' }));
      const dossier = `models/whisper/${choix.nom}-`;
      const charger = (f: number, m: string) => avancer(0.08 * f, m);
      const [encodeur, decodeur, jetons] = await Promise.all([
        session(`${dossier}encoder.int8.onnx`, 'Transcription', charger),
        session(`${dossier}decoder.int8.onnx`, 'Transcription', charger),
        fetchModel(base + `${dossier}tokens.txt`, 'Transcription', () => {}),
      ]);
      const r = await transcrire(ort as unknown as typeof import('onnxruntime-web'), encodeur as unknown as import('onnxruntime-web').InferenceSession, decodeur as unknown as import('onnxruntime-web').InferenceSession, new Uint8Array(jetons), d.son, d.langue, (f, m) => avancer(0.08 + 0.92 * f, m));
      envoyer({ type: 'fini', resultat: { ...r, modele: choix.nom } satisfies { langue: string; segments: Segment[]; modele: string } });
    }
  } catch (e) {
    envoyer({ type: 'erreur', message: e instanceof Error ? e.message : String(e) });
  }
};
