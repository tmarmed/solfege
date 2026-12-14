// Stockage du mode démo : tout reste dans le navigateur (IndexedDB), rien n'est envoyé.

import type { FileKind, NouveauFichier, Renommage, SongFile, SongRecord, SongStorage } from '../types';
import { appliquerRenommages } from '../versions';

/** Une base par application du socle (« solfege-demo », « balade-demo »). */
const BASE_PAR_DEFAUT = 'solfege-demo';
const CHANSONS = 'chansons';
const FICHIERS = 'fichiers';

function demande<T>(requete: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    requete.onsuccess = () => resolve(requete.result);
    requete.onerror = () => reject(requete.error ?? new Error('Erreur IndexedDB'));
  });
}

function fin(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('Erreur IndexedDB'));
    transaction.onabort = () => reject(transaction.error ?? new Error('Transaction IndexedDB annulée'));
  });
}

function nouvelId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export class DemoStorage implements SongStorage {
  private base: Promise<IDBDatabase> | null = null;

  private readonly nomBase: string;

  constructor(nomBase: string = BASE_PAR_DEFAUT) {
    this.nomBase = nomBase;
  }

  private ouvrir(): Promise<IDBDatabase> {
    if (!this.base) {
      this.base = new Promise<IDBDatabase>((resolve, reject) => {
        const ouverture = indexedDB.open(this.nomBase, 1);
        ouverture.onupgradeneeded = () => {
          const db = ouverture.result;
          if (!db.objectStoreNames.contains(CHANSONS)) db.createObjectStore(CHANSONS, { keyPath: 'id' });
          if (!db.objectStoreNames.contains(FICHIERS)) db.createObjectStore(FICHIERS);
        };
        ouverture.onsuccess = () => resolve(ouverture.result);
        ouverture.onerror = () => {
          this.base = null;
          reject(ouverture.error ?? new Error('Stockage du navigateur indisponible.'));
        };
      });
    }
    return this.base;
  }

  async listSongs(): Promise<SongRecord[]> {
    const db = await this.ouvrir();
    const chansons = await demande<SongRecord[]>(db.transaction(CHANSONS).objectStore(CHANSONS).getAll());
    return chansons.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  }

  async createSong(titre: string, audio: Blob, audioName: string, idImpose?: string, kind: FileKind = 'audio'): Promise<SongRecord> {
    const db = await this.ouvrir();
    const id = idImpose ?? nouvelId();
    const cle = `${id}/${audioName}`;
    const chanson: SongRecord = {
      id,
      titre,
      date: new Date().toISOString(),
      statut: 'en_attente',
      instruments: [],
      fichiers: [{ name: audioName, kind, fileId: cle }],
    };
    const tx = db.transaction([CHANSONS, FICHIERS], 'readwrite');
    tx.objectStore(FICHIERS).put(audio, cle);
    tx.objectStore(CHANSONS).put(chanson);
    await fin(tx);
    return chanson;
  }

  /** Lecture + modification + écriture dans une seule transaction (pas de course entre mises à jour). */
  private async modifier(id: string, changer: (chanson: SongRecord) => SongRecord, autre?: (tx: IDBTransaction) => void): Promise<SongRecord> {
    const db = await this.ouvrir();
    const tx = db.transaction([CHANSONS, FICHIERS], 'readwrite');
    const termine = fin(tx);
    const magasin = tx.objectStore(CHANSONS);
    let resultat: SongRecord | undefined;
    const lecture = magasin.get(id);
    lecture.onsuccess = () => {
      const actuelle = lecture.result as SongRecord | undefined;
      if (!actuelle) return;
      resultat = changer(actuelle);
      magasin.put(resultat);
      autre?.(tx);
    };
    await termine;
    if (!resultat) throw new Error('Chanson introuvable dans l’historique.');
    return resultat;
  }

  updateSong(id: string, patch: Partial<Omit<SongRecord, 'id'>>): Promise<SongRecord> {
    return this.modifier(id, (chanson) => ({ ...chanson, ...patch, id }));
  }

  async addFile(id: string, file: NouveauFichier): Promise<SongFile> {
    const cle = `${id}/${file.name}`;
    const fichier: SongFile = { name: file.name, kind: file.kind, fileId: cle };
    if (file.instrument) fichier.instrument = file.instrument;
    if (file.version && file.version !== 1) fichier.version = file.version;
    await this.modifier(
      id,
      (chanson) => ({
        ...chanson,
        // Même nom = nouvelle analyse : on remplace.
        fichiers: chanson.fichiers.some((f) => f.name === file.name)
          ? chanson.fichiers.map((f) => (f.name === file.name ? fichier : f))
          : [...chanson.fichiers, fichier],
      }),
      (tx) => tx.objectStore(FICHIERS).put(file.blob, cle),
    );
    return fichier;
  }

  async getFile(id: string, file: SongFile): Promise<Blob> {
    const db = await this.ouvrir();
    const cle = file.fileId ?? `${id}/${file.name}`;
    const blob = await demande<Blob | undefined>(db.transaction(FICHIERS).objectStore(FICHIERS).get(cle));
    if (!blob) throw new Error(`Fichier « ${file.name} » introuvable.`);
    return blob;
  }

  deleteFiles(id: string, fichiers: SongFile[]): Promise<SongRecord> {
    const noms = new Set(fichiers.map((f) => f.name));
    return this.modifier(
      id,
      (chanson) => ({ ...chanson, fichiers: chanson.fichiers.filter((f) => !noms.has(f.name)) }),
      (tx) => { for (const f of fichiers) tx.objectStore(FICHIERS).delete(`${id}/${f.name}`); },
    );
  }

  renameSong(id: string, titre: string): Promise<SongRecord> {
    return this.updateSong(id, { titre });
  }

  renameFiles(id: string, renommages: Renommage[]): Promise<SongRecord> {
    return this.modifier(
      id,
      (chanson) => ({ ...chanson, fichiers: appliquerRenommages(chanson.fichiers, renommages, (r) => `${id}/${r.name}`) }),
      (tx) => {
        const magasin = tx.objectStore(FICHIERS);
        for (const r of renommages) {
          if (r.fichier.name === r.name) continue;
          const lecture = magasin.get(`${id}/${r.fichier.name}`);
          lecture.onsuccess = () => {
            if (lecture.result === undefined) return;
            magasin.put(lecture.result, `${id}/${r.name}`);
            magasin.delete(`${id}/${r.fichier.name}`);
          };
        }
      },
    );
  }

  async deleteSong(id: string): Promise<void> {
    const db = await this.ouvrir();
    const tx = db.transaction([CHANSONS, FICHIERS], 'readwrite');
    tx.objectStore(CHANSONS).delete(id);
    // Toutes les clés de fichiers de la chanson commencent par « {id}/ ».
    tx.objectStore(FICHIERS).delete(IDBKeyRange.bound(`${id}/`, `${id}/￿`));
    await fin(tx);
  }
}
