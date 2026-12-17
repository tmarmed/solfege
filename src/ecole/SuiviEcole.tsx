// À l'école — onglet « Suivi », rangé par matière (composant commun du socle, Groupes.tsx) : une carte
// par matière, puis, dans une matière, ses cours et ses séries d'exercices (Tout / Cours / Exercices),
// chacun sur une carte de Président. Filtre d'avancement (Tous / À lire / En cours / Finalisé) et
// recherche (texte + types cochés) en haut. Le rond ou la carte ouvrent le résultat de l'IA (lecture) ;
// « Modifier » ouvre directement la modification. Le bouton « + » mène à l'onglet Nouveau.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PropsEcranHistorique } from '../socle/application';
import { interrompu } from '../socle/navigateur/travaux';
import type { SongRecord, SongStorage } from '../socle/types';
import { useRenommerSupprimer } from '../socle/ui/Actions';
import { EnteteFenetre, Fenetre } from '../socle/ui/Fenetre';
import { ListeHistorique, formatDate, useHistorique } from '../socle/ui/Historique';
import { IconeCorbeille } from '../socle/ui/Icones';
import { EnteteGroupe, ListeGroupes } from '../socle/ui/Groupes';
import type { Groupe } from '../socle/ui/Groupes';
import { BoutonFlottant, CarteSuivi, PetitBouton, Segments, TitreSection } from '../socle/ui/President';
import { ErreurCopiable } from '../socle/ui/Travail';
import { chargerCours, fichierCours, sorteDe } from './cours';
import { CarteElement, FicheCours } from './FicheCours';
import type { Mode } from './FicheCours';
import { LIBELLE_STATUT, SORTES, TYPES, chercher, couleurSpecialite } from './modele';
import type { Cours, Sorte, Statut, Trouve, TypeElement } from './modele';

type Filtre = 'tous' | Statut;
type Vue = 'tout' | Sorte;
const statutDe = (c: SongRecord): Statut => (Object.keys(LIBELLE_STATUT) as Statut[]).find((s) => LIBELLE_STATUT[s] === c.mesure) ?? 'a_lire';
const enCours = (c: SongRecord) => c.statut === 'analyse' && !interrompu(c);
const fini = (c: SongRecord) => c.statut === 'termine' && !!fichierCours(c);
const matiereDe = (c: SongRecord) => c.tonalite?.trim() || 'Autre';
/** « 2/4 parties finalisées » → 0,5 (lu dans la ligne du Suivi, sans ouvrir le document). */
function partDe(c: SongRecord): number {
  const m = /(\d+)\/(\d+)/.exec(c.instruments.join(' '));
  return m && Number(m[2]) ? Number(m[1]) / Number(m[2]) : statutDe(c) === 'finalise' ? 1 : 0;
}

export function SuiviEcole({ storage, refreshKey, actif = true, onOuvertureFiche, onVoirNouveau }: PropsEcranHistorique) {
  const etat = useHistorique(storage, refreshKey, actif, enCours);
  const [filtre, setFiltre] = useState<Filtre>('tous');
  const [matiere, setMatiere] = useState<string | null>(null);
  const [vue, setVue] = useState<Vue>('tout');
  const [recherche, setRecherche] = useState(false);
  const [fenetre, setFenetre] = useState<{ id: string; mode: Mode } | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [avis, setAvis] = useState(false);

  const tous = etat.elements ?? [];
  const garde = (c: SongRecord) => fini(c) && (filtre === 'tous' || statutDe(c) === filtre);
  const inacheves = tous.filter((c) => !fini(c));
  const matieres = [...new Set(tous.filter(fini).map(matiereDe))].sort((a, b) => a.localeCompare(b, 'fr'));
  const groupes: Groupe[] = matieres
    .map((m) => {
      const docs = tous.filter((c) => matiereDe(c) === m && garde(c));
      const lignes = SORTES.map((so) => {
        const n = docs.filter((c) => sorteDe(c) === so.id).length;
        return n ? `${so.icone} ${n} ${so.id === 'cours' ? 'cours' : n > 1 ? 'séries d’exercices' : 'série d’exercices'}` : '';
      }).filter(Boolean);
      const tousDocs = tous.filter((c) => matiereDe(c) === m && fini(c));
      return { cle: m, nom: m, couleur: couleurSpecialite(m), lignes, part: tousDocs.length ? tousDocs.reduce((t, c) => t + partDe(c), 0) / tousDocs.length : 0, n: docs.length };
    })
    .filter((g) => g.n > 0);
  const dansMatiere = matiere ? tous.filter((c) => matiereDe(c) === matiere && garde(c)) : [];

  const ouvert = fenetre && tous.find((c) => c.id === fenetre.id);
  const ouvrir = (id: string, mode: Mode) => { onOuvertureFiche?.(id); setFenetre({ id, mode }); };
  const fermer = useCallback(() => {
    if (occupe) { setAvis(true); return; }
    setFenetre(null);
    setAvis(false);
  }, [occupe]);

  const carte = (c: SongRecord) => {
    const so = SORTES.find((x) => x.id === sorteDe(c))!;
    return (
      <CarteSuivi
        key={c.id}
        couleur={couleurSpecialite(matiereDe(c))}
        fini={statutDe(c) === 'finalise'}
        onRond={() => ouvrir(c.id, 'resultat')}
        libelleRond={`Voir le résultat de « ${c.titre} »`}
        titre={<>{so.icone} {c.titre}</>}
        infos={<>{LIBELLE_STATUT[statutDe(c)]}{c.instruments.length ? ` · ${c.instruments.join(' · ')}` : ''}</>}
        onOuvrir={() => ouvrir(c.id, 'resultat')}
        actions={<PetitBouton libelle={`Modifier « ${c.titre} »`} onClick={() => ouvrir(c.id, 'modifier')}>Modifier</PetitBouton>}
      />
    );
  };

  return (
    <ListeHistorique
      etat={etat}
      vide={{
        icone: <svg viewBox="0 0 64 64" width="44" height="44" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="4" strokeLinejoin="round"><path d="M4 24 32 12l28 12-28 12z" /><path d="M16 30v12c0 4 8 8 16 8s16-4 16-8V30" /></svg>,
        titre: 'Rien pour l’instant',
        texte: 'Importez un cours ou des exercices (PDF, photos, lien ou saisie libre) dans l’onglet « Nouveau » : ils seront rangés ici par matière.',
      }}
      entete={
        <div className="suivi-ecole-filtres">
          <Segments
            libelle="Avancement"
            options={(['tous', 'a_lire', 'en_cours', 'finalise'] as Filtre[]).map((f) => ({ value: f, label: f === 'tous' ? 'Tous' : LIBELLE_STATUT[f] }))}
            value={filtre}
            onChange={setFiltre}
          />
          <button type="button" className={recherche ? 'bouton' : 'bouton bouton-secondaire'} aria-expanded={recherche} onClick={() => setRecherche(!recherche)}>🔍 Chercher</button>
          {recherche && (
            <Recherche
              storage={storage}
              cours={tous.filter((c) => fini(c) && sorteDe(c) === 'cours' && (!matiere || matiereDe(c) === matiere))}
              onOuvrir={(id) => ouvrir(id, 'resultat')}
            />
          )}
        </div>
      }
    >
      {inacheves.length > 0 && (
        <div className="liste-suivi">
          {inacheves.map((c) => <CarteInachevee key={c.id} storage={storage} element={c} onChange={etat.remplacer} onSupprime={() => etat.retirer(c.id)} />)}
        </div>
      )}
      {matiere === null ? (
        <>
          {tous.length > 0 && groupes.length === 0 && <p className="discret centre">Rien ici.</p>}
          {groupes.length > 0 && <ListeGroupes titre="Mes matières" nomGroupe="Matière" groupes={groupes} onOuvrir={(m) => { setMatiere(m); setVue('tout'); }} />}
        </>
      ) : (
        <>
          <EnteteGroupe nom={matiere} couleur={couleurSpecialite(matiere)} libelleRetour="Toutes les matières" onRetour={() => setMatiere(null)} />
          <Segments
            libelle="Sorte"
            options={[{ value: 'tout' as Vue, label: 'Tout' }, ...SORTES.map((so) => ({ value: so.id as Vue, label: so.id === 'cours' ? 'Cours' : 'Exercices' }))]}
            value={vue}
            onChange={setVue}
          />
          {SORTES.filter((so) => vue === 'tout' || vue === so.id).map((so) => {
            const liste = dansMatiere.filter((c) => sorteDe(c) === so.id);
            return (
              <section key={so.id} className="groupe-sorte" aria-label={so.pluriel}>
                <TitreSection>{so.pluriel} ({liste.length})</TitreSection>
                {liste.length === 0
                  ? <p className="discret petit">{so.id === 'cours' ? 'Aucun cours ici.' : 'Aucune série d’exercices ici.'}</p>
                  : <div className="liste-suivi">{liste.map(carte)}</div>}
              </section>
            );
          })}
        </>
      )}
      {onVoirNouveau && <BoutonFlottant libelle="Nouveau document" onClick={onVoirNouveau} />}
      {ouvert && fenetre && (
        <Fenetre libelle={`« ${ouvert.titre} »`} onFermer={fermer}>
          <EnteteFenetre titre={sorteDe(ouvert) === 'exercices' ? 'Exercices' : 'Cours'} avis={avis && occupe ? 'Un enregistrement est en cours : attendez la fin avant de fermer.' : null} onFermer={fermer} />
          <div className="fenetre-corps">
            <section className="nouveau">
              <FicheCours
                key={ouvert.id}
                storage={storage}
                element={ouvert}
                modeInitial={fenetre.mode}
                onChange={etat.remplacer}
                onSupprime={() => { setFenetre(null); etat.retirer(ouvert.id); }}
                onOccupe={setOccupe}
              />
            </section>
          </div>
        </Fenetre>
      )}
    </ListeHistorique>
  );
}

/** Un cours dont le découpage tourne encore, ou a échoué : son état, et « Supprimer ». */
function CarteInachevee({ storage, element, onChange, onSupprime }: { storage: SongStorage; element: SongRecord; onChange: (e: SongRecord) => void; onSupprime: () => void }) {
  const actions = useRenommerSupprimer({ storage, element, mots: { nom: 'Nom du cours', le: 'le cours', ce: 'ce cours' }, onChange, onSupprime });
  const tourne = enCours(element);
  const texte = element.statut === 'erreur'
    ? element.erreur || 'Le découpage a échoué.'
    : tourne ? '' : 'Le découpage a été interrompu (page fermée ou rechargée). Supprimez ce cours et recommencez depuis l’onglet « Nouveau ».';
  return (
    <CarteSuivi
      couleur="var(--discret)"
      titre={element.titre}
      infos={tourne ? <><span className="roue" aria-hidden="true" /> {element.etape || 'Découpage en cours'}</> : formatDate(element.date)}
      actions={!tourne ? <PetitBouton libelle={`Supprimer « ${element.titre} »`} onClick={actions.supprimer}><IconeCorbeille /></PetitBouton> : undefined}
    >
      {texte && <div className="carte-suivi-suite"><ErreurCopiable texte={texte} /></div>}
      {actions.erreur && <p className="message message-erreur">{actions.erreur}</p>}
      {actions.fenetres}
    </CarteSuivi>
  );
}

/** Recherche dans tous les cours affichés : texte, et types cochés (aucun coché = tous les types). */
function Recherche({ storage, cours, onOuvrir }: { storage: SongStorage; cours: SongRecord[]; onOuvrir: (id: string) => void }) {
  const [texte, setTexte] = useState('');
  const [types, setTypes] = useState<TypeElement[]>([]);
  const [charges, setCharges] = useState<Map<string, Cours>>(new Map());
  const [erreur, setErreur] = useState<string | null>(null);
  const demandes = useRef(new Set<string>());

  // Chaque cours est lu une fois (gardé tant que son fichier ne change pas).
  const cle = (c: SongRecord) => `${c.id}|${fichierCours(c)?.fileId ?? ''}`;
  useEffect(() => {
    for (const c of cours) {
      const k = cle(c);
      if (demandes.current.has(k)) continue;
      demandes.current.add(k);
      void chargerCours(storage, c).then(
        (x) => setCharges((m) => new Map(m).set(k, x)),
        (e) => setErreur(`« ${c.titre} » n’a pas pu être lu : ${e instanceof Error ? e.message : String(e)}`),
      );
    }
  });
  const prets = cours.filter((c) => charges.has(cle(c)));
  const actif = texte.trim() !== '' || types.length > 0;
  const resultats: { c: SongRecord; t: Trouve }[] = actif ? prets.flatMap((c) => chercher(charges.get(cle(c))!, texte, types).map((t) => ({ c, t }))) : [];

  return (
    <section className="carte recherche-ecole" aria-label="Chercher dans les cours">
      <input className="champ-president" type="search" placeholder="Chercher un mot, une formule…" aria-label="Texte cherché" value={texte} onChange={(e) => setTexte(e.target.value)} />
      <fieldset className="types-ecole">
        <legend className="etiquette-president">Types</legend>
        {TYPES.map((t) => (
          <label key={t} className="type-coche">
            <input type="checkbox" checked={types.includes(t)} onChange={(e) => setTypes(e.target.checked ? [...types, t] : types.filter((x) => x !== t))} />
            {t}
          </label>
        ))}
      </fieldset>
      {erreur && <p className="message message-erreur">{erreur}</p>}
      {prets.length < cours.length && <p className="discret petit"><span className="roue" aria-hidden="true" /> Lecture des cours ({prets.length} sur {cours.length})…</p>}
      {actif && <p className="discret petit" role="status">{resultats.length} résultat{resultats.length > 1 ? 's' : ''}</p>}
      {resultats.slice(0, 100).map(({ c, t }) => (
        <div key={`${c.id}-${t.bloc.id}-${t.element.id}`} className="resultat-ecole">
          <CarteElement element={t.element} chemin={[c.titre, ...t.chemin]} />
          <button type="button" className="lien" onClick={() => onOuvrir(c.id)}>Ouvrir le cours</button>
        </div>
      ))}
    </section>
  );
}
