// Balade : morceaux d'écran communs à la fiche (onglet « Nouveau ») et à l'Historique.
// Aperçu cliquable, fichiers (lieu en 3D, photo), erreur détaillée, et actions
// Renommer · Refaire · Supprimer. Une seule définition, utilisée aux deux endroits.

import { useCallback, useEffect, useState } from 'react';
import { saveFile } from '../socle/navigateur/save';
import type { SongRecord, SongStorage } from '../socle/types';
import { BoutonDouble } from '../socle/ui/BoutonDouble';
import { useRenommerSupprimer } from '../socle/ui/Actions';
import { Libelle } from '../socle/ui/Fichiers';
import { IconeCorbeille, IconeCrayon, IconeCube, IconeRelancer } from '../socle/ui/Icones';
import { Avancement, ErreurCopiable as ErreurLieu } from '../socle/ui/Travail';
import { Visionneuse } from '../socle/ui/Visionneuse';
import type { OuvertureVisionneuse } from '../socle/ui/Visionneuse';
import { apercuDe, chargerLieu, nomScene, photoDe, sceneDe } from './lieux';
import { Visite } from './Visite';
import type { ContenuVisite, OuvertureVisite } from './Visite';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Visite en plein écran d'un lieu : depuis ses fichiers enregistrés, ou depuis les taches juste
 * calculées (`direct`, juste après la fabrication : pas besoin de relire le fichier).
 */
export function useVisite(storage: SongStorage) {
  const [ouverture, setOuverture] = useState<OuvertureVisite | null>(null);
  const fermer = useCallback(() => setOuverture(null), []);
  const ouvrir = (lieu: SongRecord, direct?: ContenuVisite) => {
    const scene = sceneDe(lieu);
    setOuverture({
      titre: lieu.titre,
      charger: async () => direct ?? chargerLieu(storage, lieu),
      telecharger: async () => {
        if (!scene) return;
        const m = await saveFile(await storage.getFile(lieu.id, scene), nomScene(lieu.titre));
        if (m) throw new Error(m);
      },
    });
  };
  const fenetre = ouverture ? <Visite ouverture={ouverture} onFermer={fermer} /> : null;
  return { ouvrir, fenetre };
}

/** Aperçu de la photo ; le toucher ouvre la visite en 3D. */
export function ApercuLieu({ storage, lieu, onExplorer }: { storage: SongStorage; lieu: SongRecord; onExplorer?: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const fichier = apercuDe(lieu) ?? photoDe(lieu);
  const id = fichier?.fileId ?? fichier?.name;
  useEffect(() => {
    if (!fichier) return;
    let annule = false;
    let u: string | null = null;
    storage.getFile(lieu.id, fichier).then((b) => { if (!annule) { u = URL.createObjectURL(b); setUrl(u); } }, () => {});
    return () => { annule = true; if (u) URL.revokeObjectURL(u); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storage, lieu.id, id]);
  if (!url) return <div className="lieu-apercu" style={{ height: 180 }} aria-hidden="true" />;
  const image = <img className="lieu-apercu" src={url} alt={`Photo de « ${lieu.titre} »`} />;
  if (!onExplorer) return image;
  return (
    <button type="button" className="lieu-apercu-bouton" onClick={onExplorer} aria-label={`Explorer « ${lieu.titre} » en 3D`}>
      {image}
      <span className="lieu-apercu-badge"><IconeCube /> Explorer en 3D</span>
    </button>
  );
}

/** Fichiers du lieu : « Lieu en 3D » (explorer · télécharger .spz) et « Photo » (voir · télécharger). */
export function FichiersLieu({ storage, lieu, onExplorer, onErreur }: { storage: SongStorage; lieu: SongRecord; onExplorer: () => void; onErreur: (m: string | null) => void }) {
  const [visio, setVisio] = useState<OuvertureVisionneuse | null>(null);
  const [occupe, setOccupe] = useState<string | null>(null);
  const fermer = useCallback(() => setVisio(null), []);
  const scene = sceneDe(lieu), photo = photoDe(lieu);
  const telecharger = async (f: typeof scene, nom: string) => {
    if (!f) return;
    onErreur(null);
    setOccupe(f.name);
    try {
      const m = await saveFile(await storage.getFile(lieu.id, f), nom);
      if (m) onErreur(m);
    } catch (e) {
      onErreur(message(e));
    } finally {
      setOccupe(null);
    }
  };
  return (
    <div className="fichiers-boutons">
      {scene && (
        <BoutonDouble libelle="Lieu en 3D" action="voir" pour={lieu.titre} onOuvrir={onExplorer} onTelecharger={() => void telecharger(scene, nomScene(lieu.titre))} occupe={occupe === scene.name} />
      )}
      {photo && (
        <BoutonDouble
          libelle="Photo"
          action="voir"
          pour={lieu.titre}
          onOuvrir={() => setVisio({
            titre: lieu.titre,
            sousTitre: 'Photo d’origine',
            mode: 'image',
            charger: async () => ({ image: await storage.getFile(lieu.id, photo) }),
            telecharger: () => telecharger(photo, photo.name),
          })}
          onTelecharger={() => void telecharger(photo, photo.name)}
          occupe={occupe === photo.name}
        />
      )}
      {visio && <Visionneuse ouverture={visio} onFermer={fermer} />}
    </div>
  );
}

/** Renommer · Refaire · Supprimer (avec la fenêtre du nom et la confirmation de suppression). */
export function ActionsLieu({ storage, lieu, occupe, onRefaire, onChange, onSupprime }: {
  storage: SongStorage;
  lieu: SongRecord;
  occupe?: boolean;
  onRefaire: () => void;
  onChange: (lieu: SongRecord) => void;
  onSupprime: () => void;
}) {
  const actions = useRenommerSupprimer({
    storage,
    element: lieu,
    mots: { nom: 'lieu', le: 'le lieu', ce: 'ce lieu' },
    apresRenommage: async (l, titre) => {
      const scene = sceneDe(l);
      return scene && scene.name !== nomScene(titre) ? storage.renameFiles(l.id, [{ fichier: scene, name: nomScene(titre), version: scene.version ?? 1 }]) : l;
    },
    onChange,
    onSupprime,
  });
  const { erreur } = actions;
  const bloque = occupe || actions.occupe;
  return (
    <>
      {erreur && <p className="message message-erreur" role="alert">{erreur}</p>}
      <footer className="chanson-actions">
        <button type="button" className="bouton bouton-secondaire" onClick={actions.renommer} disabled={bloque}>
          <IconeCrayon /><Libelle long="Renommer" court="Renommer" />
        </button>
        <button type="button" className="bouton bouton-secondaire" onClick={onRefaire} disabled={bloque || !photoDe(lieu)}>
          <IconeRelancer /><Libelle long="Refaire en 3D" court="Refaire" />
        </button>
        <button type="button" className="bouton bouton-secondaire bouton-danger-texte" onClick={actions.supprimer} disabled={bloque} aria-label="Supprimer le lieu">
          <IconeCorbeille /><Libelle long="Supprimer le lieu" court="Supprimer" />
        </button>
      </footer>
      {actions.fenetres}
    </>
  );
}

export { Avancement, ErreurLieu };
