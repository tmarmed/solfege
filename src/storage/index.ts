// Choix du stockage selon le mode : Google (Sheet + Drive) ou démo (navigateur).

import { APPLICATION } from '../application';
import { authFetch, ensureFreshToken } from '../auth';
import type { SongStorage } from '../types';
import { DemoStorage } from './demo';
import { withExamples } from './exemples';
import { GoogleStorage } from './google';
import { MemoryStorage } from './memoire';

export type ModeStockage = 'demo' | 'google';

export function createStorage(mode: ModeStockage): SongStorage {
  if (mode === 'demo') return APPLICATION.id === 'solfege' ? withExamples(demoAvecRepli()) : demoAvecRepli();
  const { prefixe, dossier, tableur } = APPLICATION;
  const google: SongStorage = new GoogleStorage({ fetch: authFetch, noms: { prefixe, dossier, tableur } });
  // Une analyse peut durer longtemps : on s'assure d'avoir au moins 45 minutes de session devant soi.
  google.prepare = () => ensureFreshToken(45);
  return google;
}

/** Mode démo : IndexedDB si le navigateur l'accepte, sinon la mémoire de la page. */
function demoAvecRepli(): SongStorage {
  let choisi: Promise<SongStorage> | null = null;
  const pick = () =>
    (choisi ??= (async () => {
      const idb = new DemoStorage(`${APPLICATION.prefixe}-demo`);
      try { await idb.listSongs(); return idb; } catch { return new MemoryStorage(); }
    })());
  return {
    listSongs: async () => (await pick()).listSongs(),
    createSong: async (...a) => (await pick()).createSong(...a),
    updateSong: async (...a) => (await pick()).updateSong(...a),
    addFile: async (...a) => (await pick()).addFile(...a),
    getFile: async (...a) => (await pick()).getFile(...a),
    deleteFiles: async (...a) => (await pick()).deleteFiles(...a),
    renameFiles: async (...a) => (await pick()).renameFiles(...a),
    renameSong: async (...a) => (await pick()).renameSong(...a),
    deleteSong: async (...a) => (await pick()).deleteSong(...a),
  };
}

export { DemoStorage, GoogleStorage };
