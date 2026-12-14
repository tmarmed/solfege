// Web Worker : l'analyse (lourde) tourne ici, hors de l'interface.

import * as ort from 'onnxruntime-web/webgpu';
import { analyzeAudio } from './pipeline';
import type { Models, RawAnalysis, SeparationMode } from './pipeline';
import type { OrtModule, OrtSession } from '../../socle/ia/ort';
import { fetchModel } from '../../socle/modeles';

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
