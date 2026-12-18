// À l'école — la fiche d'un document (cours ou série d'exercices), la même dans l'onglet Nouveau et dans
// le Suivi : « Résultat » (lecture : l'arbre des blocs, avancement par bloc ; pour un cours, ce qu'il faut
// retenir et « Où il sert » ; pour des exercices, chaque question avec d'abord les points du cours puis la
// réponse cachée) et « Modifier » (matière, chaque bloc modifiable seul avec sa demande à l'IA et ses
// versions « Version X sur N » — le composant commun du socle —, et le document entier de même).

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { SongRecord, SongStorage } from '../socle/types';
import { useRenommerSupprimer } from '../socle/ui/Actions';
import { Confirmation } from '../socle/ui/Confirmation';
import { IconeCorbeille, IconeCrayon } from '../socle/ui/Icones';
import { BoutonDiscret, FeuilleBas, Rond, Segments } from '../socle/ui/President';
import { ErreurCopiable } from '../socle/ui/Travail';
import { VersionsBloc } from '../socle/ui/VersionsBloc';
import { ajouterVersion, allerA, garderVersion, premiereVersion, supprimerVersionBloc } from '../socle/versionsBloc';
import type { Versionne } from '../socle/versionsBloc';
import { chargerCours, documentsDeLaMatiere, enregistrerCours, pointsDeLaMatiere, sorteDe } from './cours';
import { regenererBloc, regenererCours } from './ia';
import { LIBELLE_STATUT, SORTES, STATUT_SUIVANT, TYPES, appliquerVersion, avancement as avancementDe, basculerRetenu, compterRetenus, contenuDe, couleurSpecialite, estRetenu, nombreElements, parcourir, questionsDe, remplacerBloc, renumeroterParties, trouver, usagesDansSerie, versionnerBloc } from './modele';
import type { Contenu, Cours, Element, Noeud, PointCours, Question, Sorte, Statut, TypeElement } from './modele';

export type Mode = 'resultat' | 'modifier' | 'fiche';
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const origineDemande = (demande: string) => (demande ? `demande : « ${demande.length > 60 ? `${demande.slice(0, 57)}…` : demande} »` : 'refait par l’IA');
const SOURCE: Record<Cours['source']['genre'], string> = { fichiers: 'Document', lien: 'Lien', saisie: 'Saisie libre' };
let compteur = 0;
const nouvelId = () => `m${Date.now().toString(36)}${++compteur}`;

/** Les parties sans leurs versions (ce que garde une version du cours entier). */
const partiesSeules = (parties: Noeud[]): Noeud[] => contenuDe({ titre: '', elements: [], enfants: parties }).enfants;
type EtatCours = { titre: string; parties: Noeud[] };
/** Pour chaque élément d'un cours, les questions qui s'en servent. */
type Usages = Map<string, { serie: string; serieTitre: string; chemin: string }[]>;
const MOTS: Record<Sorte, { nom: string; le: string; ce: string; partie: string; une: string; supprimer: string }> = {
  cours: { nom: 'Nom du cours', le: 'le cours', ce: 'ce cours', partie: 'partie', une: 'une partie', supprimer: 'Supprimer le cours' },
  exercices: { nom: 'Nom de la série', le: 'la série', ce: 'cette série', partie: 'exercice', une: 'un exercice', supprimer: 'Supprimer la série' },
};

export function FicheCours({ storage, element, modeInitial = 'resultat', onChange, onSupprime, onOccupe }: {
  storage: SongStorage;
  element: SongRecord;
  modeInitial?: Mode;
  onChange: (e: SongRecord) => void;
  onSupprime: () => void;
  /** Vrai pendant un enregistrement ou un travail de l'IA (la fenêtre prévient avant de fermer). */
  onOccupe?: (occupe: boolean) => void;
}) {
  const [cours, setCours] = useState<Cours | null>(null);
  const [erreurChargement, setErreurChargement] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>(modeInitial);
  const [enregistrement, setEnregistrement] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [blocOuvert, setBlocOuvert] = useState<string | null>(null);
  /** Exercices : les points des cours de la matière (ajouter un point, régénérer). Cours : où sert chaque élément. */
  const [points, setPoints] = useState<Map<string, PointCours>>(new Map());
  const [usages, setUsages] = useState<Usages>(new Map());
  const sorte = cours?.sorte ?? sorteDe(element);
  const mots = MOTS[sorte];
  const elementCourant = useRef(element);
  useEffect(() => { elementCourant.current = element; }, [element]);
  /** Les enregistrements passent un par un, dans l'ordre. */
  const file = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    let fini = false;
    setCours(null);
    setErreurChargement(null);
    chargerCours(storage, element).then((c) => { if (!fini) setCours(c); }, (e) => { if (!fini) setErreurChargement(message(e)); });
    return () => { fini = true; };
    // Le cours n'est relu que si l'on change de cours (pas à chaque enregistrement).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storage, element.id]);

  useEffect(() => { onOccupe?.(enregistrement); }, [enregistrement, onOccupe]);

  // Les autres documents de la matière : points des cours (exercices), ou questions qui se servent de ce cours.
  const matiere = cours?.specialite;
  useEffect(() => {
    if (!matiere) return;
    let fini = false;
    if (sorte === 'exercices') {
      pointsDeLaMatiere(storage, matiere).then((p) => { if (!fini) setPoints(p); }, () => {});
    } else {
      documentsDeLaMatiere(storage, matiere, 'exercices').then((series) => {
        if (fini) return;
        const tout: Usages = new Map();
        for (const x of series) for (const [el, l] of usagesDansSerie(element.id, x.cours, x.id)) tout.set(el, [...(tout.get(el) ?? []), ...l]);
        setUsages(tout);
      }, () => {});
    }
    return () => { fini = true; };
  }, [storage, matiere, sorte, element.id]);

  /** Change le cours à l'écran tout de suite, puis l'enregistre. */
  const changer = useCallback((suivant: Cours) => {
    setCours(suivant);
    setErreur(null);
    setEnregistrement(true);
    const travail = file.current.then(async () => {
      try {
        const e = await enregistrerCours(storage, elementCourant.current, suivant);
        elementCourant.current = e;
        onChange(e);
      } catch (e) {
        setErreur(`Ce document n’a pas pu être enregistré : ${message(e)}`);
      }
    });
    file.current = travail;
    void travail.finally(() => { if (file.current === travail) setEnregistrement(false); });
  }, [storage, onChange]);

  const actions = useRenommerSupprimer({
    storage,
    element,
    mots: { nom: mots.nom, le: mots.le, ce: mots.ce },
    apresRenommage: async (e, titre) => {
      if (!cours) return e;
      const suivant = { ...cours, titre };
      setCours(suivant);
      return enregistrerCours(storage, e, suivant);
    },
    onChange,
    onSupprime,
  });

  if (erreurChargement) return <ErreurCopiable texte={erreurChargement} />;
  if (!cours) return <p className="discret centre">Ouverture…</p>;

  const changerBloc = (id: string, f: (n: Noeud) => Noeud) => changer({ ...cours, parties: remplacerBloc(cours.parties, id, f) });
  const bloc = blocOuvert ? trouver(cours.parties, blocOuvert) : undefined;
  const avancement = avancementDe(cours);
  const questions = questionsDe(cours.parties);
  const sorteInfo = SORTES.find((x) => x.id === sorte)!;
  const retenus = compterRetenus(cours, cours.parties);
  const onRetenu = (e: Element) => changer(basculerRetenu(cours, e));

  return (
    <div className="fiche-ecole">
      <header className="fiche-ecole-tete">
        <span className="fiche-ecole-sorte">
          <span className="pastille-specialite" style={{ background: couleurSpecialite(cours.specialite) }}>{cours.specialite}</span>
          <span className="discret petit">{sorteInfo.icone} {sorteInfo.nom}</span>
        </span>
        <div className="fiche-ecole-ligne-titre">
          <h2 className="fiche-ecole-titre">{cours.titre}</h2>
          <BoutonDiscret libelle={mode === 'modifier' ? 'Revenir au résultat' : `Modifier ${mots.ce}`} actif={mode === 'modifier'} onClick={() => setMode(mode === 'modifier' ? 'resultat' : 'modifier')}>
            <IconeCrayon />
          </BoutonDiscret>
        </div>
        <p className="discret petit">
          {LIBELLE_STATUT[avancement]} · {sorte === 'exercices'
            ? `${cours.parties.length} exercice${cours.parties.length > 1 ? 's' : ''} · ${questions.filter((q) => q.statut === 'finalise').length}/${questions.length} question${questions.length > 1 ? 's' : ''} finalisée${questions.length > 1 ? 's' : ''}`
            : `${cours.parties.length} partie${cours.parties.length > 1 ? 's' : ''} · ${nombreElements(cours.parties)} à retenir`}
          {' · '}{SOURCE[cours.source.genre]}{cours.ia ? ` · par ${cours.ia}` : ''}
        </p>
      </header>
      {sorte === 'cours' && mode !== 'modifier' && retenus.total > 0 && (
        <div className="retenus-ecole">
          <div className="retenus-ecole-compte">
            <span className="discret">Retenus :</span> <strong>{retenus.retenus} sur {retenus.total}</strong>
            <span className="barre-retenus" aria-hidden="true"><span style={{ width: `${Math.round((retenus.retenus / retenus.total) * 100)}%` }} /></span>
          </div>
          {mode === 'fiche'
            ? <button type="button" className="bouton bouton-secondaire" onClick={() => setMode('resultat')}>‹ Revenir au cours</button>
            : <button type="button" className="bouton bouton-secondaire" onClick={() => setMode('fiche')}>🗂️ Fiche mémoire</button>}
        </div>
      )}
      {erreur && <p className="message message-erreur" role="alert">{erreur}</p>}
      {actions.erreur && <p className="message message-erreur" role="alert">{actions.erreur}</p>}
      {mode === 'fiche' ? (
        <FicheMemoire cours={cours} onRetenu={onRetenu} />
      ) : mode === 'resultat' ? (
        <div className="arbre-ecole">
          {cours.parties.map((p) => (
            <BlocLecture key={p.id} noeud={p} niveau={0} cours={cours} usages={usages} onCorriger={setBlocOuvert} onRetenu={onRetenu} onStatut={(id, s) => changerBloc(id, (n) => ({ ...n, statut: s }))} />
          ))}
        </div>
      ) : (
        <>
          <ModifierCours cours={cours} points={points} quoi={mots.ce} onChanger={changer} occupe={actions.occupe} />
          <div className="arbre-ecole">
            {cours.parties.map((p) => (
              <BlocEdition key={p.id} noeud={p} niveau={0} onModifier={setBlocOuvert} />
            ))}
          </div>
          <button
            type="button"
            className="bouton bouton-secondaire"
            onClick={() => {
              const nouveau: Noeud = sorte === 'exercices'
                ? { id: '', titre: 'Nouvel exercice', statut: 'a_lire', elements: [], enfants: [], enonce: '' }
                : { id: '', titre: 'Nouvelle partie', statut: 'a_lire', elements: [], enfants: [] };
              const parties = renumeroterParties([...cours.parties, nouveau]);
              changer({ ...cours, parties });
              setBlocOuvert(parties[parties.length - 1].id);
            }}
          >
            + Ajouter {mots.une}
          </button>
          <footer className="chanson-actions">
            <button type="button" className="bouton bouton-secondaire" onClick={actions.renommer} disabled={actions.occupe}><IconeCrayon /> Renommer</button>
            <button type="button" className="bouton bouton-secondaire bouton-danger-texte" onClick={actions.supprimer} disabled={actions.occupe}><IconeCorbeille /> {mots.supprimer}</button>
          </footer>
        </>
      )}
      {enregistrement && <p className="discret petit centre"><span className="roue" aria-hidden="true" /> Enregistrement…</p>}
      {bloc && (
        <FeuilleBloc
          key={bloc.id}
          cours={cours}
          bloc={bloc}
          points={points}
          onChanger={(n) => changerBloc(bloc.id, () => n)}
          onSupprimer={() => {
            const retirer = (liste: Noeud[]): Noeud[] => liste.filter((x) => x.id !== bloc.id).map((x) => ({ ...x, enfants: retirer(x.enfants) }));
            setBlocOuvert(null);
            changer({ ...cours, parties: renumeroterParties(retirer(cours.parties)) });
          }}
          onFermer={() => setBlocOuvert(null)}
        />
      )}
      {actions.fenetres}
    </div>
  );
}

/** Une partie en lecture : titre, avancement (touché : À lire → En cours → Finalisé), éléments, sous-parties. */
function BlocLecture({ noeud, niveau, cours, usages, onStatut, onCorriger, onRetenu }: { noeud: Noeud; niveau: number; cours: Cours; usages: Usages; onStatut: (id: string, s: Statut) => void; onCorriger: (id: string) => void; onRetenu: (e: Element) => void }) {
  const Titre = niveau === 0 ? 'h3' : 'h4';
  const compte = niveau === 0 && cours.sorte !== 'exercices' ? compterRetenus(cours, [noeud]) : null;
  return (
    <section className={`bloc-ecole bloc-ecole-${Math.min(niveau, 3)}`} aria-label={`${noeud.id}. ${noeud.titre}`}>
      <div className="bloc-ecole-tete">
        <Titre className="bloc-ecole-titre"><span className="bloc-ecole-numero">{noeud.id}</span> {noeud.titre}</Titre>
        {compte && compte.total > 0 && <span className={`retenus-partie${compte.retenus === compte.total ? ' retenus-partie-tous' : ''}`}>{compte.retenus}/{compte.total} retenu{compte.total > 1 ? 's' : ''}</span>}
        <button
          type="button"
          className={`statut-ecole statut-ecole-${noeud.statut}`}
          aria-label={`Avancement de « ${noeud.titre} » : ${LIBELLE_STATUT[noeud.statut]}. Toucher pour passer à « ${LIBELLE_STATUT[STATUT_SUIVANT[noeud.statut]]} »`}
          onClick={() => onStatut(noeud.id, STATUT_SUIVANT[noeud.statut])}
        >
          {noeud.statut === 'finalise' ? '✓ ' : ''}{LIBELLE_STATUT[noeud.statut]}
        </button>
      </div>
      {noeud.enonce && (
        <details className="element-ecole-origine enonce-ecole" open>
          <summary>Énoncé</summary>
          <p>{noeud.enonce}</p>
        </details>
      )}
      {noeud.question && <CarteQuestion question={noeud.question} onCorriger={() => onCorriger(noeud.id)} />}
      {noeud.elements.map((e) => <CarteElement key={e.id} element={e} usages={usages.get(e.id)} retenu={estRetenu(cours, e)} onRetenu={() => onRetenu(e)} />)}
      {noeud.enfants.map((n) => <BlocLecture key={n.id} noeud={n} niveau={niveau + 1} cours={cours} usages={usages} onStatut={onStatut} onCorriger={onCorriger} onRetenu={onRetenu} />)}
    </section>
  );
}

/** Une question : son texte, d'abord les points du cours à utiliser, puis la réponse (cachée). */
function CarteQuestion({ question: q, onCorriger }: { question: Question; onCorriger: () => void }) {
  const [ouverte, setOuverte] = useState(false);
  return (
    <div className="question-ecole">
      <p className="question-ecole-texte">{q.texte}</p>
      <h5 className="titre-president">Points du cours à utiliser</h5>
      {q.points.length === 0 && <p className="discret petit">Aucun point du cours trouvé pour cette question.</p>}
      {q.points.map((p) => (
        <div key={`${p.cours}-${p.element}`} className="point-ecole">
          <div className="element-ecole-tete">
            <span className={`type-ecole type-ecole-${TYPES.indexOf(p.type)}`}>{p.type}</span>
            <strong>{p.titre}</strong>
          </div>
          <p className="element-ecole-retenir">{p.retenir}</p>
          <p className="discret petit point-ecole-cours">📘 {p.coursTitre} › {p.chemin}</p>
        </div>
      ))}
      <div className="question-ecole-actions">
        <button type="button" className="bouton bouton-secondaire" aria-expanded={ouverte} onClick={() => setOuverte(!ouverte)}>{ouverte ? 'Cacher la réponse' : 'Voir la réponse'}</button>
        <button type="button" className="lien" onClick={onCorriger}>Corriger les points</button>
      </div>
      {ouverte && <p className="reponse-ecole" role="region" aria-label="Réponse">{q.reponse || 'Pas de réponse rédigée.'}</p>}
    </div>
  );
}

/** Un élément à retenir : son type, son titre, ce qu'il faut retenir, le texte d'origine (replié), et où il sert. */
export function CarteElement({ element: e, chemin, usages, retenu, onRetenu }: { element: Element; chemin?: string[]; usages?: { serieTitre: string; chemin: string }[]; retenu?: boolean; onRetenu?: () => void }) {
  return (
    <article className={`element-ecole${retenu ? ' element-ecole-retenu' : ''}`}>
      {chemin && <p className="discret petit element-ecole-chemin">{chemin.join(' › ')}</p>}
      <div className="element-ecole-tete">
        <span className={`type-ecole type-ecole-${TYPES.indexOf(e.type)}`}>{e.type}</span>
        <strong>{e.titre}</strong>
      </div>
      <p className="element-ecole-retenir">{e.retenir}</p>
      {e.origine && (
        <details className="element-ecole-origine">
          <summary>Texte d’origine{e.page ? ` (page ${e.page})` : ''}</summary>
          <p>{e.origine}</p>
        </details>
      )}
      {usages && usages.length > 0 && (
        <details className="element-ecole-origine">
          <summary>✏️ Où il sert ({usages.length})</summary>
          <ul className="usages-ecole">{usages.map((u) => <li key={`${u.serieTitre}-${u.chemin}`}>{u.serieTitre} › {u.chemin}</li>)}</ul>
        </details>
      )}
      {onRetenu && <BoutonRetenu retenu={!!retenu} titre={e.titre} onClick={onRetenu} />}
    </article>
  );
}

/** « Retenu » : je sais ce point par cœur (le même réglage dans le cours et dans la fiche mémoire). */
function BoutonRetenu({ retenu, titre, onClick }: { retenu: boolean; titre: string; onClick: () => void }) {
  return (
    <button type="button" className={`bouton-retenu${retenu ? ' bouton-retenu-fait' : ''}`} aria-pressed={retenu} aria-label={`Retenu : « ${titre} »`} onClick={onClick}>
      {retenu ? '✓ Retenu' : 'Retenu ?'}
    </button>
  );
}

type Filtre = 'tout' | 'a_revoir' | 'retenus';

/** La fiche mémoire d'un cours : seulement ce qu'il faut retenir, une ligne par point, rangé par partie. */
function FicheMemoire({ cours, onRetenu }: { cours: Cours; onRetenu: (e: Element) => void }) {
  const [filtre, setFiltre] = useState<Filtre>('tout');
  const garder = (e: Element) => filtre === 'tout' || (filtre === 'retenus') === estRetenu(cours, e);
  const groupes = parcourir(cours.parties)
    .map((x) => ({ id: x.noeud.id, titre: [...x.chemin, x.noeud.titre].join(' › '), elements: x.noeud.elements.filter(garder) }))
    .filter((g) => g.elements.length);
  return (
    <section className="fiche-memoire" aria-label="Fiche mémoire">
      <Segments libelle="Afficher" options={[{ value: 'tout', label: 'Tout' }, { value: 'a_revoir', label: 'À revoir' }, { value: 'retenus', label: 'Retenus' }]} value={filtre} onChange={setFiltre} />
      {groupes.length === 0 && <p className="discret centre">{filtre === 'a_revoir' ? 'Tout est retenu. Bravo !' : 'Aucun point retenu pour l’instant.'}</p>}
      {groupes.map((g) => (
        <div key={g.id} className="fiche-memoire-groupe">
          <h3 className="titre-president">{g.id}. {g.titre}</h3>
          {g.elements.map((e) => {
            const fait = estRetenu(cours, e);
            return (
              <div key={e.id} className={`ligne-memoire${fait ? ' ligne-memoire-retenue' : ''}`}>
                <span className={`ligne-memoire-bande type-ecole-${TYPES.indexOf(e.type)}`} aria-hidden="true" />
                <div className="ligne-memoire-texte">
                  <span className="discret petit">{e.type} · {e.titre}</span>
                  <span className={`ligne-memoire-retenir${e.type === 'Formule' ? ' ligne-memoire-formule' : ''}`}>{e.retenir}</span>
                </div>
                <button type="button" className="ligne-memoire-rond" aria-pressed={fait} aria-label={`Retenu : « ${e.titre} »`} onClick={() => onRetenu(e)}>
                  <Rond fini={fait} />
                </button>
              </div>
            );
          })}
        </div>
      ))}
    </section>
  );
}

/** Une partie en mode Modifier : résumé et bouton « Modifier » (ouvre la feuille de ce bloc seul). */
function BlocEdition({ noeud, niveau, onModifier }: { noeud: Noeud; niveau: number; onModifier: (id: string) => void }) {
  const versions = noeud.historique?.versions.length ?? 1;
  return (
    <div className={`bloc-ecole bloc-ecole-${Math.min(niveau, 3)} bloc-ecole-edition`}>
      <div className="bloc-ecole-tete">
        <div className="bloc-ecole-resume">
          <span className="bloc-ecole-titre"><span className="bloc-ecole-numero">{noeud.id}</span> {noeud.titre}</span>
          <span className="discret petit">
            {noeud.question
              ? `${noeud.question.points.length} point${noeud.question.points.length > 1 ? 's' : ''} du cours`
              : noeud.enonce !== undefined
                ? `${noeud.enfants.length} question${noeud.enfants.length > 1 ? 's' : ''}`
                : `${noeud.elements.length} à retenir${noeud.enfants.length ? ` · ${noeud.enfants.length} sous-partie${noeud.enfants.length > 1 ? 's' : ''}` : ''}`}
            {versions > 1 ? ` · version ${noeud.historique!.active + 1} sur ${versions}` : ''}
          </span>
        </div>
        <BoutonDiscret libelle={`Modifier « ${noeud.titre} »`} onClick={() => onModifier(noeud.id)}><IconeCrayon /></BoutonDiscret>
      </div>
      {noeud.enfants.map((n) => <BlocEdition key={n.id} noeud={n} niveau={niveau + 1} onModifier={onModifier} />)}
    </div>
  );
}

/** Titre, spécialité et versions du cours entier (« Demande à l'IA pour ce cours »). */
function ModifierCours({ cours, points, quoi, onChanger, occupe }: { cours: Cours; points: Map<string, PointCours>; quoi: string; onChanger: (c: Cours) => void; occupe: boolean }) {
  const [specialite, setSpecialite] = useState(cours.specialite);
  useEffect(() => setSpecialite(cours.specialite), [cours.specialite]);
  const etat: Versionne<EtatCours> = cours.historique ?? premiereVersion({ titre: cours.titre, parties: partiesSeules(cours.parties) });
  const appliquer = (h: Versionne<EtatCours>) => {
    const v = h.versions[h.active].contenu;
    onChanger({ ...cours, titre: v.titre, parties: v.parties, historique: h });
  };
  return (
    <section className="carte modifier-cours">
      <label className="etiquette-president">Matière
        <input
          className="champ-president"
          value={specialite}
          onChange={(e) => setSpecialite(e.target.value)}
          onBlur={() => { const s = specialite.trim(); if (s && s !== cours.specialite) onChanger({ ...cours, specialite: s }); else setSpecialite(cours.specialite); }}
        />
      </label>
      <VersionsBloc
        etat={etat}
        quoi={quoi}
        occupe={occupe}
        onAller={(p) => appliquer(allerA(etat, p))}
        onRegenerer={async (demande) => {
          const r = await regenererCours(cours, demande, points);
          appliquer(ajouterVersion(etat, { titre: r.titre, parties: partiesSeules(r.parties) }, origineDemande(demande)));
        }}
        onSupprimer={() => appliquer(supprimerVersionBloc(etat))}
        onGarder={() => appliquer(garderVersion(etat))}
      />
    </section>
  );
}

/** La feuille d'un bloc : son titre, ses éléments (modifiables un par un), ses versions et sa demande à l'IA. */
function FeuilleBloc({ cours, bloc, points, onChanger, onSupprimer, onFermer }: {
  cours: Cours;
  bloc: Noeud;
  points: Map<string, PointCours>;
  onChanger: (n: Noeud) => void;
  onSupprimer: () => void;
  onFermer: () => void;
}) {
  const [confirmer, setConfirmer] = useState<{ genre: 'element'; id: string } | { genre: 'bloc' } | null>(null);
  const etat: Versionne<Contenu> = bloc.historique ?? premiereVersion(contenuDe(bloc));
  /** Changement fait à la main : il s'applique à la version affichée. */
  const aLaMain = (n: Noeud) => {
    const h = n.historique;
    if (!h) { onChanger(n); return; }
    const versions = h.versions.map((v, i) => (i === h.active ? { ...v, contenu: contenuDe(n) } : v));
    onChanger({ ...n, historique: { ...h, versions } });
  };
  const changerElement = (id: string, patch: Partial<Element>) => aLaMain({ ...bloc, elements: bloc.elements.map((e) => (e.id === id ? { ...e, ...patch } : e)) });
  const fermer = useCallback(() => onFermer(), [onFermer]);
  const nom = bloc.question ? 'question' : cours.sorte === 'exercices' ? 'exercice' : 'partie';
  const cette = bloc.question ? 'cette question' : cours.sorte === 'exercices' ? 'cet exercice' : 'cette partie';
  const versions = (
    <VersionsBloc
      etat={etat}
      quoi={cette}
      onAller={(p) => onChanger(appliquerVersion(bloc, allerA(etat, p)))}
      onRegenerer={async (demande) => onChanger(versionnerBloc(bloc, await regenererBloc(cours, bloc, demande, points), origineDemande(demande)))}
      onSupprimer={() => onChanger(appliquerVersion(bloc, supprimerVersionBloc(etat)))}
      onGarder={() => onChanger(appliquerVersion(bloc, garderVersion(etat)))}
    />
  );
  const boutonSupprimer = <button type="button" className="bouton bouton-secondaire bouton-danger-texte" onClick={() => setConfirmer({ genre: 'bloc' })}><IconeCorbeille /> Supprimer {cette}</button>;
  const titre = bloc.titre || `${nom.charAt(0).toUpperCase()}${nom.slice(1)} sans titre`;
  const sousTitre = `${nom.charAt(0).toUpperCase()}${nom.slice(1)} ${bloc.id} · ${cours.titre}`;
  let corps: ReactNode;
  if (bloc.question) {
    const q = bloc.question;
    const changerQ = (patch: Partial<Question>) => aLaMain({ ...bloc, question: { ...q, ...patch } });
    const cles = new Set(q.points.map((p) => `${p.cours}|${p.element}`));
    const disponibles = [...points.values()].filter((p) => !cles.has(`${p.cours}|${p.element}`));
    corps = (
      <>
        <label className="etiquette-president">Question<ChampDiffere valeur={q.texte} lignes={2} onValider={(t) => changerQ({ texte: t })} /></label>
        {versions}
        <h3 className="titre-president">Points du cours à utiliser ({q.points.length})</h3>
        {q.points.map((p) => (
          <div key={`${p.cours}-${p.element}`} className="element-edition-ligne point-edition">
            <span className="point-edition-texte"><span className={`type-ecole type-ecole-${TYPES.indexOf(p.type)}`}>{p.type}</span> <strong>{p.titre}</strong> <span className="discret petit">· {p.coursTitre}</span></span>
            <button type="button" className="bouton-icone" aria-label={`Retirer le point « ${p.titre} »`} onClick={() => changerQ({ points: q.points.filter((x) => x !== p) })}>✕</button>
          </div>
        ))}
        {disponibles.length > 0
          ? (
            <select className="champ-president" aria-label="Ajouter un point du cours" value="" onChange={(e) => { const p = disponibles[Number(e.target.value)]; if (p) changerQ({ points: [...q.points, p] }); }}>
              <option value="">+ Ajouter un point du cours…</option>
              {disponibles.map((p, i) => <option key={`${p.cours}-${p.element}`} value={i}>{p.titre} — {p.coursTitre}</option>)}
            </select>
          )
          : points.size === 0 && <p className="discret petit">Aucun cours de {cours.specialite} dans le Suivi pour l’instant.</p>}
        <label className="etiquette-president">Réponse<ChampDiffere valeur={q.reponse} lignes={4} onValider={(t) => changerQ({ reponse: t })} /></label>
        <div className="versions-bloc-boutons">{boutonSupprimer}</div>
      </>
    );
  } else if (cours.sorte === 'exercices') {
    corps = (
      <>
        <label className="etiquette-president">Titre de l’exercice<ChampDiffere valeur={bloc.titre} onValider={(t) => aLaMain({ ...bloc, titre: t })} /></label>
        <label className="etiquette-president">Énoncé<ChampDiffere valeur={bloc.enonce ?? ''} lignes={3} onValider={(t) => aLaMain({ ...bloc, enonce: t })} /></label>
        {versions}
        <p className="discret petit">{bloc.enfants.length} question{bloc.enfants.length > 1 ? 's' : ''} : chacune se modifie seule (« Modifier » à côté d’elle).</p>
        <div className="versions-bloc-boutons">
          <button type="button" className="bouton bouton-secondaire" onClick={() => aLaMain({ ...bloc, enfants: [...bloc.enfants, { id: `${bloc.id}.${bloc.enfants.length + 1}`, titre: `Question ${bloc.enfants.length + 1}`, statut: 'a_lire', elements: [], enfants: [], question: { texte: 'Nouvelle question', points: [], reponse: '' } }] })}>+ Ajouter une question</button>
          {boutonSupprimer}
        </div>
      </>
    );
  } else {
    corps = (
      <>
      <label className="etiquette-president">Titre de la partie
        <ChampDiffere valeur={bloc.titre} onValider={(t) => aLaMain({ ...bloc, titre: t })} />
      </label>
      {versions}
      <h3 className="titre-president">À retenir ({bloc.elements.length})</h3>
      {bloc.elements.length === 0 && <p className="discret petit">Rien à retenir directement dans cette partie{bloc.enfants.length ? ' (voir ses sous-parties)' : ''}.</p>}
      {bloc.elements.map((e) => (
        <fieldset key={e.id} className="element-edition" aria-label={e.titre || 'Élément'}>
          <div className="element-edition-ligne">
            <select className="champ-president" aria-label="Type" value={e.type} onChange={(ev) => changerElement(e.id, { type: ev.target.value as TypeElement })}>
              {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            <button type="button" className="bouton-icone" aria-label={`Supprimer « ${e.titre} »`} onClick={() => setConfirmer({ genre: 'element', id: e.id })}><IconeCorbeille /></button>
          </div>
          <label className="etiquette-president">Titre<ChampDiffere valeur={e.titre} onValider={(t) => changerElement(e.id, { titre: t })} /></label>
          <label className="etiquette-president">À retenir<ChampDiffere valeur={e.retenir} lignes={2} onValider={(t) => changerElement(e.id, { retenir: t })} /></label>
          <label className="etiquette-president">Texte d’origine<ChampDiffere valeur={e.origine} lignes={2} onValider={(t) => changerElement(e.id, { origine: t })} /></label>
        </fieldset>
      ))}
      <div className="versions-bloc-boutons">
        <button type="button" className="bouton bouton-secondaire" onClick={() => aLaMain({ ...bloc, elements: [...bloc.elements, { id: nouvelId(), type: 'À retenir', titre: 'Nouvel élément', retenir: '', origine: '' }] })}>+ Ajouter un élément</button>
        <button type="button" className="bouton bouton-secondaire" onClick={() => aLaMain({ ...bloc, enfants: [...bloc.enfants, { id: `${bloc.id}.${bloc.enfants.length + 1}`, titre: 'Nouvelle sous-partie', statut: 'a_lire', elements: [], enfants: [] }] })}>+ Ajouter une sous-partie</button>
        {boutonSupprimer}
      </div>
      </>
    );
  }
  return (
    <FeuilleBas titre={titre} sousTitre={sousTitre} onFermer={fermer}>
      {corps}
      {confirmer && (
        <Confirmation
          titre={confirmer.genre === 'bloc' ? `Supprimer ${cette} ?` : 'Supprimer cet élément ?'}
          texte={confirmer.genre === 'bloc'
            ? `« ${bloc.question ? bloc.question.texte.slice(0, 60) : bloc.titre} »${bloc.enfants.length ? ' et tout ce qu’il contient' : ''} sera supprimé définitivement : on ne pourra pas le récupérer.`
            : 'Il sera supprimé définitivement : on ne pourra pas le récupérer.'}
          bouton="Supprimer"
          genre="danger"
          onConfirmer={() => {
            const c = confirmer;
            setConfirmer(null);
            if (c.genre === 'bloc') onSupprimer();
            else aLaMain({ ...bloc, elements: bloc.elements.filter((x) => x.id !== c.id) });
          }}
          onAnnuler={() => setConfirmer(null)}
        />
      )}
    </FeuilleBas>
  );
}

/** Champ de texte enregistré quand on le quitte (pas à chaque lettre). */
function ChampDiffere({ valeur, onValider, lignes }: { valeur: string; onValider: (v: string) => void; lignes?: number }) {
  const [v, setV] = useState(valeur);
  useEffect(() => setV(valeur), [valeur]);
  const valider = () => { if (v !== valeur) onValider(v.trim()); };
  return lignes
    ? <textarea className="champ-president" rows={lignes} value={v} onChange={(e) => setV(e.target.value)} onBlur={valider} />
    : <input className="champ-president" value={v} onChange={(e) => setV(e.target.value)} onBlur={valider} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}
