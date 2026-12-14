// Balade : morceaux d'écran communs à la fiche (onglet « Nouveau ») et à l'Historique.
// Aperçu cliquable, fichiers (lieu en 3D, photo), erreur détaillée, et actions
// Renommer · Refaire · Supprimer. Une seule définition, utilisée aux deux endroits.

import { useCallback, useEffect, useState } from 'react';
import { saveFile } from '../socle/navigateur/save';
import type { SongRecord, SongStorage } from '../socle/types';
import { texteSuppressionPiece } from '../socle/versions';
import { BoutonDouble } from '../socle/ui/BoutonDouble';
import { Confirmation } from '../socle/ui/Confirmation';
import { Libelle } from '../socle/ui/Fichiers';
import { FenetreNom } from '../socle/ui/FenetreNom';
import { IconeCorbeille, IconeCrayon, IconeCube, IconeRelancer } from '../socle/ui/Icones';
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

/** Barre d'avancement de la création d'un lieu (onglet Nouveau et Historique). */
export function Avancement({ fraction, message: texte }: { fraction: number; message: string }) {
  return (
    <>
      <div className="barre" role="progressbar" aria-valuenow={Math.round(fraction * 100)} aria-valuemin={0} aria-valuemax={100}>
        <div className="barre-plein" style={{ width: `${Math.max(2, fraction * 100)}%` }} />
      </div>
      <p className="etape"><span className="roue" aria-hidden="true" /> {texte || 'Création en cours'} — {Math.round(fraction * 100)} %</p>
    </>
  );
}

/** Erreur détaillée (étape, appareil), copiable, avec « Relancer » (sans renvoyer la photo). */
export function ErreurLieu({ texte, onRelancer, occupe }: { texte: string; onRelancer?: () => void; occupe?: boolean }) {
  const [copie, setCopie] = useState<'non' | 'ok' | 'manuel'>('non');
  const rapport = `Erreur Balade : ${texte}\nNavigateur : ${navigator.userAgent}\nAdresse : ${window.location.origin}`;
  return (
    <div className="erreur-bloc">
      <p className="message message-erreur">{texte}</p>
      <div className="erreur-actions">
        <button
          type="button"
          className="bouton bouton-secondaire"
          onClick={() => {
            const repli = () => setCopie('manuel');
            if (navigator.clipboard?.writeText) navigator.clipboard.writeText(rapport).then(() => setCopie('ok'), repli);
            else repli();
          }}
        >
          {copie === 'ok' ? '✓ Erreur copiée' : 'Copier l’erreur'}
        </button>
        {onRelancer && <button type="button" className="bouton" onClick={onRelancer} disabled={occupe}><IconeRelancer /> Relancer</button>}
      </div>
      {copie === 'manuel' && (
        <>
          <p className="discret petit">La copie automatique n’est pas permise ici : sélectionnez le texte ci-dessous et copiez-le.</p>
          <textarea className="erreur-texte" readOnly value={rapport} onFocus={(e) => e.currentTarget.select()} />
        </>
      )}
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
  const [nom, setNom] = useState(false);
  const [confirmation, setConfirmation] = useState(false);
  const [action, setAction] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const fermerConfirmation = useCallback(() => setConfirmation(false), []);

  const renommer = async (titre: string) => {
    setNom(false);
    setErreur(null);
    setAction(true);
    try {
      let l = await storage.renameSong(lieu.id, titre);
      const scene = sceneDe(l);
      if (scene && scene.name !== nomScene(titre)) l = await storage.renameFiles(l.id, [{ fichier: scene, name: nomScene(titre), version: scene.version ?? 1 }]);
      onChange(l);
    } catch (e) {
      setErreur(`Le lieu n’a pas pu être renommé : ${message(e)}`);
    } finally {
      setAction(false);
    }
  };

  const supprimer = async () => {
    setAction(true);
    setErreur(null);
    try {
      await storage.deleteSong(lieu.id);
      setConfirmation(false);
      onSupprime();
    } catch (e) {
      setErreur(`Le lieu n’a pas pu être supprimé : ${message(e)}`);
      setConfirmation(false);
    } finally {
      setAction(false);
    }
  };

  const bloque = occupe || action;
  return (
    <>
      {erreur && <p className="message message-erreur" role="alert">{erreur}</p>}
      <footer className="chanson-actions">
        <button type="button" className="bouton bouton-secondaire" onClick={() => setNom(true)} disabled={bloque}>
          <IconeCrayon /><Libelle long="Renommer" court="Renommer" />
        </button>
        <button type="button" className="bouton bouton-secondaire" onClick={onRefaire} disabled={bloque || !photoDe(lieu)}>
          <IconeRelancer /><Libelle long="Refaire en 3D" court="Refaire" />
        </button>
        <button type="button" className="bouton bouton-secondaire bouton-danger-texte" onClick={() => setConfirmation(true)} disabled={bloque} aria-label="Supprimer le lieu">
          <IconeCorbeille /><Libelle long="Supprimer le lieu" court="Supprimer" />
        </button>
      </footer>
      {nom && <FenetreNom titre="Nom du lieu" propose={lieu.titre} onValider={(t) => void renommer(t)} onGarder={() => setNom(false)} />}
      {confirmation && (
        <Confirmation
          titre="Supprimer ce lieu ?"
          texte={texteSuppressionPiece(lieu.titre, 1)}
          bouton="Supprimer le lieu"
          genre="danger"
          occupe={action}
          onConfirmer={() => void supprimer()}
          onAnnuler={fermerConfirmation}
        />
      )}
    </>
  );
}
