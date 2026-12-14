// Web Worker de Balade : l'IA de profondeur et la construction du lieu en 3D tournent ici, hors de
// l'interface (qui reste fluide).

import * as ort from 'onnxruntime-web/webgpu';
import { fetchModel } from '../socle/modeles';
import type { DemandeScene, ReponseScene } from './messages';
import { construireScene } from './scene';
import type { CarteProfondeur, ImageRgba } from './scene';
import { profondeurFine } from './tuiles';

const post = (m: ReponseScene, transfert: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfert);

let session: ort.InferenceSession | null = null;
let moteur = 'wasm';

async function ouvrirModele(baseUrl: string, report: (f: number, m: string) => void): Promise<ort.InferenceSession> {
  if (session) return session;
  ort.env.wasm.wasmPaths = baseUrl + 'ort/';
  ort.env.logLevel = 'error';
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  const buf = await fetchModel(baseUrl + 'models/profondeur.onnx', 'profondeur', report);
  report(1, 'Préparation de l’IA de profondeur');
  const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  if (gpu && (await gpu.requestAdapter().catch(() => null))) {
    try {
      session = await ort.InferenceSession.create(buf, { executionProviders: ['webgpu'], logSeverityLevel: 3 });
      moteur = 'webgpu';
      return session;
    } catch { /* repli sur le processeur ci-dessous */ }
  }
  session = await ort.InferenceSession.create(buf, { executionProviders: ['wasm'], logSeverityLevel: 3 });
  moteur = 'wasm';
  return session;
}

/** Image carrée → tenseur normalisé comme à l'entraînement du modèle (moyenne et écart-type ImageNet). */
function tenseur(carre: ImageRgba): Float32Array {
  const n = carre.width * carre.height;
  const out = new Float32Array(3 * n);
  const moy = [0.485, 0.456, 0.406], et = [0.229, 0.224, 0.225];
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) out[c * n + i] = (carre.data[4 * i + c] / 255 - moy[c]) / et[c];
  }
  return out;
}

self.onmessage = async (ev: MessageEvent<DemandeScene>) => {
  const req = ev.data;
  if (req.type !== 'scene') return;
  let etape = 'téléchargement de l’IA de profondeur';
  try {
    const report = (fraction: number, message: string) => post({ type: 'progress', fraction, message });
    const s = await ouvrirModele(req.baseUrl, (f, m) => report(0.05 + 0.45 * f, m));
    etape = 'calcul de la profondeur';
    report(0.55, `Calcul de la profondeur (${moteur === 'webgpu' ? 'carte graphique' : 'processeur'})`);
    const inferer = async (carre: ImageRgba): Promise<Float32Array> => {
      const entree = new ort.Tensor('float32', tenseur(carre), [1, 3, carre.height, carre.width]);
      const sortie = await s.run({ [s.inputNames[0]]: entree });
      return new Float32Array((sortie[s.outputNames[0]] as ort.Tensor).data as Float32Array);
    };
    const debut = performance.now();
    const profondeur = await inferer(req.carre);
    const duree = performance.now() - debut;
    let carte: CarteProfondeur = { data: profondeur, width: req.carre.width, height: req.carre.height };
    // Contours fins : l'IA repasse sur 4 morceaux de la photo, vus de plus près. Sur un appareil trop
    // lent (plus de 4 s par passage), on s'en tient à la vue d'ensemble pour ne pas faire attendre.
    if (duree < 4000) {
      etape = 'calcul des contours fins';
      try {
        carte = await profondeurFine(req.photo, profondeur, req.carre.width, 2, inferer, (fait, total) => report(0.55 + (0.25 * fait) / total, `Contours fins (${fait} sur ${total})`));
      } catch { /* en cas d'échec (mémoire…), la vue d'ensemble suffit */ }
    }
    etape = 'construction du lieu en 3D';
    report(0.8, 'Construction du lieu en 3D');
    const scene = construireScene(req.photo, carte);
    post({ type: 'done', scene, moteur, profondeur }, [scene.centres.buffer, scene.echelles.buffer, scene.rotations.buffer, scene.couleurs.buffer, scene.opacites.buffer, profondeur.buffer]);
  } catch (e) {
    post({ type: 'error', message: e instanceof Error ? e.message : String(e), etape });
  }
};
