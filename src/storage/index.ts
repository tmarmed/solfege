// Choix du stockage selon le mode : Google (Sheet + Drive) ou démo (navigateur).

import { authFetch, ensureFreshToken } from '../auth';
import type { SongStorage } from '../types';
import { DemoStorage } from './demo';
import { GoogleStorage } from './google';

export type ModeStockage = 'demo' | 'google';

export function createStorage(mode: ModeStockage): SongStorage {
  if (mode === 'demo') return new DemoStorage();
  const google: SongStorage = new GoogleStorage({ fetch: authFetch });
  // Une analyse peut durer longtemps : on s'assure d'avoir au moins 45 minutes de session devant soi.
  google.prepare = () => ensureFreshToken(45);
  return google;
}

export { DemoStorage, GoogleStorage };
