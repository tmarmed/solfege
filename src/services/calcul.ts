// Côté page : envoie un calcul au Web Worker des services et suit son avancement.

import type { DemandeCalcul, ReponseCalcul } from './travailleur';

let travailleur: Worker | null = null;
let occupe = false;

export function calculer<T>(demande: DemandeCalcul, transfert: Transferable[], avancer: (fraction: number, message: string) => void): Promise<T> {
  if (occupe) return Promise.reject(new Error('Un autre calcul est déjà en cours sur cet appareil : attendez qu’il se termine.'));
  occupe = true;
  travailleur ??= new Worker(new URL('./travailleur.ts', import.meta.url), { type: 'module' });
  const w = travailleur;
  return new Promise<T>((ok, non) => {
    w.onmessage = (ev: MessageEvent<ReponseCalcul>) => {
      const m = ev.data;
      if (m.type === 'avancement') avancer(m.fraction, m.message);
      else if (m.type === 'fini') ok(m.resultat as T);
      else non(new Error(m.message));
    };
    w.onerror = (e) => {
      travailleur = null;
      non(new Error(`Le module de calcul s’est arrêté : ${e.message || 'erreur inconnue'} (souvent : mémoire insuffisante sur cet appareil)`));
    };
    w.postMessage({ ...demande, base: new URL(import.meta.env.BASE_URL, window.location.href).href }, transfert);
  }).finally(() => { occupe = false; });
}
