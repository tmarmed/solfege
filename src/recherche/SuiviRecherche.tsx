// Recherche de travail — onglet « Suivi » : les offres retenues, chacune avec son tunnel (Offre, CV,
// Candidature, Réponse, Préparation, Résultat). « Continuer » ouvre la fiche sur l'étape en cours.

import { useCallback, useState } from 'react';
import type { PropsEcranHistorique } from '../socle/application';
import { EnteteFenetre, Fenetre } from '../socle/ui/Fenetre';
import { EnteteCarte, ListeHistorique, useListe } from '../socle/ui/Historique';
import { Tunnel } from '../socle/ui/Tunnel';
import { InfosOffre, LienOffre, sousTitreOffre } from './Commun';
import { FicheOffre } from './Fiche';
import { E, ETAPES, estEcartee, etapeDe, statutDe, titreOffre } from './offres';
import type { Offre } from './offres';
import { sourceOffres } from './source';

type Filtre = 'encours' | 'atrier' | 'terminees' | 'ecartees';
const FILTRES: { cle: Filtre; nom: string; garde: (o: Offre) => boolean }[] = [
  { cle: 'encours', nom: 'En cours', garde: (o) => !estEcartee(o) && etapeDe(o) > E.offre && etapeDe(o) < E.resultat },
  { cle: 'atrier', nom: 'À trier', garde: (o) => !estEcartee(o) && etapeDe(o) === E.offre },
  { cle: 'terminees', nom: 'Terminées', garde: (o) => !estEcartee(o) && etapeDe(o) === E.resultat },
  { cle: 'ecartees', nom: 'Écartées', garde: estEcartee },
];

const jamais = () => false;

export function SuiviRecherche({ storage, refreshKey, actif = true }: PropsEcranHistorique) {
  const source = sourceOffres();
  const lire = useCallback(async () => (source ? source.lister() : []), [source]);
  const etat = useListe(lire, refreshKey, actif, jamais);
  const [filtre, setFiltre] = useState<Filtre>('encours');
  const [ouverte, setOuverte] = useState<Offre | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [avis, setAvis] = useState(false);
  const fermer = useCallback(() => {
    if (occupe) { setAvis(true); return; }
    setOuverte(null); setAvis(false);
  }, [occupe]);

  const garde = FILTRES.find((f) => f.cle === filtre)!.garde;
  const visibles = etat.elements?.filter(garde) ?? [];

  return (
    <ListeHistorique
      etat={etat}
      vide={{
        icone: <svg viewBox="0 0 24 24" width="40" height="40" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>,
        titre: source ? 'Aucune offre pour l’instant' : 'Tableau de suivi à relier',
        texte: source ? 'Les offres trouvées par la tâche planifiée apparaissent dans l’onglet « Nouveau », à trier.' : 'Donnez le lien de votre tableau de suivi dans l’onglet « Nouveau ».',
      }}
      entete={
        <div className="parties recherche-filtres" role="tablist" aria-label="Filtrer les offres">
          {FILTRES.map((f) => {
            const n = etat.elements?.filter(f.garde).length ?? 0;
            return <button key={f.cle} type="button" role="tab" aria-selected={filtre === f.cle} className={filtre === f.cle ? 'partie active' : 'partie'} onClick={() => setFiltre(f.cle)}>{f.nom} ({n})</button>;
          })}
        </div>
      }
    >
      {etat.elements && etat.elements.length > 0 && visibles.length === 0 && <p className="discret centre">Aucune offre ici.</p>}
      {visibles.map((o) => {
        const s = statutDe(o);
        const e = etapeDe(o);
        return (
          <article key={o.id} className="carte chanson">
            <EnteteCarte titre={o.poste} sousTitre={sousTitreOffre(o)} statut={s.classe} libelle={s.libelle} />
            {!estEcartee(o) && <Tunnel etapes={ETAPES} atteinte={e} compact libelle={`Avancement : étape ${e + 1} sur ${ETAPES.length}, ${ETAPES[e].nom}`} />}
            <InfosOffre offre={o} avec={o.dateEnvoi ? <span>Envoyée le {o.dateEnvoi}</span> : undefined} />
            <footer className="chanson-actions">
              <LienOffre offre={o} />
              <button type="button" className="bouton" onClick={() => setOuverte(o)}>
                {estEcartee(o) ? 'Ouvrir' : e === E.resultat ? 'Voir' : `Continuer : ${ETAPES[e].nom}`}
              </button>
            </footer>
          </article>
        );
      })}
      {ouverte && source && (
        <Fenetre libelle={titreOffre(ouverte)} onFermer={fermer}>
          <EnteteFenetre titre={titreOffre(ouverte)} avis={avis && occupe ? 'Un travail est en cours : attendez la fin avant de fermer.' : null} onFermer={fermer} />
          <div className="fenetre-corps">
            <FicheOffre storage={storage} source={source} offre={ouverte} onChange={etat.remplacer} onOccupe={setOccupe} />
          </div>
        </Fenetre>
      )}
    </ListeHistorique>
  );
}
