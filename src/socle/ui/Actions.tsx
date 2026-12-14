// Renommer et supprimer un élément de l'historique, communs à toutes les applications : la fenêtre du
// nom, la confirmation de suppression (définitive), l'état « occupé » et le message d'erreur.

import { useCallback, useState } from 'react';
import type { ReactNode } from 'react';
import type { SongRecord, SongStorage } from '../types';
import { texteSuppressionPiece } from '../versions';
import { Confirmation } from './Confirmation';
import { FenetreNom } from './FenetreNom';
import { Libelle } from './Fichiers';
import { IconeRelancer } from './Icones';

interface Options {
  storage: SongStorage;
  element: SongRecord;
  /** Comment l'application appelle l'élément : « le lieu », « le cours »… */
  mots: { nom: string; le: string; ce: string };
  /** Après le changement de titre (renommer aussi un fichier, par exemple). */
  apresRenommage?: (e: SongRecord, titre: string) => Promise<SongRecord>;
  onChange: (e: SongRecord) => void;
  onSupprime: () => void;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const majuscule = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function useRenommerSupprimer({ storage, element, mots, apresRenommage, onChange, onSupprime }: Options): {
  renommer: () => void;
  supprimer: () => void;
  occupe: boolean;
  erreur: string | null;
  /** À placer dans l'écran : les fenêtres (nom, confirmation). */
  fenetres: ReactNode;
} {
  const [nom, setNom] = useState(false);
  const [confirmation, setConfirmation] = useState(false);
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const fermerConfirmation = useCallback(() => setConfirmation(false), []);

  const validerNom = async (titre: string) => {
    setNom(false);
    setErreur(null);
    setOccupe(true);
    try {
      let e = await storage.renameSong(element.id, titre);
      if (apresRenommage) e = await apresRenommage(e, titre);
      onChange(e);
    } catch (e) {
      setErreur(`${majuscule(mots.le)} n’a pas pu être renommé : ${message(e)}`);
    } finally {
      setOccupe(false);
    }
  };

  const confirmer = async () => {
    setOccupe(true);
    setErreur(null);
    try {
      await storage.deleteSong(element.id);
      setConfirmation(false);
      onSupprime();
    } catch (e) {
      setErreur(`${majuscule(mots.le)} n’a pas pu être supprimé : ${message(e)}`);
      setConfirmation(false);
    } finally {
      setOccupe(false);
    }
  };

  const fenetres = (
    <>
      {nom && <FenetreNom titre={`Nom du ${mots.nom}`} propose={element.titre} onValider={(t) => void validerNom(t)} onGarder={() => setNom(false)} />}
      {confirmation && (
        <Confirmation
          titre={`Supprimer ${mots.ce} ?`}
          texte={texteSuppressionPiece(element.titre, 1)}
          bouton={`Supprimer ${mots.le}`}
          genre="danger"
          occupe={occupe}
          onConfirmer={() => void confirmer()}
          onAnnuler={fermerConfirmation}
        />
      )}
    </>
  );
  return { renommer: () => setNom(true), supprimer: () => setConfirmation(true), occupe, erreur, fenetres };
}

/**
 * « Refaire », sur chaque carte de l'historique, dans toutes les applications : le travail est refait à partir
 * de ce qui est déjà enregistré (photos, morceau…), sans rien renvoyer. Avec `avertissement`, une confirmation
 * dit d'abord ce qui sera remplacé.
 */
export function BoutonRefaire({ libelle = 'Refaire', onRefaire, disabled, avertissement }: {
  libelle?: string;
  onRefaire: () => void;
  disabled?: boolean;
  avertissement?: { titre: string; texte: string };
}) {
  const [confirmer, setConfirmer] = useState(false);
  const fermer = useCallback(() => setConfirmer(false), []);
  return (
    <>
      <button type="button" className="bouton bouton-secondaire" onClick={() => (avertissement ? setConfirmer(true) : onRefaire())} disabled={disabled}>
        <IconeRelancer /><Libelle long={libelle} court="Refaire" />
      </button>
      {confirmer && avertissement && (
        <Confirmation titre={avertissement.titre} texte={avertissement.texte} bouton="Refaire" genre="principal" onConfirmer={() => { setConfirmer(false); onRefaire(); }} onAnnuler={fermer} />
      )}
    </>
  );
}
