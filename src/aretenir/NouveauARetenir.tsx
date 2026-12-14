// À retenir — onglet « Nouveau » : même écran que les autres applications du socle.
// 1. Photos d'un cours ou d'exercices (importer, ou prendre en photo). 2. Lecture sur l'appareil :
// l'application reconnaît seule s'il s'agit d'un cours ou d'exercices (« Changer » pour corriger).
// 3. Un cours donne sa fiche de points à retenir ; des exercices sont reliés à un cours de l'historique.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { PropsEcranNouveau } from '../socle/application';
import type { SongRecord } from '../socle/types';
import { ChoixSource, LigneNom, PrisePhoto } from '../socle/ui/ChoixSource';
import { FenetreNom } from '../socle/ui/FenetreNom';
import { IconePhoto } from '../socle/ui/Icones';
import { Avancement, ErreurCopiable } from '../socle/ui/Travail';
import type { Progression } from '../socle/ui/Travail';
import type { Fiche, Genre } from './analyse';
import { ajouterExercice, creerCours, ficheDe, lirePhotos } from './cours';
import type { Lecture } from './cours';
import { FicheCours, TYPES_PHOTO, trierPhotos } from './Fiche';
import type { Vue } from './Fiche';

type Phase = 'choix' | 'lecture' | 'pret' | 'travail' | 'fiche';
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function NouveauARetenir({ storage, onSongChanged, onVoirHistorique, ouvertAilleurs }: PropsEcranNouveau) {
  const [phase, setPhase] = useState<Phase>('choix');
  const [progression, setProgression] = useState<Progression>({ fraction: 0, message: '' });
  const [erreur, setErreur] = useState<string | null>(null);
  const [lecture, setLecture] = useState<Lecture | null>(null);
  const [genre, setGenre] = useState<Genre>('cours');
  const [titre, setTitre] = useState('');
  const [nomOuvert, setNomOuvert] = useState(false);
  const [listeCours, setListeCours] = useState<SongRecord[] | null>(null);
  const [choisi, setChoisi] = useState('');
  const [cours, setCours] = useState<SongRecord | null>(null);
  const [fiche, setFiche] = useState<Fiche | undefined>();
  const [vue, setVue] = useState<Vue | undefined>();
  const [urls, setUrls] = useState<string[]>([]);
  /** Photos choisies, gardées pour « Relancer » sans les renvoyer. */
  const photos = useRef<File[]>([]);

  // Aperçu des pages lues
  useEffect(() => {
    const u = (lecture?.pages ?? []).map((p) => URL.createObjectURL(p));
    setUrls(u);
    return () => u.forEach((x) => URL.revokeObjectURL(x));
  }, [lecture]);

  const recommencer = useCallback(() => {
    photos.current = [];
    setPhase('choix'); setLecture(null); setCours(null); setFiche(undefined); setVue(undefined); setErreur(null); setTitre('');
  }, []);

  // Cours ouvert dans la fenêtre de l'Historique : l'onglet Nouveau le lâche.
  useEffect(() => {
    if (ouvertAilleurs && cours?.id === ouvertAilleurs && phase === 'fiche') recommencer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ouvertAilleurs]);

  /** Lit les photos ; `avant` : la lecture déjà faite, quand on ajoute des pages. */
  const lire = async (choix: File[], avant: Lecture | null = null) => {
    if (!choix.length) return;
    photos.current = choix;
    setErreur(null);
    setPhase('lecture');
    setProgression({ fraction: 0, message: 'Préparation' });
    try {
      const l = await lirePhotos(choix, setProgression);
      if (avant) {
        setLecture({ ...avant, pages: [...avant.pages, ...l.pages], textes: [...avant.textes, ...l.textes] });
      } else {
        setLecture(l);
        setGenre(l.genre);
        setTitre(l.titre);
        setNomOuvert(l.genre === 'cours');
        void storage.listSongs().then((tous) => {
          const liste = tous.filter((c) => c.statut === 'termine' && ficheDe(c));
          setListeCours(liste);
          setChoisi(liste[0]?.id ?? '');
        }, () => setListeCours([]));
      }
      photos.current = [];
      setPhase('pret');
    } catch (e) {
      setErreur(message(e));
      setPhase(avant ? 'pret' : 'choix');
    }
  };

  const recevoir = (fichiers: File[], avant: Lecture | null = null) => {
    const t = trierPhotos(fichiers);
    if (t.refus) setErreur(t.refus);
    if (t.photos.length) void lire(t.photos, avant);
  };

  const lancer = async () => {
    if (!lecture) return;
    setErreur(null);
    setPhase('travail');
    setProgression({ fraction: 0, message: 'Préparation' });
    try {
      if (genre === 'cours') {
        const r = await creerCours(storage, lecture, titre, setProgression, (c) => { setCours(c); onSongChanged(); });
        setCours(r.cours); setFiche(r.fiche); setVue(undefined);
      } else {
        const cible = listeCours?.find((c) => c.id === choisi);
        if (!cible) throw new Error('Choisissez le cours auquel rattacher ces exercices.');
        const r = await ajouterExercice(storage, cible, lecture, setProgression);
        setCours(r.cours); setFiche(r.fiche); setVue({ genre: 'exercice', id: r.exercice.id });
      }
      setLecture(null);
      setPhase('fiche');
    } catch (e) {
      // La lecture est gardée : « Relancer » reprend sans renvoyer les photos.
      setErreur(message(e));
      setPhase('pret');
    } finally {
      onSongChanged();
    }
  };

  let contenu: ReactNode;
  if (phase === 'lecture' || phase === 'travail') {
    contenu = (
      <section className="carte nouveau">
        <h2 className="titre-section">{phase === 'lecture' ? 'Lecture des photos' : genre === 'cours' ? `Fiche de « ${titre} »` : 'Lien avec le cours'}</h2>
        <Avancement {...progression} defaut="Lecture en cours" />
        <p className="discret petit">La lecture se fait sur cet appareil, sans rien envoyer : gardez cette page ouverte. La première fois, l’outil de lecture (environ 6 Mo) est téléchargé.</p>
      </section>
    );
  } else if (phase === 'fiche' && cours) {
    contenu = (
      <section className="nouveau fiche">
        <div className="resultat-entete">
          <p className="message message-succes" role="status">{vue ? 'L’exercice est relié au cours.' : 'La fiche du cours est prête.'}</p>
          <button className="bouton bouton-secondaire" onClick={recommencer}>Nouveau document</button>
        </div>
        <FicheCours
          key={cours.id}
          storage={storage}
          cours={cours}
          ficheInitiale={fiche}
          vueInitiale={vue}
          onChange={(c) => { setCours(c); onSongChanged(); }}
          onSupprime={() => { recommencer(); onSongChanged(); }}
        />
      </section>
    );
  } else if (phase === 'pret' && lecture) {
    const n = lecture.pages.length;
    const sansCours = genre === 'exercices' && listeCours !== null && listeCours.length === 0;
    contenu = (
      <section className="carte nouveau">
        <div className="resultat-entete">
          <h2 className="titre-section">Document prêt</h2>
        </div>
        {genre === 'cours' && <LigneNom nom={titre} onRenommer={() => setNomOuvert(true)} />}
        <div className="nom-ligne">
          <span className="discret">Reconnu comme :</span>
          <strong>{genre === 'cours' ? 'cours' : 'exercices'}, {lecture.matiere.toLowerCase()}</strong>
          <button type="button" className="bouton bouton-secondaire" onClick={() => { setErreur(null); setGenre(genre === 'cours' ? 'exercices' : 'cours'); }} aria-label={genre === 'cours' ? 'Changer : ce sont des exercices' : 'Changer : c’est un cours'}>Changer</button>
        </div>
        <div className="aretenir-pages">
          {urls.map((u, i) => <img key={u} src={u} alt={`Page ${i + 1}`} />)}
        </div>
        <div className="nom-ligne">
          <span className="discret petit">{n} photo{n > 1 ? 's' : ''}</span>
          <label className="bouton bouton-secondaire">
            <input type="file" accept={TYPES_PHOTO} multiple hidden onChange={(e) => { recevoir(Array.from(e.target.files ?? []), lecture); e.target.value = ''; }} />
            <IconePhoto /> Ajouter une page
          </label>
        </div>
        {genre === 'exercices' && listeCours && listeCours.length > 0 && (
          <label className="aretenir-cours">
            <span className="discret">Cours concerné :</span>
            <select className="champ-nom" value={choisi} onChange={(e) => setChoisi(e.target.value)}>
              {listeCours.map((c) => <option key={c.id} value={c.id}>{c.titre}</option>)}
            </select>
          </label>
        )}
        {sansCours && <p className="message message-info">Aucun cours dans l’historique : photographiez d’abord le cours. Si ce document est un cours, touchez « Changer ».</p>}
        {erreur && <ErreurCopiable texte={erreur} onRelancer={photos.current.length ? () => void lire(photos.current, lecture) : () => void lancer()} />}
        <button className="bouton bouton-explorer" onClick={() => void lancer()} disabled={genre === 'cours' ? !titre.trim() : !choisi}>
          {genre === 'cours' ? 'Extraire les points à retenir' : 'Relier les questions au cours'}
        </button>
        <button type="button" className="lien" onClick={recommencer}>Choisir d’autres photos</button>
      </section>
    );
  } else {
    contenu = (
      <ChoixSource
        titre="Nouveau document"
        onVoirHistorique={onVoirHistorique}
        depot={{ accept: TYPES_PHOTO, icone: <IconePhoto taille={30} />, titre: 'Importer des photos', aide: 'Une ou plusieurs pages — ou glissez-les ici', plusieurs: true }}
        onFichiers={(f) => recevoir(f)}
        second={<PrisePhoto libelle="Prendre en photo" aide="Bien à plat, avec de la lumière, sans flou" onPhoto={(p) => void lire([p])} />}
      >
        {erreur && <ErreurCopiable texte={erreur} onRelancer={photos.current.length ? () => void lire(photos.current) : undefined} />}
        <p className="discret petit">
          Photographiez un cours ou des exercices : l’application reconnaît seule de quoi il s’agit. Un cours donne ses points à retenir (formules, définitions, dates, repères).
          Un exercice montre, pour chaque question, les points du cours à utiliser. Tout est lu sur votre appareil.
        </p>
      </ChoixSource>
    );
  }

  return (
    <>
      {contenu}
      {phase === 'pret' && nomOuvert && (
        <FenetreNom titre="Nom du cours" propose={titre} onValider={(nom) => { setTitre(nom); setNomOuvert(false); }} onGarder={() => setNomOuvert(false)} />
      )}
    </>
  );
}
