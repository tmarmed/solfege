// Exemples du mode démo : les morceaux (ou les photos) qui ont servi à tester l'application
// apparaissent dans l'historique, avec leurs fichiers (fichiers statiques du dossier des exemples de
// l'application : « exemples/ » pour Solfège, « exemples-balade/ » pour Balade).
// Partitions : le MusicXML et le MIDI sont dans « <exemple>.json », les PDF sont fabriqués à la
// demande. Tout autre fichier (audio, photo, lieu en 3D…) est un fichier du dossier.
// Dès qu'on modifie un exemple (nouvelle version, suppression d'une version…), il est d'abord copié
// dans le stockage du navigateur, sous le même identifiant : il devient un morceau comme les autres.

import { APPLICATION } from '../application';
import { base64VersOctets } from '../navigateur/audio';
import { fetchModel } from '../modeles';
import type { SongFile, SongRecord, SongStorage } from '../types';

const BASE = new URL(APPLICATION.exemples, new URL(import.meta.env.BASE_URL, window.location.href)).href;
const CLE_MASQUES = `${APPLICATION.prefixe}.exemples-masques`;

type Contenus = Record<string, { xml?: string; midi?: string }>;

function masques(): string[] {
  try { return JSON.parse(localStorage.getItem(CLE_MASQUES) ?? '[]') as string[]; } catch { return []; }
}

export function withExamples(inner: SongStorage): SongStorage {
  let index: Promise<SongRecord[]> | null = null;
  const contenus = new Map<string, Promise<Contenus>>();
  const caches = new Set<string>(masques());
  /** Exemples déjà copiés dans le stockage du navigateur. */
  const copies = new Set<string>();
  const copiesEnCours = new Map<string, Promise<void>>();
  const charger = () =>
    (index ??= fetch(BASE + 'index.json')
      .then((r) => (r.ok ? (r.json() as Promise<SongRecord[]>) : []))
      .catch(() => []));
  const estExemple = (id: string) => id.startsWith('exemple-') && !copies.has(id);

  async function fichierExemple(id: string, file: SongFile): Promise<Blob> {
    const [, kind, cle] = (file.fileId ?? '').split('|');
    const nom = id.slice('exemple-'.length);
    if (kind === 'audio' || kind === 'image' || kind === 'analyse') {
      const r = await fetch(BASE + cle);
      if (!r.ok) throw new Error(`Fichier de l’exemple introuvable : ${file.name}`);
      return r.blob();
    }
    if (kind === 'scene') {
      // Lieu en 3D : livré comme les modèles d'IA (en morceaux emballés sur le lien Claude).
      return new Blob([await fetchModel(BASE + cle, file.name, () => {})], { type: 'application/octet-stream' });
    }
    if (!contenus.has(nom)) contenus.set(nom, fetch(`${BASE}${nom}.json`).then((r) => r.json() as Promise<Contenus>));
    const c = (await contenus.get(nom)!)[cle];
    if (!c?.xml || !c.midi) throw new Error('Fichier de l’exemple introuvable.');
    if (kind === 'musicxml') return new Blob([c.xml], { type: 'application/vnd.recordare.musicxml+xml' });
    if (kind === 'midi') return new Blob([base64VersOctets(c.midi)], { type: 'audio/midi' });
    const { scoreToPdf } = await import('../navigateur/render');
    return scoreToPdf(c.xml);
  }

  /** Copie un exemple dans le stockage du navigateur avant de le modifier. */
  function copier(id: string): Promise<void> {
    if (!estExemple(id)) return Promise.resolve();
    let enCours = copiesEnCours.get(id);
    if (!enCours) {
      enCours = (async () => {
        const e = (await charger()).find((s) => s.id === id);
        if (!e) throw new Error('Exemple introuvable.');
        // Fichier d'origine : l'audio d'un morceau, ou la photo d'un lieu (le premier fichier).
        const origine = e.fichiers.find((f) => f.kind === 'audio') ?? e.fichiers[0];
        if (!origine) throw new Error('Fichier d’origine de l’exemple introuvable.');
        await inner.createSong(e.titre, await fichierExemple(id, origine), origine.name, id, origine.kind);
        for (const f of e.fichiers) {
          if (f === origine) continue;
          await inner.addFile(id, { name: f.name, kind: f.kind, instrument: f.instrument, blob: await fichierExemple(id, f) });
        }
        await inner.updateSong(id, {
          date: e.date, statut: e.statut, dureeSecondes: e.dureeSecondes, tempo: e.tempo, tonalite: e.tonalite, mesure: e.mesure, instruments: e.instruments,
        });
        copies.add(id);
      })().finally(() => copiesEnCours.delete(id));
      copiesEnCours.set(id, enCours);
    }
    return enCours;
  }

  return {
    async listSongs() {
      const [miens, exemples] = await Promise.all([inner.listSongs(), charger()]);
      for (const m of miens) if (m.id.startsWith('exemple-')) copies.add(m.id);
      return [...miens, ...exemples.filter((e) => !caches.has(e.id) && !copies.has(e.id))].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    },
    createSong: (...a) => inner.createSong(...a),
    async updateSong(id, patch) {
      await copier(id);
      return inner.updateSong(id, patch);
    },
    async addFile(id, file) {
      await copier(id);
      return inner.addFile(id, file);
    },
    async getFile(id: string, file: SongFile): Promise<Blob> {
      if (estExemple(id)) return fichierExemple(id, file);
      // Fiche lue avant la copie de l'exemple : on retrouve le fichier copié par son nom.
      return inner.getFile(id, file.fileId?.includes('|') ? { ...file, fileId: `${id}/${file.name}` } : file);
    },
    async deleteFiles(id, fichiers) {
      await copier(id);
      return inner.deleteFiles(id, fichiers);
    },
    async renameSong(id, titre) {
      await copier(id);
      return inner.renameSong(id, titre);
    },
    async renameFiles(id, renommages) {
      await copier(id);
      return inner.renameFiles(id, renommages);
    },
    async deleteSong(id) {
      // Un morceau à soi : supprimé pour de bon.
      if (!id.startsWith('exemple-')) return inner.deleteSong(id);
      // Un exemple : sa copie (s'il a été modifié) est supprimée, et l'exemple n'est plus proposé.
      if (copies.has(id)) await inner.deleteSong(id);
      copies.delete(id);
      caches.add(id);
      try { localStorage.setItem(CLE_MASQUES, JSON.stringify([...caches])); } catch { /* stockage indisponible */ }
    },
  };
}
