// Mixage : plusieurs voix, mises au même niveau (si demandé), calées au début (silence coupé), mélangées.

import { creerContexteAudio } from '../../socle/navigateur/audio';
import type { ExecutionService } from '../types';
import { duree, wav } from '../outils';

const FREQUENCE = 44100;

function niveau(son: AudioBuffer): number {
  let somme = 0, n = 0;
  for (let c = 0; c < son.numberOfChannels; c++) {
    const d = son.getChannelData(c);
    for (let i = 0; i < d.length; i += 4) { somme += d[i] * d[i]; n++; }
  }
  return Math.sqrt(somme / Math.max(1, n));
}

export const executer: ExecutionService = async ({ entrees, reglages, avancer }) => {
  const ctx = creerContexteAudio(FREQUENCE);
  const sons: AudioBuffer[] = [];
  try {
    for (let i = 0; i < entrees.length; i++) {
      avancer((i / entrees.length) * 0.6, `Lecture de la voix ${i + 1} sur ${entrees.length}`);
      try {
        sons.push(await ctx.decodeAudioData(await entrees[i].arrayBuffer()));
      } catch {
        throw new Error(`Le fichier « ${entrees[i].name} » n’est pas un son lisible.`);
      }
    }
  } finally {
    void ctx.close().catch(() => {});
  }
  // Début de chaque voix : après son silence (s'il faut le couper).
  const debuts = sons.map((s) => {
    if (reglages.debut !== 'couper') return 0;
    const d = s.getChannelData(0);
    for (let i = 0; i < d.length; i++) if (Math.abs(d[i]) > 0.02) return Math.max(0, i / s.sampleRate - 0.05);
    return 0;
  });
  const longueur = Math.max(...sons.map((s, i) => s.duration - debuts[i]));
  const rendu = new OfflineAudioContext(2, Math.max(1, Math.ceil(longueur * FREQUENCE)), FREQUENCE);
  sons.forEach((s, i) => {
    const source = rendu.createBufferSource();
    source.buffer = s;
    const gain = rendu.createGain();
    const n = niveau(s);
    gain.gain.value = (reglages.equilibrer === 'oui' && n > 0 ? 0.1 / n : 1) / Math.sqrt(sons.length);
    source.connect(gain).connect(rendu.destination);
    source.start(0, debuts[i]);
  });
  avancer(0.7, 'Mélange des voix');
  const mix = await rendu.startRendering();
  const canaux = [mix.getChannelData(0), mix.getChannelData(1)];
  let crete = 0;
  for (const c of canaux) for (let i = 0; i < c.length; i++) crete = Math.max(crete, Math.abs(c[i]));
  const k = crete > 0 ? 0.89 / crete : 1;
  for (const c of canaux) for (let i = 0; i < c.length; i++) c[i] *= k;
  avancer(0.95, 'Création du fichier audio');
  return {
    fichiers: [{ nom: 'mixage.wav', libelle: 'Mixage', blob: wav(canaux, FREQUENCE) }],
    infos: { Voix: String(sons.length), Durée: duree(mix.duration), Niveaux: reglages.equilibrer === 'oui' ? 'équilibrés' : 'd’origine' },
  };
};
