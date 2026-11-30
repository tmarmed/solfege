// Choix du stockage selon le mode : Google (Sheet + Drive) ou démo (navigateur).

import { authFetch } from '../auth';
import type { SongStorage } from '../types';
import { DemoStorage } from './demo';
import { GoogleStorage } from './google';

export type ModeStockage = 'demo' | 'google';

export function createStorage(mode: ModeStockage): SongStorage {
  return mode === 'demo' ? new DemoStorage() : new GoogleStorage({ fetch: authFetch });
}

export { DemoStorage, GoogleStorage };
