// Balade — onglet « Historique » : la liste des lieux, avec la même fiche que l'onglet Nouveau
// (aperçu à toucher pour explorer, fichiers, Renommer · Refaire · Supprimer).

import { useCallback, useEffect, useRef, useState } from 'react';
import { STATUS_LABEL } from '../socle/types';
import type { SongRecord, SongStorage } from '../socle/types';
import type { PropsEcranHistorique } from '../socle/application';
import { ActionsLieu, ApercuLieu, Avancement, ErreurLieu, FichiersLieu, useVisite } from './Lieu';
import { enCours, fabriquerLieu } from './lieux';
import type { Progression } from './lieux';

const RAFRAICHISSEMENT_MS = 3000;

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** Une création « en cours » qui ne tourne plus sur cet appareil (page rechargée) a été interrompue. */
function interrompu(l: SongRecord): boolean {
  return (l.statut === 'analyse' || l.statut === 'en_attente') && !enCours().includes(l.id);
}

export function HistoriqueBalade({ storage, refreshKey, actif = true }: PropsEcranHistorique) {
  const [lieux, setLieux] = useState<SongRecord[] | null>(null);
  const [chargement, setChargement] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const occupe = useRef(false);
  const visite = useVisite(storage);

  const charger = useCallback(async (discret: boolean) => {
    if (occupe.current) return;
    occupe.current = true;
    if (!discret) setChargement(true);
    try {
      setLieux(await storage.listSongs());
      setErreur(null);
    } catch (e) {
      if (!discret) setErreur(e instanceof Error ? e.message : String(e));
    } finally {
      occupe.current = false;
      if (!discret) setChargement(false);
    }
  }, [storage]);

  useEffect(() => { void charger(refreshKey > 0); }, [charger, refreshKey]);

  const actifs = lieux?.some((l) => l.statut === 'analyse' && !interrompu(l)) ?? false;
  useEffect(() => {
    if (!actifs || !actif) return;
    const m = setInterval(() => void charger(true), RAFRAICHISSEMENT_MS);
    return () => clearInterval(m);
  }, [actifs, actif, charger]);

  const remplacer = (l: SongRecord) => setLieux((liste) => liste?.map((x) => (x.id === l.id ? l : x)) ?? null);

  return (
    <section className="historique">
      <div className="titre-section">
        <h2>Historique</h2>
        <button type="button" className="bouton bouton-secondaire" onClick={() => void charger(false)} disabled={chargement}>
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" className={chargement ? 'tourne' : undefined}>
            <path fill="currentColor" d="M17.65 6.35A7.96 7.96 0 0 0 12 4a8 8 0 1 0 7.73 10h-2.08A6 6 0 1 1 12 6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z" />
          </svg>
          Actualiser
        </button>
      </div>
      {erreur && <p className="message message-erreur" role="alert">{erreur}</p>}
      {lieux === null && !erreur && <p className="discret centre">Chargement de l’historique…</p>}
      {lieux !== null && lieux.length === 0 && (
        <div className="carte vide">
          <svg viewBox="0 0 24 24" width="40" height="40" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M12 2 3 7v10l9 5 9-5V7z" /><path d="M3 7l9 5 9-5" /><path d="M12 12v10" /></svg>
          <p className="vide-titre">Aucun lieu pour l’instant</p>
          <p className="discret">Importez une photo dans l’onglet « Nouveau » : son lieu en 3D apparaîtra ici.</p>
        </div>
      )}
      {lieux?.map((l) => (
        <CarteLieu
          key={l.id}
          storage={storage}
          lieu={l}
          onExplorer={() => visite.ouvrir(l)}
          onChange={remplacer}
          onSupprime={() => setLieux((liste) => liste?.filter((x) => x.id !== l.id) ?? null)}
        />
      ))}
      {visite.fenetre}
    </section>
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
      <header className="chanson-entete">
        <div className="chanson-titres">
          <h3>{lieu.titre}</h3>
          <p className="discret petit">{formatDate(lieu.date)}</p>
        </div>
        <span className={`statut statut-${progression ? 'analyse' : statut}`}>
          {(progression || statut === 'analyse') && <span className="roue" aria-hidden="true" />}
          {progression ? 'Création en cours' : statut === 'analyse' ? 'Création en cours' : STATUS_LABEL[statut]}
        </span>
      </header>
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
