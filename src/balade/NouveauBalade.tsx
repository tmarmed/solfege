// Balade — onglet « Nouveau » : même écran que Solfège.
// 1. Choix de la photo (importer, ou prendre une photo) → fenêtre « Nom du lieu » → carte « prêt ».
// 2. Fabrication du lieu en 3D (sur l'appareil). 3. Fiche du lieu : explorer, fichiers, actions.

import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { SongRecord } from '../socle/types';
import type { PropsEcranNouveau } from '../socle/application';
import { InfosMorceau } from '../socle/ui/Fichiers';
import { FenetreNom } from '../socle/ui/FenetreNom';
import { IconeCube, IconeCrayon, IconePhoto } from '../socle/ui/Icones';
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
  const [survol, setSurvol] = useState(false);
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
        <div className="nom-ligne">
          <span className="discret">Nom :</span>
          <strong>{titre}</strong>
          <button type="button" className="bouton bouton-secondaire" onClick={() => setNomOuvert(true)}><IconeCrayon /> Renommer</button>
        </div>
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
      <section className="carte nouveau">
        <div className="resultat-entete">
          <h2 className="titre-section">Nouveau lieu</h2>
          {onVoirHistorique && <button type="button" className="lien" onClick={onVoirHistorique}>Voir l’historique</button>}
        </div>
        <div className="sources">
          <label
            className={survol ? 'depot depot-survol' : 'depot'}
            onDragOver={(e) => { e.preventDefault(); setSurvol(true); }}
            onDragLeave={() => setSurvol(false)}
            onDrop={(e) => { e.preventDefault(); setSurvol(false); choisir(e.dataTransfer.files[0]); }}
          >
            <input type="file" accept={TYPES_PHOTO} hidden onChange={(e) => { choisir(e.target.files?.[0]); e.target.value = ''; }} />
            <span className="depot-icone" aria-hidden="true"><IconePhoto taille={30} /></span>
            <strong>Importer une photo</strong>
            <span className="discret petit">JPEG, PNG, HEIC — ou glissez la photo ici</span>
          </label>
          <span className="sources-ou" aria-hidden="true">ou</span>
          <div className="source-micro">
            <label className="micro-rond" aria-label="Prendre une photo">
              <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { choisir(e.target.files?.[0]); e.target.value = ''; }} />
              <IconePhoto taille={38} />
            </label>
            <strong>Prendre une photo</strong>
            <span className="discret petit">Tenez le téléphone bien droit, à l’endroit où la visite doit commencer</span>
          </div>
        </div>
        {erreur && <p className="message message-erreur">{erreur}</p>}
        <p className="discret petit">La photo est transformée en lieu 3D sur votre appareil. Les meilleures photos : un lieu avec des objets à différentes distances, sans flou. La première fois, un modèle d’intelligence artificielle d’environ 50 Mo est téléchargé une seule fois.</p>
      </section>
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
