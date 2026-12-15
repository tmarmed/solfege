// Recherche de travail — d'où viennent les offres : le tableau de suivi Google, ou la démo.

import { isDemoMode } from '../socle/auth';
import { OffresDemo } from './demo';
import type { SourceOffres } from './offres';
import { tableur } from './reglages';
import { TableurOffres } from './tableur';

let memo: { id: string; source: SourceOffres } | null = null;

/** La source d'offres, ou null tant que le lien du tableau n'a pas été donné (Réglages). */
export function sourceOffres(): SourceOffres | null {
  const id = isDemoMode() ? 'demo' : tableur();
  if (!id) return null;
  if (memo?.id !== id) memo = { id, source: id === 'demo' ? new OffresDemo() : new TableurOffres(id) };
  return memo.source;
}
