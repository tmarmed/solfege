// Exemples du mode démo : les morceaux qui ont servi à tester l'application apparaissent dans
// l'historique, avec leur audio et leurs partitions (fichiers statiques du dossier « exemples/ »).
// Les PDF sont fabriqués à la demande à partir du MusicXML.

import type { SongFile, SongRecord, SongStorage } from '../types';

const BASE = new URL('exemples/', new URL(import.meta.env.BASE_URL, window.location.href)).href;
const CLE_MASQUES = 'solfege.exemples-masques';

type Contenus = Record<string, { xml?: string; midi?: string }>;

function masques(): string[] {
  try { return JSON.parse(localStorage.getItem(CLE_MASQUES) ?? '[]') as string[]; } catch { return []; }
}

export function withExamples(inner: SongStorage): SongStorage {
  let index: Promise<SongRecord[]> | null = null;
  const contenus = new Map<string, Promise<Contenus>>();
  const caches = new Set<string>(masques());
  const charger = () =>
    (index ??= fetch(BASE + 'index.json')
      .then((r) => (r.ok ? (r.json() as Promise<SongRecord[]>) : []))
      .catch(() => []));
  const estExemple = (id: string) => id.startsWith('exemple-');

  return {
    async listSongs() {
      const [miens, exemples] = await Promise.all([inner.listSongs(), charger()]);
      return [...miens, ...exemples.filter((e) => !caches.has(e.id))];
    },
    createSong: (...a) => inner.createSong(...a),
    async updateSong(id, patch) {
      if (!estExemple(id)) return inner.updateSong(id, patch);
      const e = (await charger()).find((s) => s.id === id);
      if (!e) throw new Error('Exemple introuvable.');
      return e;
    },
    addFile: (...a) => inner.addFile(...a),
    async getFile(id: string, file: SongFile): Promise<Blob> {
      if (!estExemple(id)) return inner.getFile(id, file);
      const [, kind, cle] = (file.fileId ?? '').split('|');
      const nom = id.slice('exemple-'.length);
      if (kind === 'audio') {
        const r = await fetch(BASE + cle);
        if (!r.ok) throw new Error('Audio de l’exemple introuvable.');
        return r.blob();
      }
      if (!contenus.has(nom)) contenus.set(nom, fetch(`${BASE}${nom}.json`).then((r) => r.json() as Promise<Contenus>));
      const c = (await contenus.get(nom)!)[cle];
      if (!c?.xml || !c.midi) throw new Error('Fichier de l’exemple introuvable.');
      if (kind === 'musicxml') return new Blob([c.xml], { type: 'application/vnd.recordare.musicxml+xml' });
      if (kind === 'midi') {
        const bin = atob(c.midi);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return new Blob([bytes], { type: 'audio/midi' });
      }
      const { scoreToPdf } = await import('../browser/render');
      return scoreToPdf(c.xml);
    },
    async deleteSong(id) {
      if (!estExemple(id)) return inner.deleteSong(id);
      caches.add(id);
      try { localStorage.setItem(CLE_MASQUES, JSON.stringify([...caches])); } catch { /* stockage indisponible */ }
    },
  };
}
