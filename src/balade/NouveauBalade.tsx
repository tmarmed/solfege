// Balade — onglet « Nouveau » : même écran que Solfège.
// 1. Choix de la photo (importer, ou prendre une photo) → fenêtre « Nom du lieu » → carte « prêt ».
// 2. Fabrication du lieu en 3D (sur l'appareil). 3. Fiche du lieu : explorer, fichiers, actions.

import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { SongRecord } from '../socle/types';
import type { PropsEcranNouveau } from '../socle/application';
import { InfosMorceau } from '../socle/ui/Fichiers';
import { FenetreNom } from '../socle/ui/FenetreNom';
import { ChoixSource, LigneNom, PrisePhoto } from '../socle/ui/ChoixSource';
import { IconeCube, IconePhoto } from '../socle/ui/Icones';
import { ActionsLieu, ApercuLieu, Avancement, ErreurLieu, FichiersLieu, useVisite } from './Lieu';
import type { ContenuVisite } from './Visite';
import { elementsLieu, fabriquerLieu, nomPropose } from './lieux';
import type { Progression } from './lieux';

type Phase = 'choix' | 'fabrication' | 'fiche';

const TYPES_PHOTO = 'image/*,.jpg,.jpeg,.png,.webp,.heic,.heif';

export function NouveauBalade({ storage, onSongChanged, onVoirHistorique, ouvertAilleurs }: PropsEcranNouveau) {
  const [phase, setPhase] = useState<Phase>('choix');
  const [fichier, setFichier] = useState<File | null>(null);
  const [urlPhoto, setUrlPhoto] = useState<string | null>(null);
  const [titre, setTitre] = useState('');
  const [nomOuvert, setNomOuvert] = useState(false);
  const [nomChoisi, setNomChoisi] = useState(false);
  const [progression, setProgression] = useState<Progression>({ fraction: 0, message: '' });
  const [erreur, setErreur] = useState<string | null>(null);
  const [lieu, setLieu] = useState<SongRecord | null>(null);
  const [direct, setDirect] = useState<ContenuVisite | null>(null);
  const visite = useVisite(storage);

  // Aperçu de la photo choisie
  useEffect(() => {
    if (!fichier) { setUrlPhoto(null); return; }
    const u = URL.createObjectURL(fichier);
    setUrlPhoto(u);
    return () => URL.revokeObjectURL(u);
  }, [fichier]);

  const choisir = (f: File | undefined) => {
    if (!f) return;
    if (f.type && !f.type.startsWith('image/')) {
      setErreur('Ce fichier n’est pas une photo. Choisissez une photo (JPEG, PNG, HEIC…).');
      return;
    }
    setErreur(null);
    setFichier(f);
    setTitre(nomPropose(f));
    setNomChoisi(false);
    setNomOuvert(true);
  };

  const recommencer = useCallback(() => {
    setPhase('choix');
    setFichier(null);
    setLieu(null);
    setDirect(null);
    setErreur(null);
    setTitre('');
  }, []);

  // Lieu ouvert dans la fenêtre de l'Historique : l'onglet Nouveau le lâche.
  useEffect(() => {
    if (ouvertAilleurs && lieu?.id === ouvertAilleurs && phase === 'fiche') recommencer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ouvertAilleurs]);

  const lancer = async (demande: { photo: File; titre: string } | { lieu: SongRecord }) => {
    setErreur(null);
    setPhase('fabrication');
    setProgression({ fraction: 0, message: 'Préparation' });
    setDirect(null);
    let cree: SongRecord | null = null;
    try {
      const r = await fabriquerLieu(storage, demande, setProgression, (l) => { cree = l; setLieu(l); onSongChanged(); });
      setLieu(r.lieu);
      setDirect({ splats: r.splats, infos: r.infos });
      setFichier(null);
      setPhase('fiche');
    } catch (e) {
      setErreur(e instanceof Error ? e.message : String(e));
      // Le lieu a été créé avant l'erreur : on montre sa fiche, avec « Relancer » (la photo est gardée).
      const id = (cree as SongRecord | null)?.id;
      const relu = id ? (await storage.listSongs().catch(() => [] as SongRecord[])).find((l) => l.id === id) : undefined;
      if (relu) { setLieu(relu); setFichier(null); setPhase('fiche'); }
      else setPhase('choix');
    } finally {
      onSongChanged();
    }
  };

  let contenu: ReactNode;
  if (phase === 'fabrication') {
    contenu = (
      <section className="carte nouveau">
        <h2 className="titre-section">Création du lieu « {lieu?.titre ?? titre} »</h2>
        <Avancement {...progression} />
        <p className="discret petit">L’intelligence artificielle mesure la profondeur de chaque point de la photo, sur cet appareil : gardez cette page ouverte. Cela prend en général moins d’une minute.</p>
      </section>
    );
  } else if (phase === 'fiche' && lieu) {
    const enErreur = lieu.statut === 'erreur';
    const explorer = () => visite.ouvrir(lieu, direct ?? undefined);
    contenu = (
      <section className="nouveau fiche">
        <div className="carte">
          <div className="resultat-entete">
            <h2 className="titre-section">{lieu.titre}</h2>
            <button className="bouton bouton-secondaire" onClick={recommencer}>Nouveau lieu</button>
          </div>
          {!enErreur && <p className="message message-succes" role="status">Le lieu est prêt. Touchez la photo pour y entrer.</p>}
          <ApercuLieu storage={storage} lieu={lieu} onExplorer={enErreur ? undefined : explorer} />
          {direct?.infos && <InfosMorceau elements={elementsLieu(direct.infos)} instruments={[]} />}
          {enErreur ? (
            <ErreurLieu texte={erreur ?? lieu.erreur ?? 'La création du lieu a échoué.'} onRelancer={() => void lancer({ lieu })} />
          ) : (
            <>
              <button type="button" className="bouton bouton-explorer" onClick={explorer}><IconeCube /> Explorer en 3D</button>
              <FichiersLieu storage={storage} lieu={lieu} onExplorer={explorer} onErreur={setErreur} />
              {erreur && <p className="message message-erreur" role="alert">{erreur}</p>}
            </>
          )}
          <ActionsLieu
            storage={storage}
            lieu={lieu}
            onRefaire={() => void lancer({ lieu })}
            onChange={(l) => { setLieu(l); onSongChanged(); }}
            onSupprime={() => { recommencer(); onSongChanged(); }}
          />
        </div>
      </section>
    );
  } else if (fichier && !nomOuvert) {
    // Photo prête : nom, aperçu, et « Créer le lieu en 3D »
    contenu = (
      <section className="carte nouveau">
        <div className="resultat-entete">
          <h2 className="titre-section">Photo prête</h2>
        </div>
        <LigneNom nom={titre} onRenommer={() => setNomOuvert(true)} />
        {nomChoisi && <p className="message message-succes" role="status">Nom enregistré.</p>}
        <p className="discret petit">{fichier.name}</p>
        {urlPhoto && <img className="lieu-apercu" src={urlPhoto} alt="Photo choisie" />}
        <button className="bouton" onClick={() => void lancer({ photo: fichier, titre })} disabled={!titre.trim()}>
          <IconeCube /> Créer le lieu en 3D
        </button>
        <button type="button" className="lien" onClick={recommencer}>Choisir une autre photo</button>
        {erreur && <p className="message message-erreur">{erreur}</p>}
      </section>
    );
  } else {
    contenu = (
      <ChoixSource
        titre="Nouveau lieu"
        onVoirHistorique={onVoirHistorique}
        depot={{ accept: TYPES_PHOTO, icone: <IconePhoto taille={30} />, titre: 'Importer une photo', aide: 'JPEG, PNG, HEIC — ou glissez la photo ici' }}
        onFichiers={(f) => choisir(f[0])}
        second={<PrisePhoto libelle="Prendre une photo" aide="Tenez le téléphone bien droit, à l’endroit où la visite doit commencer" onPhoto={choisir} />}
        erreur={erreur}
      >
        <p className="discret petit">La photo est transformée en lieu 3D sur votre appareil. Les meilleures photos : un lieu avec des objets à différentes distances, sans flou. La première fois, un modèle d’intelligence artificielle d’environ 50 Mo est téléchargé une seule fois.</p>
      </ChoixSource>
    );
  }

  return (
    <>
      {contenu}
      {fichier && nomOuvert && (
        <FenetreNom
          titre="Nom du lieu"
          propose={titre}
          onValider={(nom) => { setTitre(nom); setNomChoisi(true); setNomOuvert(false); }}
          onGarder={() => setNomOuvert(false)}
        />
      )}
      {visite.fenetre}
    </>
  );
}
