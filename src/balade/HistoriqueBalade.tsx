// Balade — onglet « Historique » : la liste des lieux, avec la même fiche que l'onglet Nouveau
// (aperçu à toucher pour explorer, fichiers, Renommer · Refaire · Supprimer).

import { useState } from 'react';
import { STATUS_LABEL } from '../socle/types';
import type { SongRecord, SongStorage } from '../socle/types';
import type { PropsEcranHistorique } from '../socle/application';
import { EnteteCarte, ListeHistorique, formatDate, useHistorique } from '../socle/ui/Historique';
import { ActionsLieu, ApercuLieu, Avancement, ErreurLieu, FichiersLieu, useVisite } from './Lieu';
import { enCours, fabriquerLieu } from './lieux';
import type { Progression } from './lieux';

/** Une création « en cours » qui ne tourne plus sur cet appareil (page rechargée) a été interrompue. */
function interrompu(l: SongRecord): boolean {
  return (l.statut === 'analyse' || l.statut === 'en_attente') && !enCours().includes(l.id);
}

export function HistoriqueBalade({ storage, refreshKey, actif = true }: PropsEcranHistorique) {
  const etat = useHistorique(storage, refreshKey, actif, (l) => l.statut === 'analyse' && !interrompu(l));
  const visite = useVisite(storage);
  return (
    <ListeHistorique
      etat={etat}
      vide={{
        icone: <svg viewBox="0 0 24 24" width="40" height="40" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M12 2 3 7v10l9 5 9-5V7z" /><path d="M3 7l9 5 9-5" /><path d="M12 12v10" /></svg>,
        titre: 'Aucun lieu pour l’instant',
        texte: 'Importez une photo dans l’onglet « Nouveau » : son lieu en 3D apparaîtra ici.',
      }}
    >
      {etat.elements?.map((l) => (
        <CarteLieu key={l.id} storage={storage} lieu={l} onExplorer={() => visite.ouvrir(l)} onChange={etat.remplacer} onSupprime={() => etat.retirer(l.id)} />
      ))}
      {visite.fenetre}
    </ListeHistorique>
  );
}

function CarteLieu({ storage, lieu, onExplorer, onChange, onSupprime }: {
  storage: SongStorage;
  lieu: SongRecord;
  onExplorer: () => void;
  onChange: (l: SongRecord) => void;
  onSupprime: () => void;
}) {
  const [progression, setProgression] = useState<Progression | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const coupe = interrompu(lieu);
  const statut = coupe ? 'erreur' : lieu.statut;
  const enErreur = statut === 'erreur';
  const pret = lieu.statut === 'termine';

  const refaire = async () => {
    setErreur(null);
    setProgression({ fraction: 0, message: 'Préparation' });
    try {
      const r = await fabriquerLieu(storage, { lieu }, setProgression);
      onChange(r.lieu);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : String(e));
      const relu = (await storage.listSongs().catch(() => [] as SongRecord[])).find((l) => l.id === lieu.id);
      if (relu) onChange(relu);
    } finally {
      setProgression(null);
    }
  };

  return (
    <article className="carte chanson">
      <EnteteCarte
        titre={lieu.titre}
        sousTitre={formatDate(lieu.date)}
        statut={progression ? 'analyse' : statut}
        libelle={progression || statut === 'analyse' ? 'Création en cours' : STATUS_LABEL[statut]}
        roue={!!progression || statut === 'analyse'}
      />
      {progression ? (
        <Avancement {...progression} />
      ) : (
        <>
          {statut === 'analyse' && lieu.etape && <p className="etape">{lieu.etape}</p>}
          <ApercuLieu storage={storage} lieu={lieu} onExplorer={pret ? onExplorer : undefined} />
          {enErreur && (
            <ErreurLieu
              texte={erreur ?? (coupe ? 'La création a été interrompue (page fermée ou rechargée pendant le calcul).' : lieu.erreur || 'La création du lieu a échoué.')}
              onRelancer={() => void refaire()}
            />
          )}
          {pret && <FichiersLieu storage={storage} lieu={lieu} onExplorer={onExplorer} onErreur={setErreur} />}
          {erreur && !enErreur && <p className="message message-erreur" role="alert">{erreur}</p>}
        </>
      )}
      <ActionsLieu storage={storage} lieu={lieu} occupe={!!progression || statut === 'analyse'} onRefaire={() => void refaire()} onChange={onChange} onSupprime={onSupprime} />
    </article>
  );
}
