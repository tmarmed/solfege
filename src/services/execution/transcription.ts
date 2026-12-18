// Transcription : ce qui est dit est écrit (Whisper, sur l'appareil) : un texte suivi, et des sous-titres.

import { calculer } from '../calcul';
import type { Segment } from '../whisper';
import type { ExecutionService } from '../types';
import { decoderSon, duree } from '../outils';

const LANGUES: Record<string, string> = { fr: 'français', en: 'anglais', ar: 'arabe', es: 'espagnol', de: 'allemand', it: 'italien', pt: 'portugais', nl: 'néerlandais', tr: 'turc' };

function heure(s: number): string {
  const ms = Math.max(0, Math.round(s * 1000)), z = (n: number, l = 2) => String(n).padStart(l, '0');
  return `${z(Math.floor(ms / 3600000))}:${z(Math.floor(ms / 60000) % 60)}:${z(Math.floor(ms / 1000) % 60)},${z(ms % 1000, 3)}`;
}

/** Sous-titres au format SRT. */
export const sousTitres = (segments: Segment[]) => segments.map((s, i) => `${i + 1}\n${heure(s.debut)} --> ${heure(Math.max(s.fin, s.debut + 0.5))}\n${s.texte}\n`).join('\n');

/** Texte suivi : un paragraphe à chaque silence de plus d'une seconde et demie. */
export function texteSuivi(segments: Segment[]): string {
  let t = '';
  segments.forEach((s, i) => { if (i > 0) t += s.debut - segments[i - 1].fin > 1.5 ? '\n\n' : ' '; t += s.texte; });
  return t.trim();
}

/** Modèle livré avec ce site : « base », « tiny », ou « aucun » (lien Claude, trop petit pour le modèle). */
export const modeleLivre = () =>
  fetch(new URL('models/whisper/modele.json', new URL(import.meta.env.BASE_URL, window.location.href)))
    .then((r) => r.json() as Promise<{ nom: string }>)
    .then((m) => m.nom, () => 'base');

export const MESSAGE_SANS_MODELE = 'La transcription ne fonctionne pas dans ce lien Claude : son modèle d’intelligence artificielle (160 Mo) dépasse la place permise par Claude. Elle fonctionne sur le site de l’Atelier (solfeges.netlify.app).';

export async function indisponible(): Promise<string | null> {
  return (await modeleLivre()) === 'aucun' ? MESSAGE_SANS_MODELE : null;
}

export const executer: ExecutionService = async ({ entrees, reglages, titre, avancer }) => {
  if (await indisponible()) throw new Error(MESSAGE_SANS_MODELE);
  avancer(0, 'Lecture du son');
  const son = await decoderSon(entrees[0], 2, 16000);
  const mono = new Float32Array(son.canaux[0].length);
  for (const c of son.canaux) for (let i = 0; i < mono.length; i++) mono[i] += c[i] / son.canaux.length;
  const r = await calculer<{ langue: string; segments: Segment[]; modele: string }>({ type: 'transcription', son: mono, langue: reglages.langue || 'auto' }, [mono.buffer], (f, m) => avancer(0.02 + 0.97 * f, m));
  const texte = texteSuivi(r.segments);
  const mots = texte.split(/\s+/).filter(Boolean).length;
  return {
    fichiers: [
      { nom: 'transcription.txt', libelle: 'Texte', blob: new Blob([`${titre}\n\n${texte || '(rien de parlé n’a été reconnu)'}\n`], { type: 'text/plain;charset=utf-8' }) },
      { nom: 'sous-titres.srt', libelle: 'Sous-titres', blob: new Blob([sousTitres(r.segments)], { type: 'text/plain;charset=utf-8' }) },
    ],
    infos: {
      Durée: duree(son.duree),
      Langue: LANGUES[r.langue] ?? r.langue,
      Mots: new Intl.NumberFormat('fr-FR').format(mots),
      ...(r.modele === 'tiny' ? { Modèle: 'léger (moins précis)' } : {}),
    },
  };
};
