// Côté page : décodage du fichier audio et dialogue avec le Web Worker d'analyse.

import type { RawAnalysis, SeparationMode } from '../core/pipeline';
import type { AnalyzeRequest, WorkerReply } from '../core/worker';

export interface DecodedAudio { channels: Float32Array[]; sampleRate: number; durationSeconds: number }

/** Décode n'importe quel format lu par le navigateur (MP3, WAV, M4A, OGG, FLAC…) en 44,1 kHz. */
export async function decodeAudio(file: Blob): Promise<DecodedAudio> {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx({ sampleRate: 44100 });
  try {
    const buf = await ctx.decodeAudioData(await file.arrayBuffer());
    const channels: Float32Array[] = [];
    for (let c = 0; c < Math.min(2, buf.numberOfChannels); c++) channels.push(new Float32Array(buf.getChannelData(c)));
    return { channels, sampleRate: buf.sampleRate, durationSeconds: buf.duration };
  } catch {
    throw new Error('Ce fichier audio ne peut pas être lu par le navigateur. Essayez un MP3, WAV ou M4A.');
  } finally {
    void ctx.close();
  }
}

let worker: Worker | null = null;
let occupe = false;

export function analyze(
  audio: DecodedAudio,
  mode: SeparationMode,
  onProgress: (fraction: number, message: string) => void,
): Promise<{ raw: RawAnalysis; backend: string }> {
  if (occupe) return Promise.reject(new Error('Une autre analyse est déjà en cours sur cet appareil : attendez qu’elle se termine.'));
  occupe = true;
  worker ??= new Worker(new URL('../core/worker.ts', import.meta.url), { type: 'module' });
  const w = worker;
  return new Promise<{ raw: RawAnalysis; backend: string }>((resolve, reject) => {
    w.onmessage = (ev: MessageEvent<WorkerReply>) => {
      const m = ev.data;
      if (m.type === 'progress') onProgress(m.fraction, m.message);
      else if (m.type === 'done') { console.info(`Solfège : calcul ${m.raw.separated ? 'avec séparation (' + m.backend + ')' : 'sans séparation'}`); resolve({ raw: m.raw, backend: m.backend }); }
      else reject(new Error(m.message));
    };
    w.onerror = (e) => {
      worker = null;
      const ou = e.filename ? ` (${e.filename.split('/').pop()}:${e.lineno})` : '';
      reject(new Error(`Le module de calcul s’est arrêté : ${e.message || 'erreur inconnue'}${ou}`));
    };
    const req: AnalyzeRequest = {
      type: 'analyze',
      baseUrl: new URL(import.meta.env.BASE_URL, window.location.href).href,
      channels: audio.channels.map((c) => new Float32Array(c)),
      sampleRate: audio.sampleRate,
      mode,
    };
    w.postMessage(req, req.channels.map((c) => c.buffer));
  });
}
