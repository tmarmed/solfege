// Fenêtre « Nom du morceau » : proposée dès qu'un enregistrement est arrêté ou qu'un fichier est choisi.
// Le nom devient celui de l'Historique et du dossier Google Drive.

import { useEffect, useRef, useState } from 'react';

interface Props {
  /** Nom proposé (« Enregistrement du … » ou nom du fichier). */
  propose: string;
  onValider: (nom: string) => void;
  /** « Garder ce nom » : on garde le nom proposé (ou le dernier nom choisi). */
  onGarder: () => void;
  /** Titre de la fenêtre (« Nom du morceau » par défaut ; « Nom du lieu » pour Balade). */
  titre?: string;
}

export function FenetreNom({ propose, onValider, onGarder, titre = 'Nom du morceau' }: Props) {
  const [valeur, setValeur] = useState(propose);
  const champ = useRef<HTMLInputElement>(null);
  const vide = valeur.trim() === '';

  useEffect(() => {
    // Nom déjà sélectionné : il suffit de taper par-dessus.
    champ.current?.focus();
    champ.current?.select();
  }, []);

  useEffect(() => {
    const touche = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onGarder(); } };
    window.addEventListener('keydown', touche, true);
    return () => window.removeEventListener('keydown', touche, true);
  }, [onGarder]);

  const valider = () => { if (!vide) onValider(valeur.trim()); };

  return (
    <div className="confirmation-fond">
      <form className="confirmation-boite" role="dialog" aria-modal="true" aria-label={titre} onSubmit={(e) => { e.preventDefault(); valider(); }}>
        <h2>{titre}</h2>
        <p>Ce nom s’affiche dans l’Historique. Vous pourrez le changer plus tard.</p>
        <input ref={champ} className="champ-nom" type="text" value={valeur} onChange={(e) => setValeur(e.target.value)} aria-label={titre} maxLength={120} />
        {vide && <p className="message message-info">Le nom ne peut pas être vide.</p>}
        <div className="confirmation-boutons confirmation-boutons-nom">
          <button type="button" className="bouton bouton-secondaire" onClick={onGarder}>Garder ce nom</button>
          <button type="submit" className="bouton" disabled={vide}>Valider</button>
        </div>
      </form>
    </div>
  );
}
