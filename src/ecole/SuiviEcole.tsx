// École — onglet « Suivi », avec les composants de Président : filtre d'avancement (Tous / À lire /
// En cours / Finalisé), puces des spécialités, recherche (texte + types cochés, dans tous les cours),
// une carte par cours. Le rond ou la carte ouvrent le résultat de l'IA (lecture) ; « Modifier » ouvre
// directement la modification. Le bouton « + » mène à l'onglet Nouveau.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PropsEcranHistorique } from '../socle/application';
import { interrompu } from '../socle/navigateur/travaux';
import type { SongRecord, SongStorage } from '../socle/types';
import { useRenommerSupprimer } from '../socle/ui/Actions';
import { EnteteFenetre, Fenetre } from '../socle/ui/Fenetre';
import { ListeHistorique, formatDate, useHistorique } from '../socle/ui/Historique';
import { IconeCorbeille } from '../socle/ui/Icones';
import { BoutonFlottant, CarteSuivi, PetitBouton, Puces, Segments } from '../socle/ui/President';
import { ErreurCopiable } from '../socle/ui/Travail';
import { chargerCours, fichierCours } from './cours';
import { CarteElement, FicheCours } from './FicheCours';
import type { Mode } from './FicheCours';
import { LIBELLE_STATUT, TYPES, chercher, couleurSpecialite } from './modele';
import type { Cours, Statut, Trouve, TypeElement } from './modele';

type Filtre = 'tous' | Statut;
const TOUTES = '__toutes__';
const statutDe = (c: SongRecord): Statut => (Object.keys(LIBELLE_STATUT) as Statut[]).find((s) => LIBELLE_STATUT[s] === c.mesure) ?? 'a_lire';
const enCours = (c: SongRecord) => c.statut === 'analyse' && !interrompu(c);

export function SuiviEcole({ storage, refreshKey, actif = true, onOuvertureFiche, onVoirNouveau }: PropsEcranHistorique) {
  const etat = useHistorique(storage, refreshKey, actif, enCours);
  const [filtre, setFiltre] = useState<Filtre>('tous');
  const [specialite, setSpecialite] = useState(TOUTES);
  const [recherche, setRecherche] = useState(false);
  const [fenetre, setFenetre] = useState<{ id: string; mode: Mode } | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [avis, setAvis] = useState(false);

  const tous = etat.elements ?? [];
  const specialites = [...new Set(tous.map((c) => c.tonalite ?? '').filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  const dansSpecialite = (c: SongRecord) => specialite === TOUTES || c.tonalite === specialite;
  const visibles = tous.filter((c) => dansSpecialite(c) && (filtre === 'tous' || (c.statut === 'termine' && statutDe(c) === filtre)));

  const ouvert = fenetre && tous.find((c) => c.id === fenetre.id);
  const ouvrir = (id: string, mode: Mode) => { onOuvertureFiche?.(id); setFenetre({ id, mode }); };
  const fermer = useCallback(() => {
    if (occupe) { setAvis(true); return; }
    setFenetre(null);
    setAvis(false);
  }, [occupe]);

  return (
    <ListeHistorique
      etat={etat}
      vide={{
        icone: <svg viewBox="0 0 64 64" width="44" height="44" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="4" strokeLinejoin="round"><path d="M4 24 32 12l28 12-28 12z" /><path d="M16 30v12c0 4 8 8 16 8s16-4 16-8V30" /></svg>,
        titre: 'Aucun cours pour l’instant',
        texte: 'Importez un PDF, des photos, un lien ou une saisie libre dans l’onglet « Nouveau » : l’IA le découpera en parties à retenir.',
      }}
      entete={
        <div className="suivi-ecole-filtres">
          <Segments
            libelle="Avancement"
            options={(['tous', 'a_lire', 'en_cours', 'finalise'] as Filtre[]).map((f) => ({ value: f, label: f === 'tous' ? 'Tous' : LIBELLE_STATUT[f] }))}
            value={filtre}
            onChange={setFiltre}
          />
          {specialites.length > 0 && (
            <Puces
              compact
              libelle="Spécialité"
              options={[{ value: TOUTES, label: 'Toutes spécialités' }, ...specialites.map((s) => ({ value: s, label: s, color: couleurSpecialite(s) }))]}
              value={specialite}
              onChange={setSpecialite}
            />
          )}
          <button type="button" className={recherche ? 'bouton' : 'bouton bouton-secondaire'} aria-expanded={recherche} onClick={() => setRecherche(!recherche)}>🔍 Chercher</button>
          {recherche && (
            <Recherche
              storage={storage}
              cours={tous.filter((c) => c.statut === 'termine' && fichierCours(c) && dansSpecialite(c))}
              onOuvrir={(id) => ouvrir(id, 'resultat')}
            />
          )}
        </div>
      }
    >
      {tous.length > 0 && visibles.length === 0 && <p className="discret centre">Aucun cours ici.</p>}
      <div className="liste-suivi">
        {visibles.map((c) => (c.statut === 'termine' && fichierCours(c)
          ? (
            <CarteSuivi
              key={c.id}
              couleur={couleurSpecialite(c.tonalite ?? '')}
              fini={statutDe(c) === 'finalise'}
              onRond={() => ouvrir(c.id, 'resultat')}
              libelleRond={`Voir le résultat de « ${c.titre} »`}
              titre={c.titre}
              infos={<>{c.tonalite} · {LIBELLE_STATUT[statutDe(c)]}{c.instruments.length ? ` · ${c.instruments.join(' · ')}` : ''}</>}
              onOuvrir={() => ouvrir(c.id, 'resultat')}
              actions={<PetitBouton libelle={`Modifier « ${c.titre} »`} onClick={() => ouvrir(c.id, 'modifier')}>Modifier</PetitBouton>}
            />
          )
          : <CarteInachevee key={c.id} storage={storage} element={c} onChange={etat.remplacer} onSupprime={() => etat.retirer(c.id)} />))}
      </div>
      {onVoirNouveau && <BoutonFlottant libelle="Nouveau cours" onClick={onVoirNouveau} />}
      {ouvert && fenetre && (
        <Fenetre libelle={`« ${ouvert.titre} »`} onFermer={fermer}>
          <EnteteFenetre titre="Cours" avis={avis && occupe ? 'Un enregistrement est en cours : attendez la fin avant de fermer.' : null} onFermer={fermer} />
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
