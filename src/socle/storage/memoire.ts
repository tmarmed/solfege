// Stockage en mémoire : repli du mode démo quand le navigateur refuse IndexedDB
// (navigation privée, page intégrée…). Tout disparaît à la fermeture de la page.

import type { FileKind, NouveauFichier, Renommage, SongFile, SongRecord, SongStorage } from '../types';
import { appliquerRenommages } from '../versions';

export class MemoryStorage implements SongStorage {
  private songs = new Map<string, SongRecord>();
  private blobs = new Map<string, Blob>();

  async listSongs(): Promise<SongRecord[]> {
    return [...this.songs.values()].sort((a, b) => b.date.localeCompare(a.date)).map((s) => ({ ...s, fichiers: [...s.fichiers] }));
  }
  async createSong(titre: string, audio: Blob, audioName: string, idImpose?: string, kind: FileKind = 'audio'): Promise<SongRecord> {
    const id = idImpose ?? `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    const fileId = `${id}/${audioName}`;
    this.blobs.set(fileId, audio);
    const song: SongRecord = { id, titre, date: new Date().toISOString(), statut: 'en_attente', instruments: [], fichiers: [{ name: audioName, kind, fileId }] };
    this.songs.set(id, song);
    return { ...song };
  }
  async updateSong(id: string, patch: Partial<Omit<SongRecord, 'id'>>): Promise<SongRecord> {
    const song = this.songs.get(id);
    if (!song) throw new Error('Morceau introuvable.');
    const next = { ...song, ...patch };
    this.songs.set(id, next);
    return { ...next };
  }
  async addFile(id: string, file: NouveauFichier): Promise<SongFile> {
    const song = this.songs.get(id);
    if (!song) throw new Error('Morceau introuvable.');
    const fileId = `${id}/${file.name}`;
    this.blobs.set(fileId, file.blob);
    const entry: SongFile = { name: file.name, kind: file.kind, instrument: file.instrument, fileId };
    if (file.version && file.version !== 1) entry.version = file.version;
    this.songs.set(id, { ...song, fichiers: [...song.fichiers.filter((f) => f.name !== file.name), entry] });
    return entry;
  }
  async getFile(_id: string, file: SongFile): Promise<Blob> {
    const blob = file.fileId ? this.blobs.get(file.fileId) : undefined;
    if (!blob) throw new Error('Fichier introuvable.');
    return blob;
  }
  async deleteFiles(id: string, fichiers: SongFile[]): Promise<SongRecord> {
    const song = this.songs.get(id);
    if (!song) throw new Error('Morceau introuvable.');
    const noms = new Set(fichiers.map((f) => f.name));
    for (const f of fichiers) this.blobs.delete(`${id}/${f.name}`);
    const next = { ...song, fichiers: song.fichiers.filter((f) => !noms.has(f.name)) };
    this.songs.set(id, next);
    return { ...next };
  }
  renameSong(id: string, titre: string): Promise<SongRecord> {
    return this.updateSong(id, { titre });
  }
  async renameFiles(id: string, renommages: Renommage[]): Promise<SongRecord> {
    const song = this.songs.get(id);
    if (!song) throw new Error('Morceau introuvable.');
    for (const r of renommages) {
      const blob = this.blobs.get(`${id}/${r.fichier.name}`);
      if (!blob || r.fichier.name === r.name) continue;
      this.blobs.set(`${id}/${r.name}`, blob);
      this.blobs.delete(`${id}/${r.fichier.name}`);
    }
    const next = { ...song, fichiers: appliquerRenommages(song.fichiers, renommages, (r) => `${id}/${r.name}`) };
    this.songs.set(id, next);
    return { ...next };
  }
  async deleteSong(id: string): Promise<void> {
    for (const k of [...this.blobs.keys()]) if (k.startsWith(`${id}/`)) this.blobs.delete(k);
    this.songs.delete(id);
  }
}
