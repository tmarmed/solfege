// À retenir — onglet « Historique » : la liste des cours. « Modifier » ouvre la fiche du cours dans
// sa fenêtre (la même fiche que dans l'onglet Nouveau) ; « Ajouter un exercice » l'ouvre sur l'ajout.

import { useCallback, useState } from 'react';
import type { PropsEcranHistorique } from '../socle/application';
import { interrompu } from '../socle/navigateur/travaux';
import { STATUS_LABEL } from '../socle/types';
import type { SongRecord, SongStorage } from '../socle/types';
import { BoutonRefaire, useRenommerSupprimer } from '../socle/ui/Actions';
import { EnteteFenetre, Fenetre } from '../socle/ui/Fenetre';
import { InfosMorceau, Libelle } from '../socle/ui/Fichiers';
import { EnteteCarte, ListeHistorique, formatDate, useHistorique } from '../socle/ui/Historique';
import { IconeCorbeille, IconeCrayon } from '../socle/ui/Icones';
import { Avancement, ErreurCopiable } from '../socle/ui/Travail';
import type { Progression } from '../socle/ui/Travail';
import { Resultats } from '../socle/ui/Resultats';
import { exercicesDe, photosDe, relancerCours } from './cours';
import { FicheCours } from './Fiche';
import type { Vue } from './Fiche';

export function HistoriqueARetenir({ storage, refreshKey, actif = true, onOuvertureFiche }: PropsEcranHistorique) {
  const etat = useHistorique(storage, refreshKey, actif, (c) => c.statut === 'analyse' && !interrompu(c));
  const [fenetre, setFenetre] = useState<{ id: string; vue?: Vue } | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [avis, setAvis] = useState(false);
  const ouvert = fenetre && etat.elements?.find((c) => c.id === fenetre.id);
  const fermer = useCallback(() => {
    if (occupe) { setAvis(true); return; }
    setFenetre(null);
    setAvis(false);
  }, [occupe]);
  return (
    <ListeHistorique
      etat={etat}
      vide={{
        icone: <svg viewBox="0 0 24 24" width="40" height="40" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M6 3h12v18l-6-4.5L6 21z" /></svg>,
        titre: 'Aucun cours pour l’instant',
        texte: 'Photographiez un cours dans l’onglet « Nouveau » : sa fiche de points à retenir apparaîtra ici.',
      }}
    >
      {etat.elements?.map((c) => (
        <CarteCours
          key={c.id}
          storage={storage}
          cours={c}
          onOuvrir={(vue) => { onOuvertureFiche?.(c.id); setFenetre({ id: c.id, vue }); }}
          onChange={etat.remplacer}
          onSupprime={() => etat.retirer(c.id)}
        />
      ))}
      {ouvert && fenetre && (
        <Fenetre libelle={`Modifier « ${ouvert.titre} »`} onFermer={fermer}>
          <EnteteFenetre titre="Fiche du cours" avis={avis && occupe ? 'Une lecture est en cours : attendez la fin avant de fermer, sinon elle serait perdue.' : null} onFermer={fermer} />
          <div className="fenetre-corps">
            <section className="nouveau">
              <FicheCours
                storage={storage}
                key={`${ouvert.id}-${fenetre.vue?.genre ?? 'fiche'}`}
                cours={ouvert}
                vueInitiale={fenetre.vue}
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

function CarteCours({ storage, cours, onOuvrir, onChange, onSupprime }: {
  storage: SongStorage;
  cours: SongRecord;
  /** Ouvre la fiche du cours dans sa fenêtre, sur la vue demandée (la fiche, un exercice, l'ajout d'un exercice). */
  onOuvrir: (vue?: Vue) => void;
  onChange: (c: SongRecord) => void;
  onSupprime: () => void;
}) {
  const [progression, setProgression] = useState<Progression | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const actions = useRenommerSupprimer({ storage, element: cours, mots: { nom: 'cours', le: 'le cours', ce: 'ce cours' }, onChange, onSupprime });
  const coupe = interrompu(cours);
  const statut = coupe ? 'erreur' : cours.statut;
  const pret = cours.statut === 'termine';
  const enCours = !!progression || statut === 'analyse';

  const relancer = async () => {
    setErreur(null);
    setProgression({ fraction: 0, message: 'Préparation' });
    try {
      onChange((await relancerCours(storage, cours, setProgression)).cours);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : String(e));
      const relu = (await storage.listSongs().catch(() => [] as SongRecord[])).find((c) => c.id === cours.id);
      if (relu) onChange(relu);
    } finally {
      setProgression(null);
    }
  };

  return (
    <article className="carte chanson">
      <EnteteCarte
        titre={cours.titre}
        sousTitre={formatDate(cours.date)}
        statut={progression ? 'analyse' : statut}
        libelle={enCours ? 'Lecture en cours' : STATUS_LABEL[statut]}
        roue={enCours}
      />
      {progression ? (
        <Avancement {...progression} defaut="Lecture en cours" />
      ) : (
        <>
          {statut === 'analyse' && cours.etape && <p className="etape">{cours.etape}</p>}
          {pret && <InfosMorceau elements={cours.instruments} instruments={[]} />}
          {pret && (
            <Resultats
              pour={cours.titre}
              sorties={[
                { cle: 'fiche', libelle: 'Fiche du cours', action: 'voir', onOuvrir: () => onOuvrir() },
                ...exercicesDe(cours).map((n) => ({ cle: `E${n}`, libelle: `Exercice ${n}`, action: 'voir' as const, onOuvrir: () => onOuvrir({ genre: 'exercice', id: `E${n}` }) })),
              ]}
            />
          )}
          {statut === 'erreur' && (
            <ErreurCopiable
              texte={erreur ?? (coupe ? 'La lecture a été interrompue (page fermée ou rechargée pendant le travail).' : cours.erreur || 'La lecture du cours a échoué.')}
              onRelancer={() => void relancer()}
            />
          )}
          {actions.erreur && <p className="message message-erreur" role="alert">{actions.erreur}</p>}
        </>
      )}
      <footer className="chanson-actions">
        <button type="button" className="bouton bouton-secondaire" onClick={() => onOuvrir()} disabled={!pret || enCours || actions.occupe}>
          <IconeCrayon /><Libelle long="Modifier" court="Modifier" />
        </button>
        <button type="button" className="bouton bouton-secondaire" onClick={() => onOuvrir({ genre: 'ajout' })} disabled={!pret || enCours || actions.occupe}>
          <Libelle long="Ajouter un exercice" court="Exercice" />
        </button>
        <BoutonRefaire
          libelle="Refaire la fiche"
          onRefaire={() => void relancer()}
          disabled={enCours || actions.occupe || !photosDe(cours).length}
          avertissement={{ titre: 'Refaire la fiche ?', texte: 'Les photos du cours et des exercices, déjà enregistrées, sont relues : les points à retenir et les liens avec les questions sont refaits. Les corrections faites à la main sont remplacées.' }}
        />
        <button type="button" className="bouton bouton-secondaire bouton-danger-texte" onClick={actions.supprimer} disabled={enCours || actions.occupe} aria-label="Supprimer le cours">
          <IconeCorbeille /><Libelle long="Supprimer" court="Supprimer" />
        </button>
      </footer>
      {actions.fenetres}
    </article>
  );
}
