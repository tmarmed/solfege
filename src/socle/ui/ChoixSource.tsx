// Premier écran de l'onglet « Nouveau », commun à toutes les applications : une grande zone
// « Importer », « ou », puis un gros bouton rond (micro, appareil photo…) fourni par l'application.
// Aussi : la ligne « Nom : … [Renommer] » de l'écran « prêt ».

import { useState } from 'react';
import type { ReactNode } from 'react';
import { IconeCrayon, IconePhoto } from './Icones';

interface PropsChoix {
  titre: string;
  onVoirHistorique?: () => void;
  /** La zone « Importer » : types de fichiers acceptés, dessin, titre et ligne d'aide. */
  depot: { accept?: string; icone: ReactNode; titre: ReactNode; aide: string; plusieurs?: boolean };
  /** Fichiers choisis ou glissés dans la zone. */
  onFichiers?: (fichiers: File[]) => void;
  /** À la place des fichiers : la zone est un bouton (ex. « Importer une offre » ouvre le champ du lien). */
  onClic?: () => void;
  /** Zone « Importer » ouverte (bouton enfoncé). */
  ouvert?: boolean;
  /** Ce qui suit le « ou » : le gros bouton rond de l'application. */
  second: ReactNode;
  erreur?: string | null;
  /** Texte d'explication sous les deux sources. */
  children?: ReactNode;
}

export function ChoixSource({ titre, onVoirHistorique, depot, onFichiers, onClic, ouvert, second, erreur, children }: PropsChoix) {
  const [survol, setSurvol] = useState(false);
  const recevoir = (liste: FileList | null | undefined) => {
    const fichiers = Array.from(liste ?? []);
    if (fichiers.length) onFichiers?.(depot.plusieurs ? fichiers : fichiers.slice(0, 1));
  };
  return (
    <section className="carte nouveau">
      <div className="resultat-entete">
        <h2 className="titre-section">{titre}</h2>
        {onVoirHistorique && <button type="button" className="lien" onClick={onVoirHistorique}>Voir le suivi</button>}
      </div>
      <div className="sources">
        {onClic ? (
          <button type="button" className={ouvert ? 'depot depot-survol' : 'depot'} aria-expanded={ouvert} onClick={onClic}>
            <span className="depot-icone" aria-hidden="true">{depot.icone}</span>
            <strong>{depot.titre}</strong>
            <span className="discret petit">{depot.aide}</span>
          </button>
        ) : (
        <label
          className={survol ? 'depot depot-survol' : 'depot'}
          onDragOver={(e) => { e.preventDefault(); setSurvol(true); }}
          onDragLeave={() => setSurvol(false)}
          onDrop={(e) => { e.preventDefault(); setSurvol(false); recevoir(e.dataTransfer.files); }}
        >
          <input type="file" accept={depot.accept} multiple={depot.plusieurs} hidden onChange={(e) => { recevoir(e.target.files); e.target.value = ''; }} />
          <span className="depot-icone" aria-hidden="true">{depot.icone}</span>
          <strong>{depot.titre}</strong>
          <span className="discret petit">{depot.aide}</span>
        </label>
        )}
        <span className="sources-ou" aria-hidden="true">ou</span>
        <div className="source-micro">{second}</div>
      </div>
      {erreur && <p className="message message-erreur">{erreur}</p>}
      {children}
    </section>
  );
}

/** Gros bouton rond « Prendre une photo » : ouvre l'appareil photo du téléphone. */
export function PrisePhoto({ libelle, aide, onPhoto }: { libelle: string; aide?: string; onPhoto: (photo: File) => void }) {
  return (
    <>
      <label className="micro-rond" aria-label={libelle}>
        <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onPhoto(f); e.target.value = ''; }} />
        <IconePhoto taille={38} />
      </label>
      <strong>{libelle}</strong>
      {aide && <span className="discret petit">{aide}</span>}
    </>
  );
}

/** Ligne « Nom : … [Renommer] » de l'écran « prêt ». */
export function LigneNom({ nom, onRenommer }: { nom: string; onRenommer: () => void }) {
  return (
    <div className="nom-ligne">
      <span className="discret">Nom :</span>
      <strong>{nom}</strong>
      <button type="button" className="bouton bouton-secondaire" onClick={onRenommer}><IconeCrayon /> Renommer</button>
    </div>
  );
}
