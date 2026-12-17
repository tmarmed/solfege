// Suivi rangé par groupe, commun à toutes les applications (17 déc. 2026) : une carte par groupe (une
// matière dans « À l'école »…), avec ce qu'il contient par sorte (« 3 cours », « 2 séries d'exercices »)
// et une barre de ce qui est fini ; puis la page d'un groupe, avec un retour. Une application qui n'a
// qu'une sorte d'élément et pas de groupe n'en a pas besoin : son Suivi reste une simple liste.
// Les éléments d'un groupe s'affichent avec `CarteSuivi` (President.tsx), quelle que soit leur sorte.

import type { ReactNode } from 'react';
import { TitreSection } from './President';

export interface Groupe {
  cle: string;
  nom: string;
  couleur: string;
  /** « 📘 3 cours », « ✏️ 2 séries d'exercices »… */
  lignes: string[];
  /** Part finie, de 0 à 1. */
  part: number;
}

/** Les groupes, chacun sur une carte : toucher ouvre le groupe. */
export function ListeGroupes({ titre, groupes, onOuvrir, nomGroupe }: { titre: string; groupes: Groupe[]; onOuvrir: (cle: string) => void; nomGroupe: string }) {
  return (
    <>
      <TitreSection>{titre}</TitreSection>
      <div className="liste-suivi">
        {groupes.map((g) => (
          <button key={g.cle} type="button" className="carte-groupe" onClick={() => onOuvrir(g.cle)} aria-label={`${nomGroupe} ${g.nom} : ${g.lignes.join(', ')}, ${Math.round(g.part * 100)} % fini`}>
            <span className="carte-suivi-bande" style={{ background: g.couleur }} aria-hidden="true" />
            <span className="carte-groupe-corps">
              <span className="carte-groupe-nom">{g.nom}</span>
              <span className="carte-groupe-lignes">{g.lignes.map((l) => <span key={l}>{l}</span>)}</span>
              <span className="carte-groupe-barre" aria-hidden="true"><span style={{ width: `${Math.round(g.part * 100)}%`, background: g.couleur }} /></span>
            </span>
            <span className="carte-groupe-fleche" aria-hidden="true">›</span>
          </button>
        ))}
      </div>
    </>
  );
}

/** En-tête de la page d'un groupe : « ‹ » pour revenir à tous les groupes, puis le nom. */
export function EnteteGroupe({ nom, couleur, onRetour, libelleRetour, children }: { nom: string; couleur: string; onRetour: () => void; libelleRetour: string; children?: ReactNode }) {
  return (
    <div className="entete-groupe">
      <button type="button" className="entete-groupe-retour" aria-label={libelleRetour} onClick={onRetour}>‹</button>
      <span className="pastille-specialite" style={{ background: couleur }}>{nom}</span>
      {children}
    </div>
  );
}
