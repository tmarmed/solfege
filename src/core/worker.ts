// Web Worker : l'analyse (lourde) tourne ici, hors de l'interface.

import * as ort from 'onnxruntime-web/webgpu';
import { analyzeAudio } from './pipeline';
import type { Models, RawAnalysis, SeparationMode } from './pipeline';
import type { OrtModule, OrtSession } from './ort';

export interface AnalyzeRequest {
  type: 'analyze';
  baseUrl: string;
  channels: Float32Array[];
  sampleRate: number;
  mode: SeparationMode;
}
export type WorkerReply =
  | { type: 'progress'; fraction: number; message: string }
  | { type: 'done'; raw: RawAnalysis; backend: string }
  | { type: 'error'; message: string };

const post = (m: WorkerReply) => (self as unknown as Worker).postMessage(m);
const CACHE = 'solfege-modeles-v1';

async function fetchModel(url: string, label: string, report: (f: number, m: string) => void): Promise<ArrayBuffer> {
  let cache: Cache | null = null;
  try { cache = await caches.open(CACHE); } catch { /* navigation privée */ }
  const hit = await cache?.match(url);
  if (hit) return hit.arrayBuffer();
  // Certains hébergements limitent la taille par fichier : le modèle peut être livré en morceaux
  // (« fichier.parts.json » donne leur liste et la taille totale).
  const manifest = await fetch(url + '.parts.json').then((r) => (r.ok ? (r.json() as Promise<{ parts: string[]; size: number; sizes?: number[]; encoding?: string }>) : null)).catch(() => null);
  if (manifest && Array.isArray(manifest.parts)) {
    const buf = new Uint8Array(manifest.size);
    let got = 0;
    const dir = url.slice(0, url.lastIndexOf('/') + 1);
    for (const part of manifest.parts) {
      const r = await fetch(dir + part);
      if (!r.ok) throw new Error(`Téléchargement impossible : ${label} (${r.status})`);
      if (manifest.encoding === 'wasm') {
        // morceau emballé dans un module WebAssembly qui ne contient que des données (sa mémoire) :
        // un format binaire accepté par l'hébergement, sans surpoids
        const { instance } = await WebAssembly.instantiate(await r.arrayBuffer());
        const size = manifest.sizes?.[manifest.parts.indexOf(part)] ?? 0;
        buf.set(new Uint8Array((instance.exports.m as WebAssembly.Memory).buffer, 0, size), got);
        got += size;
      } else {
        const bytes = new Uint8Array(await r.arrayBuffer());
        buf.set(bytes, got);
        got += bytes.length;
      }
      report(got / manifest.size, `Téléchargement du modèle « ${label} » ${Math.round((100 * got) / manifest.size)} % (une seule fois)`);
    }
    if (got !== manifest.size) throw new Error(`Téléchargement incomplet : ${label}`);
    try { await cache?.put(url, new Response(buf, { headers: { 'content-type': 'application/octet-stream' } })); } catch { /* quota */ }
    return buf.buffer;
  }
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Téléchargement impossible : ${label} (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    if (total) report(got / total, `Téléchargement du modèle « ${label} » ${Math.round((100 * got) / total)} % (une seule fois)`);
  }
  const buf = new Uint8Array(got);
  let o = 0;
  for (const c of chunks) { buf.set(c, o); o += c.length; }
  try { await cache?.put(url, new Response(buf, { headers: { 'content-type': 'application/octet-stream' } })); } catch { /* quota */ }
  return buf.buffer;
}

let basicPitch: OrtSession | null = null;
let demucs: OrtSession | null = null;
let backend = 'wasm';

self.onmessage = async (ev: MessageEvent<AnalyzeRequest>) => {
  const req = ev.data;
  if (req.type !== 'analyze') return;
  try {
    const om = ort as unknown as OrtModule;
    ort.env.wasm.wasmPaths = req.baseUrl + 'ort/';
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
    const hasGpu = 'gpu' in navigator && !!(await (navigator as unknown as { gpu: { requestAdapter(): Promise<unknown> } }).gpu.requestAdapter().catch(() => null));
    const report = (fraction: number, message = '') => post({ type: 'progress', fraction, message });
    if (!basicPitch) {
      const buf = await fetchModel(req.baseUrl + 'models/basic-pitch.onnx', 'transcription', () => {});
      basicPitch = await om.InferenceSession.create(buf, { executionProviders: ['wasm'] });
    }
    const models: Models = {
      ort: om,
      basicPitch,
      loadDemucs: async () => {
        if (demucs) return demucs;
        const buf = await fetchModel(req.baseUrl + 'models/htdemucs.onnx', 'séparation', (f, m) => report(0.03 * f, m));
        report(0.03, 'Préparation du modèle de séparation');
        if (hasGpu) {
          try {
            demucs = await om.InferenceSession.create(buf, { executionProviders: ['webgpu'] });
            backend = 'webgpu';
            return demucs;
          } catch { /* repli ci-dessous */ }
        }
        demucs = await om.InferenceSession.create(buf, { executionProviders: ['wasm'] });
        backend = 'wasm';
        return demucs;
      },
    };
    const raw = await analyzeAudio({ channels: req.channels, sampleRate: req.sampleRate }, models, req.mode, report);
    post({ type: 'done', raw, backend });
  } catch (e) {
    post({ type: 'error', message: e instanceof Error ? e.message : String(e) });
  }
};
