// Travaux lancés sur cet appareil et pas encore finis : si la page est rechargée, ils sont perdus,
// et l'Historique doit le dire (au lieu de rester sur « en cours »). Aussi : le texte d'erreur détaillé.

import { APPLICATION } from '../application';
import { appareil } from './journal';

const CLE = `${APPLICATION.prefixe}.en-cours`;

export function travauxEnCours(): string[] {
  try { return JSON.parse(localStorage.getItem(CLE) ?? '[]') as string[]; } catch { return []; }
}

export function noterTravail(id: string, actif: boolean): void {
  const ids = travauxEnCours().filter((x) => x !== id);
  if (actif) ids.push(id);
  try { localStorage.setItem(CLE, JSON.stringify(ids)); } catch { /* stockage indisponible */ }
}

/** Un élément « en cours » dont le travail ne tourne plus sur cet appareil (page rechargée) a été interrompu. */
export function interrompu(e: { id: string; statut: string }): boolean {
  return (e.statut === 'analyse' || e.statut === 'en_attente') && !travauxEnCours().includes(e.id);
}

/** Texte d'erreur détaillé et copiable : ce qui s'est passé, l'étape atteinte, l'appareil. */
export function texteErreurDetaille(e: unknown, etape = 'inconnue'): string {
  const a = appareil();
  const message = e instanceof Error ? e.message : String(e);
  const memoire = a.memoire ? `, ${a.memoire} Go de mémoire` : '';
  return `${message}\nÉtape : ${etape}\nAppareil : ${a.nom}${memoire}, ${a.coeurs ?? '?'} cœurs`;
}
