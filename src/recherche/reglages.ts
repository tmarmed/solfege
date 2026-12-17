// Recherche de travail — réglages gardés sur l'appareil : le lien du tableau de suivi et les critères.
// L'IA et sa clé se règlent dans « Mon compte » (socle, src/socle/ia).

const CLE_TABLEUR = 'recherche.tableur';
const CLE_CRITERES = 'recherche.criteres';

const lire = (cle: string) => { try { return localStorage.getItem(cle) ?? ''; } catch { return ''; } };
const ecrire = (cle: string, v: string) => { try { if (v) localStorage.setItem(cle, v); else localStorage.removeItem(cle); } catch { /* stockage indisponible */ } };

/** Identifiant du tableau tiré d'un lien (…/spreadsheets/d/<id>/edit) ou donné tel quel. */
export function idTableur(lienOuId: string): string {
  const t = lienOuId.trim();
  const m = t.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{20,}$/.test(t) ? t : '';
}

export const tableur = () => lire(CLE_TABLEUR);
export const changerTableur = (lien: string) => ecrire(CLE_TABLEUR, idTableur(lien));
/** Critères de « Chercher maintenant » (postes, lieux, télétravail, ce qu'il faut éviter…), écrits par l'utilisateur. */
export const criteres = () => lire(CLE_CRITERES);
export const changerCriteres = (t: string) => ecrire(CLE_CRITERES, t.trim());
