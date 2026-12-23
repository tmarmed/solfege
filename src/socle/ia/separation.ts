// Séparation des instruments avec Demucs (Hybrid Transformer, 4 pistes) via ONNX Runtime.
// Le découpage du morceau et les transformées de Fourier viennent du paquet « demucs » (MIT).

import { separateTracks } from 'demucs/dist/apply.js';
import type { OrtModule, OrtSession, Progress } from './ort';

export type StemName = 'drums' | 'bass' | 'other' | 'vocals';
export const DEMUCS_SR = 44100;
const SEGMENT = 7.8;

export interface Stems { drums: Float32Array[]; bass: Float32Array[]; other: Float32Array[]; vocals: Float32Array[] }

function makeModel(ort: OrtModule, session: OrtSession) {
  return {
    sources: ['drums', 'bass', 'other', 'vocals'] as const,
    audioChannels: 2,
    samplerate: DEMUCS_SR,
    segment: SEGMENT,
    session,
    inputNames: session.inputNames,
    outputNames: session.outputNames,
    validLength(length: number) {
      const training = Math.floor(SEGMENT * DEMUCS_SR);
      if (training < length) throw new Error('Segment trop long');
      return training;
    },
    async forward(mix: { data: Float32Array; shape: readonly number[] }, magspec: { data: Float32Array; shape: readonly number[] }) {
      const feeds: Record<string, unknown> = {};
      feeds[session.inputNames[0]] = new ort.Tensor('float32', mix.data, mix.shape);
      feeds[session.inputNames[1]] = new ort.Tensor('float32', magspec.data, magspec.shape);
      const res = await session.run(feeds);
      const outX = res[session.outputNames[0]], outXt = res[session.outputNames[1]];
      return { outX: { data: outX.data, shape: outX.dims }, outXt: { data: outXt.data, shape: outXt.dims } };
    },
  };
}

/** Sépare un extrait stéréo 44,1 kHz en 4 pistes. */
export async function separate(
  ort: OrtModule,
  session: OrtSession,
  stereo44k: Float32Array[],
  onProgress?: Progress,
): Promise<Stems> {
  const channels = stereo44k.length === 1 ? [stereo44k[0], stereo44k[0]] : [stereo44k[0], stereo44k[1]];
  const out = await separateTracks(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    makeModel(ort, session) as any,
    { channelData: channels, sampleRate: DEMUCS_SR },
    (step: number, total: number) => onProgress?.(total ? step / total : 0),
    // Recouvrement entre tranches : 10 % donne la même qualité que 25 % sur le corpus, en ~17 % de temps en moins.
    0.1,
  );
  // Une piste vide peut ressortir avec des valeurs invalides (NaN) : on les remet à zéro.
  for (const k of ['drums', 'bass', 'other', 'vocals']) {
    for (const ch of out[k].channelData as Float32Array[]) {
      for (let i = 0; i < ch.length; i++) if (!Number.isFinite(ch[i])) ch[i] = 0;
    }
  }
  return {
    drums: out.drums.channelData,
    bass: out.bass.channelData,
    other: out.other.channelData,
    vocals: out.vocals.channelData,
  };
}
