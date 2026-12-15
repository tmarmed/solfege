// Recherche de travail — petits morceaux d'écran communs à l'onglet Nouveau, au Suivi et à la fiche.

import type { ReactNode } from 'react';
import type { Offre } from './offres';

/** Pastille « IA » : ce bouton ou ce texte vient de Claude. */
export const PastilleIA = () => <span className="ia" title="Fait par l’IA (Claude)">IA</span>;

/** Travail en cours (appel à l'IA, écriture dans le tableau). */
export function Attente({ texte }: { texte: string }) {
  return <p className="etape" role="status"><span className="roue" aria-hidden="true" /> {texte}</p>;
}

/** Ligne « Note 16/20 · CV TECH-LEAD · Télétravail… » d'une offre. */
export function InfosOffre({ offre, avec }: { offre: Offre; avec?: ReactNode }) {
  const elements = [
    offre.note && `Note ${offre.note}/20`,
    offre.cvRecommande && `CV ${offre.cvRecommande}`,
    offre.teletravail && `Télétravail : ${offre.teletravail}`,
    offre.onglet !== 'Client direct' && offre.onglet,
  ].filter(Boolean) as string[];
  return (
    <p className="infos">
      {elements.map((e) => <span key={e}>{e}</span>)}
      {avec}
    </p>
  );
}

/** Sous-titre d'une carte : « Entreprise · Lieu · repérée le … ». */
export const sousTitreOffre = (o: Offre) => [o.entreprise + (o.clientFinal ? ` (pour ${o.clientFinal})` : ''), o.lieu, o.date && `repérée le ${o.date}`].filter(Boolean).join(' · ');

/** Lien « Voir l'offre » (nouvel onglet) ; rien si l'offre n'a pas de lien. */
export function LienOffre({ offre, classe = 'bouton bouton-secondaire', texte = 'Voir l’offre' }: { offre: Offre; classe?: string; texte?: string }) {
  if (!offre.lien) return null;
  return <a className={classe} href={offre.lien} target="_blank" rel="noreferrer noopener">{texte}</a>;
}

export const messageDe = (e: unknown) => (e instanceof Error ? e.message : String(e));
