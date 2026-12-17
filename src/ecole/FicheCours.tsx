// École — la fiche d'un cours, la même dans l'onglet Nouveau (juste après le découpage) et dans le Suivi :
// « Résultat » (lecture : parties, sous-parties…, ce qu'il faut retenir, texte d'origine, avancement par
// partie) et « Modifier » (titre, spécialité, chaque bloc modifiable seul, avec sa demande à l'IA et ses
// versions « Version X sur N » — le composant commun du socle —, et le cours entier de même).

import { useCallback, useEffect, useRef, useState } from 'react';
import type { SongRecord, SongStorage } from '../socle/types';
import { useRenommerSupprimer } from '../socle/ui/Actions';
import { Confirmation } from '../socle/ui/Confirmation';
import { IconeCorbeille, IconeCrayon } from '../socle/ui/Icones';
import { FeuilleBas, PetitBouton, Segments } from '../socle/ui/President';
import { ErreurCopiable } from '../socle/ui/Travail';
import { VersionsBloc } from '../socle/ui/VersionsBloc';
import { ajouterVersion, allerA, garderVersion, premiereVersion, supprimerVersionBloc } from '../socle/versionsBloc';
import type { Versionne } from '../socle/versionsBloc';
import { chargerCours, enregistrerCours } from './cours';
import { regenererBloc, regenererCours } from './ia';
import { LIBELLE_STATUT, STATUT_SUIVANT, TYPES, appliquerVersion, contenuDe, couleurSpecialite, nombreElements, remplacerBloc, renumeroterParties, statutCours, trouver, versionnerBloc } from './modele';
import type { Contenu, Cours, Element, Noeud, Statut, TypeElement } from './modele';

export type Mode = 'resultat' | 'modifier';
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const origineDemande = (demande: string) => (demande ? `demande : « ${demande.length > 60 ? `${demande.slice(0, 57)}…` : demande} »` : 'refait par l’IA');
const SOURCE: Record<Cours['source']['genre'], string> = { fichiers: 'Document', lien: 'Lien', saisie: 'Saisie libre' };
let compteur = 0;
const nouvelId = () => `m${Date.now().toString(36)}${++compteur}`;

/** Les parties sans leurs versions (ce que garde une version du cours entier). */
const partiesSeules = (parties: Noeud[]): Noeud[] => contenuDe({ titre: '', elements: [], enfants: parties }).enfants;
type EtatCours = { titre: string; parties: Noeud[] };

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
        setErreur(`Le cours n’a pas pu être enregistré : ${message(e)}`);
      }
    });
    file.current = travail;
    void travail.finally(() => { if (file.current === travail) setEnregistrement(false); });
  }, [storage, onChange]);

  const actions = useRenommerSupprimer({
    storage,
    element,
    mots: { nom: 'Nom du cours', le: 'le cours', ce: 'ce cours' },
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
  if (!cours) return <p className="discret centre">Ouverture du cours…</p>;

  const changerBloc = (id: string, f: (n: Noeud) => Noeud) => changer({ ...cours, parties: remplacerBloc(cours.parties, id, f) });
  const bloc = blocOuvert ? trouver(cours.parties, blocOuvert) : undefined;
  const avancement = statutCours(cours.parties);

  return (
    <div className="fiche-ecole">
      <header className="fiche-ecole-tete">
        <span className="pastille-specialite" style={{ background: couleurSpecialite(cours.specialite) }}>{cours.specialite}</span>
        <h2 className="fiche-ecole-titre">{cours.titre}</h2>
        <p className="discret petit">
          {LIBELLE_STATUT[avancement]} · {cours.parties.length} partie{cours.parties.length > 1 ? 's' : ''} · {nombreElements(cours.parties)} à retenir
          {' · '}{SOURCE[cours.source.genre]}{cours.ia ? ` · découpé par ${cours.ia}` : ''}
        </p>
      </header>
      <Segments
        libelle="Affichage du cours"
        options={[{ value: 'resultat', label: 'Résultat' }, { value: 'modifier', label: 'Modifier' }]}
        value={mode}
        onChange={setMode}
      />
      {erreur && <p className="message message-erreur" role="alert">{erreur}</p>}
      {actions.erreur && <p className="message message-erreur" role="alert">{actions.erreur}</p>}
      {mode === 'resultat' ? (
        <div className="arbre-ecole">
          {cours.parties.map((p) => (
            <BlocLecture key={p.id} noeud={p} niveau={0} onStatut={(id, s) => changerBloc(id, (n) => ({ ...n, statut: s }))} />
          ))}
        </div>
      ) : (
        <>
          <ModifierCours cours={cours} onChanger={changer} occupe={actions.occupe} />
          <div className="arbre-ecole">
            {cours.parties.map((p) => (
              <BlocEdition key={p.id} noeud={p} niveau={0} onModifier={setBlocOuvert} />
            ))}
          </div>
          <button
            type="button"
            className="bouton bouton-secondaire"
            onClick={() => { const parties = renumeroterParties([...cours.parties, { id: '', titre: 'Nouvelle partie', statut: 'a_lire', elements: [], enfants: [] }]); changer({ ...cours, parties }); setBlocOuvert(parties[parties.length - 1].id); }}
          >
            + Ajouter une partie
          </button>
          <footer className="chanson-actions">
            <button type="button" className="bouton bouton-secondaire" onClick={actions.renommer} disabled={actions.occupe}><IconeCrayon /> Renommer</button>
            <button type="button" className="bouton bouton-secondaire bouton-danger-texte" onClick={actions.supprimer} disabled={actions.occupe}><IconeCorbeille /> Supprimer le cours</button>
          </footer>
        </>
      )}
      {enregistrement && <p className="discret petit centre"><span className="roue" aria-hidden="true" /> Enregistrement…</p>}
      {bloc && (
        <FeuilleBloc
          key={bloc.id}
          cours={cours}
          bloc={bloc}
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
function BlocLecture({ noeud, niveau, onStatut }: { noeud: Noeud; niveau: number; onStatut: (id: string, s: Statut) => void }) {
  const Titre = niveau === 0 ? 'h3' : 'h4';
  return (
    <section className={`bloc-ecole bloc-ecole-${Math.min(niveau, 3)}`} aria-label={`${noeud.id}. ${noeud.titre}`}>
      <div className="bloc-ecole-tete">
        <Titre className="bloc-ecole-titre"><span className="bloc-ecole-numero">{noeud.id}</span> {noeud.titre}</Titre>
        <button
          type="button"
          className={`statut-ecole statut-ecole-${noeud.statut}`}
          aria-label={`Avancement de « ${noeud.titre} » : ${LIBELLE_STATUT[noeud.statut]}. Toucher pour passer à « ${LIBELLE_STATUT[STATUT_SUIVANT[noeud.statut]]} »`}
          onClick={() => onStatut(noeud.id, STATUT_SUIVANT[noeud.statut])}
        >
          {noeud.statut === 'finalise' ? '✓ ' : ''}{LIBELLE_STATUT[noeud.statut]}
        </button>
      </div>
      {noeud.elements.map((e) => <CarteElement key={e.id} element={e} />)}
      {noeud.enfants.map((n) => <BlocLecture key={n.id} noeud={n} niveau={niveau + 1} onStatut={onStatut} />)}
    </section>
  );
}

/** Un élément à retenir : son type, son titre, ce qu'il faut retenir, et le texte d'origine (replié). */
export function CarteElement({ element: e, chemin }: { element: Element; chemin?: string[] }) {
  return (
    <article className="element-ecole">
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
    </article>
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
            {noeud.elements.length} à retenir{noeud.enfants.length ? ` · ${noeud.enfants.length} sous-partie${noeud.enfants.length > 1 ? 's' : ''}` : ''}
            {versions > 1 ? ` · version ${noeud.historique!.active + 1} sur ${versions}` : ''}
          </span>
        </div>
        <PetitBouton libelle={`Modifier « ${noeud.titre} »`} onClick={() => onModifier(noeud.id)}>Modifier</PetitBouton>
      </div>
      {noeud.enfants.map((n) => <BlocEdition key={n.id} noeud={n} niveau={niveau + 1} onModifier={onModifier} />)}
    </div>
  );
}

/** Titre, spécialité et versions du cours entier (« Demande à l'IA pour ce cours »). */
function ModifierCours({ cours, onChanger, occupe }: { cours: Cours; onChanger: (c: Cours) => void; occupe: boolean }) {
  const [specialite, setSpecialite] = useState(cours.specialite);
  useEffect(() => setSpecialite(cours.specialite), [cours.specialite]);
  const etat: Versionne<EtatCours> = cours.historique ?? premiereVersion({ titre: cours.titre, parties: partiesSeules(cours.parties) });
  const appliquer = (h: Versionne<EtatCours>) => {
    const v = h.versions[h.active].contenu;
    onChanger({ ...cours, titre: v.titre, parties: v.parties, historique: h });
  };
  return (
    <section className="carte modifier-cours">
      <label className="etiquette-president">Spécialité
        <input
          className="champ-president"
          value={specialite}
          onChange={(e) => setSpecialite(e.target.value)}
          onBlur={() => { const s = specialite.trim(); if (s && s !== cours.specialite) onChanger({ ...cours, specialite: s }); else setSpecialite(cours.specialite); }}
        />
      </label>
      <VersionsBloc
        etat={etat}
        quoi="ce cours"
        occupe={occupe}
        onAller={(p) => appliquer(allerA(etat, p))}
        onRegenerer={async (demande) => {
          const r = await regenererCours(cours, demande);
          appliquer(ajouterVersion(etat, { titre: r.titre, parties: partiesSeules(r.parties) }, origineDemande(demande)));
        }}
        onSupprimer={() => appliquer(supprimerVersionBloc(etat))}
        onGarder={() => appliquer(garderVersion(etat))}
      />
    </section>
  );
}

/** La feuille d'un bloc : son titre, ses éléments (modifiables un par un), ses versions et sa demande à l'IA. */
function FeuilleBloc({ cours, bloc, onChanger, onSupprimer, onFermer }: {
  cours: Cours;
  bloc: Noeud;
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
  return (
    <FeuilleBas titre={bloc.titre || 'Partie sans titre'} sousTitre={`Partie ${bloc.id} · ${cours.titre}`} onFermer={fermer}>
      <label className="etiquette-president">Titre de la partie
        <ChampDiffere valeur={bloc.titre} onValider={(t) => aLaMain({ ...bloc, titre: t })} />
      </label>
      <VersionsBloc
        etat={etat}
        quoi="cette partie"
        onAller={(p) => onChanger(appliquerVersion(bloc, allerA(etat, p)))}
        onRegenerer={async (demande) => onChanger(versionnerBloc(bloc, await regenererBloc(cours, bloc, demande), origineDemande(demande)))}
        onSupprimer={() => onChanger(appliquerVersion(bloc, supprimerVersionBloc(etat)))}
        onGarder={() => onChanger(appliquerVersion(bloc, garderVersion(etat)))}
      />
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
        <button type="button" className="bouton bouton-secondaire bouton-danger-texte" onClick={() => setConfirmer({ genre: 'bloc' })}><IconeCorbeille /> Supprimer cette partie</button>
      </div>
      {confirmer && (
        <Confirmation
          titre={confirmer.genre === 'bloc' ? 'Supprimer cette partie ?' : 'Supprimer cet élément ?'}
          texte={confirmer.genre === 'bloc'
            ? `« ${bloc.titre} »${bloc.enfants.length ? ', ses sous-parties' : ''} et tout ce qu’elle contient seront supprimés définitivement : on ne pourra pas les récupérer.`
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
