// Version connectée à Google : à la première connexion, l'historique vide reçoit un exemple
// (le morceau de test qui a le plus d'instruments : Amazing Grace — voix, piano, basse, batterie).
// Son audio et ses partitions sont copiés dans le Drive, et une ligne est ajoutée au Sheet.

import type { FileKind, SongRecord, SongStorage } from '../types';

const EXEMPLE = '09_groupe_complet';
const BASE = new URL('exemples/', new URL(import.meta.env.BASE_URL, window.location.href)).href;
const cle = (email: string) => `solfege.exemple-ajoute.${email}`;

/** Ajoute l'exemple si l'historique est vide et qu'il n'a jamais été ajouté pour ce compte sur cet appareil. */
export async function ajouterExempleParDefaut(storage: SongStorage, email: string, onChange: () => void): Promise<void> {
  try { if (localStorage.getItem(cle(email))) return; } catch { /* stockage indisponible : on vérifie l'historique */ }
  if ((await storage.listSongs()).length) {
    try { localStorage.setItem(cle(email), '1'); } catch { /* ignoré */ }
    return;
  }
  const index = (await (await fetch(BASE + 'index.json')).json()) as SongRecord[];
  const modele = index.find((s) => s.id === `exemple-${EXEMPLE}`);
  if (!modele) return;
  const [contenus, audio] = await Promise.all([
    fetch(`${BASE}${EXEMPLE}.json`).then((r) => r.json() as Promise<Record<string, { xml?: string; midi?: string }>>),
    fetch(`${BASE}${EXEMPLE}.ogg`).then((r) => { if (!r.ok) throw new Error('audio de l’exemple introuvable'); return r.blob(); }),
  ]);
  try { localStorage.setItem(cle(email), '1'); } catch { /* ignoré */ }
  const titre = modele.titre.replace(/^Exemple \d+ — /, 'Exemple — ');
  const chanson = await storage.createSong(titre, audio, `${EXEMPLE}.ogg`);
  await storage.updateSong(chanson.id, { statut: 'analyse', etape: 'Préparation de l’exemple', dureeSecondes: modele.dureeSecondes });
  onChange();
  try {
    const { scoreToPdf } = await import('../browser/render');
    for (const f of modele.fichiers) {
      if (f.kind === 'audio') continue;
      const nom = (f.fileId ?? '').split('|')[2];
      const c = contenus[nom];
      if (!c?.xml || !c.midi) continue;
      let blob: Blob;
      if (f.kind === 'pdf') blob = await scoreToPdf(c.xml);
      else if (f.kind === 'musicxml') blob = new Blob([c.xml], { type: 'application/vnd.recordare.musicxml+xml' });
      else {
        const bin = atob(c.midi);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        blob = new Blob([bytes], { type: 'audio/midi' });
      }
      await storage.addFile(chanson.id, { name: f.name, kind: f.kind as FileKind, instrument: f.instrument, blob });
    }
    await storage.updateSong(chanson.id, {
      statut: 'termine', etape: undefined, tempo: modele.tempo, tonalite: modele.tonalite, mesure: modele.mesure, instruments: modele.instruments,
    });
  } catch (e) {
    await storage.updateSong(chanson.id, { statut: 'erreur', etape: undefined, erreur: `Exemple incomplet : ${e instanceof Error ? e.message : e}` }).catch(() => {});
  }
  onChange();
}
