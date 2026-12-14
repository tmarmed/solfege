// À retenir — la fiche d'un cours, la même dans l'onglet « Nouveau » et dans la fenêtre de l'Historique :
// ses points à retenir, ses exercices (pour chaque question, les points du cours à utiliser, la réponse
// ensuite), et pour chaque point, les questions où il sert.

import { useCallback, useEffect, useRef, useState } from 'react';
import { saveFile } from '../socle/navigateur/save';
import type { SongRecord, SongStorage } from '../socle/types';
import { useRenommerSupprimer } from '../socle/ui/Actions';
import { BoutonDouble } from '../socle/ui/BoutonDouble';
import { ChoixSource, PrisePhoto } from '../socle/ui/ChoixSource';
import { Confirmation } from '../socle/ui/Confirmation';
import { InfosMorceau, Libelle } from '../socle/ui/Fichiers';
import { IconeCorbeille, IconeCrayon, IconeGauche, IconePhoto } from '../socle/ui/Icones';
import { Avancement, ErreurCopiable } from '../socle/ui/Travail';
import type { Progression } from '../socle/ui/Travail';
import { Visionneuse } from '../socle/ui/Visionneuse';
import type { OuvertureVisionneuse } from '../socle/ui/Visionneuse';
import { elementsFiche } from './analyse';
import type { Exercice, Fiche, Point, Question } from './analyse';
import { ajouterExercice, changerExercice, chargerFiche, lirePhotos, photosDe, usagesDe } from './cours';

export type Vue = { genre: 'fiche' } | { genre: 'exercice'; id: string } | { genre: 'point'; id: string } | { genre: 'ajout' };

export const TYPES_PHOTO = 'image/*,.jpg,.jpeg,.png,.webp';
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const pluriel = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`;

/** Garde les photos d'une sélection ; dit pourquoi le reste est écarté. */
export function trierPhotos(fichiers: File[]): { photos: File[]; refus: string | null } {
  const photos = fichiers.filter((f) => !f.type || f.type.startsWith('image/'));
  if (photos.length === fichiers.length) return { photos, refus: null };
  const pdf = fichiers.some((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
  return { photos, refus: pdf ? 'Les PDF ne sont pas encore lus : importez une photo de chaque page.' : 'Seules les photos (JPEG, PNG…) peuvent être lues.' };
}

/** Étiquette d'un point : « R1 » ou « R1 Théorème de Pythagore », toujours de la même couleur. */
export function Etiquette({ point, rang, nom = true, suite }: { point: Point; rang: number; nom?: boolean; suite?: string }) {
  return <span className={`point-etiquette point-c${(rang % 5) + 1}`}>{point.id}{nom && ` ${point.nom}`}{suite && ` ${suite}`}</span>;
}

/** Les points d'une question, reliés par « + ». */
function PointsDe({ fiche, ids, seul, onPoint }: { fiche: Fiche; ids: string[]; seul?: string; onPoint?: (id: string) => void }) {
  const trouves = ids.flatMap((id) => { const rang = fiche.points.findIndex((p) => p.id === id); return rang < 0 ? [] : [{ point: fiche.points[rang], rang }]; });
  if (trouves.length === 0) return <p className="discret petit">Aucun point du cours n’a été reconnu pour cette question.</p>;
  return (
    <div className="question-points">
      {trouves.map(({ point, rang }, i) => (
        <span key={point.id} className="question-point">
          {i > 0 && <strong aria-hidden="true">+</strong>}
          {onPoint
            ? <button type="button" className="point-bouton" onClick={() => onPoint(point.id)} aria-label={`${point.id} ${point.nom} : revoir ce point`}><Etiquette point={point} rang={rang} /></button>
            : <Etiquette point={point} rang={rang} nom={point.id !== seul} suite={point.id === seul && trouves.length === 1 ? 'seul' : undefined} />}
        </span>
      ))}
    </div>
  );
}

function CartePoint({ point, rang, onOuvrir }: { point: Point; rang: number; onOuvrir?: () => void }) {
  const contenu = (
    <>
      <span className="point-entete"><Etiquette point={point} rang={rang} nom={false} /><span className="discret petit">{point.type}</span><strong>{point.nom}</strong></span>
      <span className="point-texte">{point.texte}</span>
      {point.usage && <span className="petit"><strong>Quand :</strong> {point.usage.replace(/^on l['’]utilise pour\s*/i, 'pour ')}</span>}
    </>
  );
  return onOuvrir
    ? <button type="button" className="carte point" onClick={onOuvrir} aria-label={`${point.id} ${point.nom} : voir où il sert`}>{contenu}</button>
    : <div className="carte point">{contenu}</div>;
}

interface Props {
  storage: SongStorage;
  cours: SongRecord;
  /** Fiche déjà connue (juste après sa création) : évite de la relire. */
  ficheInitiale?: Fiche;
  vueInitiale?: Vue;
  onChange: (cours: SongRecord) => void;
  onSupprime: () => void;
  /** Vrai pendant la lecture d'un exercice (la fenêtre ne doit pas se fermer). */
  onOccupe?: (occupe: boolean) => void;
}

export function FicheCours({ storage, cours, ficheInitiale, vueInitiale, onChange, onSupprime, onOccupe }: Props) {
  const [fiche, setFiche] = useState<Fiche | null>(ficheInitiale ?? null);
  const [vue, setVue] = useState<Vue>(vueInitiale ?? { genre: 'fiche' });
  const [erreur, setErreur] = useState<string | null>(null);
  const [progression, setProgression] = useState<Progression | null>(null);
  const [visio, setVisio] = useState<OuvertureVisionneuse | null>(null);
  const [telechargement, setTelechargement] = useState<string | null>(null);
  const [aSupprimer, setASupprimer] = useState<Exercice | null>(null);
  const [action, setAction] = useState(false);
  const photosExercice = useRef<File[]>([]);
  const fermerVisio = useCallback(() => setVisio(null), []);
  const fermerSuppression = useCallback(() => setASupprimer(null), []);
  const actions = useRenommerSupprimer({ storage, element: cours, mots: { nom: 'cours', le: 'le cours', ce: 'ce cours' }, onChange, onSupprime });

  useEffect(() => {
    if (fiche) return;
    let annule = false;
    chargerFiche(storage, cours).then((f) => { if (!annule) setFiche(f); }, (e) => { if (!annule) setErreur(message(e)); });
    return () => { annule = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cours.id]);

  const aller = (v: Vue) => { setErreur(null); setVue(v); };

  const lireExercice = async (photos: File[]) => {
    if (!photos.length) return;
    photosExercice.current = photos;
    setErreur(null);
    setProgression({ fraction: 0, message: 'Préparation' });
    onOccupe?.(true);
    try {
      const lecture = await lirePhotos(photos, (p) => setProgression({ fraction: p.fraction * 0.7, message: p.message }));
      const r = await ajouterExercice(storage, cours, lecture, (p) => setProgression({ fraction: 0.7 + p.fraction * 0.3, message: p.message }));
      setFiche(r.fiche);
      onChange(r.cours);
      photosExercice.current = [];
      setVue({ genre: 'exercice', id: r.exercice.id });
    } catch (e) {
      setErreur(message(e));
    } finally {
      setProgression(null);
      onOccupe?.(false);
    }
  };

  const enregistrerExercice = async (exercice: Exercice | undefined, id: string) => {
    if (!fiche) return;
    setAction(true);
    setErreur(null);
    try {
      const r = await changerExercice(storage, cours, fiche, id, exercice);
      setFiche(r.fiche);
      onChange(r.cours);
      if (!exercice) { setASupprimer(null); setVue({ genre: 'fiche' }); }
    } catch (e) {
      setErreur(`La fiche n’a pas pu être enregistrée : ${message(e)}`);
      setASupprimer(null);
    } finally {
      setAction(false);
    }
  };

  if (!fiche) {
    return <section className="carte nouveau">{erreur ? <ErreurCopiable texte={erreur} /> : <p className="discret centre">Ouverture de la fiche…</p>}</section>;
  }

  const retour = (
    <button type="button" className="lien retour" onClick={() => aller({ genre: 'fiche' })}><IconeGauche /> {cours.titre}</button>
  );

  // ---------------------------------------------------------------- Ajouter un exercice
  if (vue.genre === 'ajout') {
    if (progression) {
      return (
        <section className="carte nouveau">
          <h2 className="titre-section">Lecture de l’exercice</h2>
          <Avancement {...progression} defaut="Lecture en cours" />
          <p className="discret petit">La lecture se fait sur cet appareil : gardez cette page ouverte.</p>
        </section>
      );
    }
    return (
      <div className="fiche">
        {retour}
        <ChoixSource
          titre="Ajouter un exercice"
          depot={{ accept: TYPES_PHOTO, icone: <IconePhoto taille={30} />, titre: 'Importer les photos de l’exercice', aide: 'Une ou plusieurs pages — ou glissez-les ici', plusieurs: true }}
          onFichiers={(f) => { const t = trierPhotos(f); if (t.refus) setErreur(t.refus); void lireExercice(t.photos); }}
          second={<PrisePhoto libelle="Prendre en photo" aide="Bien à plat, avec de la lumière, sans flou" onPhoto={(p) => void lireExercice([p])} />}
        >
          {erreur && <ErreurCopiable texte={erreur} onRelancer={photosExercice.current.length ? () => void lireExercice(photosExercice.current) : undefined} />}
          <p className="discret petit">Chaque question numérotée (1., 2., 3.…) sera reliée aux points de « {cours.titre} ».</p>
        </ChoixSource>
      </div>
    );
  }

  // ---------------------------------------------------------------- Un exercice
  const exercice = vue.genre === 'exercice' ? fiche.exercices.find((e) => e.id === vue.id) : undefined;
  if (exercice) {
    const avecReponses = exercice.questions.some((q) => q.reponse);
    return (
      <div className="fiche">
        {retour}
        <div className="carte">
          <h2 className="titre-section">{exercice.titre}</h2>
          {exercice.enonce && <p className="point-texte">{exercice.enonce}</p>}
        </div>
        <p className="aretenir-note">
          D’abord les points du cours à utiliser.{' '}
          {avecReponses ? 'La réponse vient ensuite, si vous la demandez.' : 'Ces liens sont proposés automatiquement : corrigez-les s’ils ne conviennent pas. La réponse rédigée n’est pas encore proposée.'}
        </p>
        {exercice.questions.map((q) => (
          <CarteQuestion
            key={q.n}
            fiche={fiche}
            question={q}
            occupe={action}
            onPoint={(id) => aller({ genre: 'point', id })}
            onCorriger={(points) => enregistrerExercice({ ...exercice, questions: exercice.questions.map((x) => (x.n === q.n ? { ...x, points, pourquoi: undefined, corrige: true } : x)) }, exercice.id)}
          />
        ))}
        {erreur && <p className="message message-erreur" role="alert">{erreur}</p>}
        <footer className="chanson-actions">
          <button type="button" className="bouton bouton-secondaire bouton-danger-texte" onClick={() => setASupprimer(exercice)} disabled={action}>
            <IconeCorbeille /> Supprimer l’exercice
          </button>
        </footer>
        {aSupprimer && (
          <Confirmation
            titre="Supprimer cet exercice ?"
            texte={`« ${aSupprimer.titre} » et ses photos seront supprimés définitivement. On ne pourra pas les récupérer. Le cours et ses points à retenir sont gardés.`}
            bouton="Supprimer l’exercice"
            genre="danger"
            occupe={action}
            onConfirmer={() => void enregistrerExercice(undefined, aSupprimer.id)}
            onAnnuler={fermerSuppression}
          />
        )}
      </div>
    );
  }

  // ---------------------------------------------------------------- Un point : où il sert
  const rangPoint = vue.genre === 'point' ? fiche.points.findIndex((p) => p.id === vue.id) : -1;
  if (rangPoint >= 0) {
    const point = fiche.points[rangPoint];
    const usages = usagesDe(fiche, point.id);
    const avec = new Map<string, number>();
    for (const u of usages) for (const id of u.avec) avec.set(id, (avec.get(id) ?? 0) + 1);
    const combinaisons = [...avec].flatMap(([id, n]) => { const p = fiche.points.find((x) => x.id === id); return p ? [`${p.nom} (${n} fois)`] : []; });
    return (
      <div className="fiche">
        {retour}
        <p className="discret petit">Point {rangPoint + 1} sur {fiche.points.length}</p>
        <CartePoint point={point} rang={rangPoint} />
        <h3 className="aretenir-titre">Où il sert</h3>
        {usages.length === 0 && <p className="discret">Ce point n’est encore utilisé dans aucun exercice. Ajoutez un exercice pour voir où il sert.</p>}
        {usages.map((u) => (
          <button key={`${u.exercice.id}-${u.n}`} type="button" className="carte point" onClick={() => aller({ genre: 'exercice', id: u.exercice.id })}>
            <span className="discret petit">{u.exercice.titre}, question {u.n}</span>
            <span>{u.texte}</span>
            <PointsDe fiche={fiche} ids={[point.id, ...u.avec]} seul={point.id} />
          </button>
        ))}
        {combinaisons.length > 0 && <p className="infos-texte">Se combine avec : {combinaisons.join(', ')}</p>}
      </div>
    );
  }

  // ---------------------------------------------------------------- La fiche du cours
  const photos = photosDe(cours);
  const telecharger = async (nom: string) => {
    const f = photos.find((p) => p.name === nom);
    if (!f) return;
    setErreur(null);
    setTelechargement(nom);
    try {
      const m = await saveFile(await storage.getFile(cours.id, f), f.name);
      if (m) setErreur(m);
    } catch (e) {
      setErreur(message(e));
    } finally {
      setTelechargement(null);
    }
  };
  const bloque = actions.occupe;
  return (
    <div className="fiche">
      <div className="carte">
        <div className="resultat-entete">
          <h2 className="titre-section">{cours.titre}</h2>
          <button type="button" className="bouton bouton-secondaire bouton-renommer" onClick={actions.renommer} disabled={bloque} aria-label="Renommer le cours">
            <IconeCrayon /><Libelle long="Renommer" court="" />
          </button>
        </div>
        <InfosMorceau elements={elementsFiche(fiche)} instruments={[]} />
        <button type="button" className="bouton bouton-explorer" onClick={() => aller({ genre: 'ajout' })}>Ajouter un exercice</button>
      </div>

      <h3 className="aretenir-titre">Points à retenir</h3>
      {fiche.points.map((p, i) => <CartePoint key={p.id} point={p} rang={i} onOuvrir={() => aller({ genre: 'point', id: p.id })} />)}
      {fiche.acquis && fiche.acquis.length > 0 && (
        <div className="carte carte-grise">
          <strong className="petit">Acquis des années précédentes, non détaillés</strong>
          <span className="discret petit">{fiche.acquis.join(', ')}</span>
        </div>
      )}

      <h3 className="aretenir-titre">Exercices</h3>
      {fiche.exercices.length === 0 && <p className="discret">Aucun exercice pour l’instant. Ajoutez-en un : chaque question sera reliée aux points du cours.</p>}
      {fiche.exercices.map((e) => {
        const utilises = new Set(e.questions.flatMap((q) => q.points)).size;
        return (
          <button key={e.id} type="button" className="carte point" onClick={() => aller({ genre: 'exercice', id: e.id })}>
            <strong>{e.titre}</strong>
            <span className="discret petit">{pluriel(e.questions.length, 'question', 'questions')}, {pluriel(utilises, 'point du cours utilisé', 'points du cours utilisés')}</span>
          </button>
        );
      })}

      {photos.length > 0 && (
        <>
          <h3 className="aretenir-titre">Photos</h3>
          <div className="fichiers-boutons">
            {photos.map((f) => {
              const libelle = f.name.replace(/\.[a-z]+$/i, '');
              return (
                <BoutonDouble
                  key={f.name}
                  libelle={libelle}
                  action="voir"
                  pour={cours.titre}
                  onOuvrir={() => setVisio({ titre: cours.titre, sousTitre: libelle, mode: 'image', charger: async () => ({ image: await storage.getFile(cours.id, f) }), telecharger: () => telecharger(f.name) })}
                  onTelecharger={() => void telecharger(f.name)}
                  occupe={telechargement === f.name}
                />
              );
            })}
          </div>
        </>
      )}

      {(erreur || actions.erreur) && <p className="message message-erreur" role="alert">{erreur ?? actions.erreur}</p>}
      <footer className="chanson-actions">
        <button type="button" className="bouton bouton-secondaire bouton-danger-texte" onClick={actions.supprimer} disabled={bloque}>
          <IconeCorbeille /> Supprimer le cours
        </button>
      </footer>
      {actions.fenetres}
      {visio && <Visionneuse ouverture={visio} onFermer={fermerVisio} />}
    </div>
  );
}

function CarteQuestion({ fiche, question, occupe, onPoint, onCorriger }: {
  fiche: Fiche;
  question: Question;
  occupe: boolean;
  onPoint: (id: string) => void;
  onCorriger: (points: string[]) => Promise<void>;
}) {
  const [ouverte, setOuverte] = useState(false);
  const [choix, setChoix] = useState<string[] | null>(null);
  return (
    <div className="carte question">
      <p><strong>Question {question.n}.</strong> {question.texte}</p>
      {choix === null ? (
        <>
          <PointsDe fiche={fiche} ids={question.points} onPoint={onPoint} />
          {question.pourquoi && <p className="discret petit">{question.pourquoi}</p>}
          {question.corrige && <p className="discret petit">Points choisis par vous.</p>}
          {ouverte && question.reponse && <p className="question-reponse">{question.reponse}</p>}
          <div className="question-boutons">
            {question.reponse && (
              <button type="button" className="bouton bouton-secondaire" onClick={() => setOuverte(!ouverte)} aria-expanded={ouverte}>{ouverte ? 'Cacher la réponse' : 'Voir la réponse'}</button>
            )}
            <button type="button" className="lien" onClick={() => setChoix(question.points)} disabled={occupe}>Corriger les points</button>
          </div>
        </>
      ) : (
        <>
          <p className="discret petit">Cochez les points du cours qui servent à cette question.</p>
          <div className="question-choix">
            {fiche.points.map((p, i) => (
              <label key={p.id}>
                <input type="checkbox" checked={choix.includes(p.id)} onChange={(e) => setChoix(e.target.checked ? fiche.points.filter((x) => x.id === p.id || choix.includes(x.id)).map((x) => x.id) : choix.filter((x) => x !== p.id))} />
                <Etiquette point={p} rang={i} />
              </label>
            ))}
          </div>
          <div className="question-boutons">
            <button type="button" className="bouton bouton-secondaire" onClick={() => setChoix(null)} disabled={occupe}>Annuler</button>
            <button type="button" className="bouton" onClick={() => void onCorriger(choix).then(() => setChoix(null))} disabled={occupe}>{occupe ? 'Un instant…' : 'Enregistrer'}</button>
          </div>
        </>
      )}
    </div>
  );
}
