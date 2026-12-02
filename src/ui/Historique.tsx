// Onglet « Historique » : liste des chansons analysées, avec leurs partitions.

import { useCallback, useEffect, useRef, useState } from 'react';
import { STATUS_LABEL } from '../types';
import type { SongRecord, SongStorage } from '../types';
import { derniereVersion, fichiersDeVersion, versionAffichee, versionsDe } from '../versions';
import { Confirmation } from './Confirmation';
import { FenetreModification } from './FenetreModification';
import type { ActionFiche } from './FenetreModification';
import { BoutonMorceauOriginal, ListeFichiers } from './Fichiers';
import { IconeCorbeille, IconeCrayon, IconeDossier, IconeMicro } from './Icones';

interface Props {
  storage: SongStorage;
  /** Change à chaque fois que l'onglet « Nouveau » a modifié une chanson. */
  refreshKey: number;
  /** Prévient qu'un morceau s'ouvre dans la fenêtre de modification (l'onglet Nouveau le lâche s'il l'affichait). */
  onOuvertureFiche?: (id: string) => void;
  /** Vrai quand l'onglet est affiché (pas de rafraîchissement automatique sinon). */
  actif?: boolean;
}

const RAFRAICHISSEMENT_MS = 3000;

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function formatDuree(secondes: number): string {
  const total = Math.round(secondes);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m} min ${String(s).padStart(2, '0')} s`;
}

function messageDe(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Texte à copier pour signaler une erreur : le message et le contexte utile. */
function rapportErreur(chanson: SongRecord): string {
  return [
    `Erreur Solfège : ${chanson.erreur || 'L’analyse a échoué.'}`,
    `Morceau : ${chanson.titre}`,
    `Date : ${new Date(chanson.date).toLocaleString('fr-FR')}`,
    chanson.dureeSecondes !== undefined ? `Durée : ${chanson.dureeSecondes} s` : '',
    `Fichiers : ${chanson.fichiers.map((f) => f.name).join(', ') || 'aucun'}`,
    `Navigateur : ${navigator.userAgent}`,
    `Adresse : ${window.location.origin}`,
  ].filter(Boolean).join('\n');
}

export function Historique({ storage, refreshKey, actif = true, onOuvertureFiche }: Props) {
  const [fenetre, setFenetre] = useState<{ chanson: SongRecord; action: ActionFiche } | null>(null);
  const ouvrir = (chanson: SongRecord, action: ActionFiche) => { onOuvertureFiche?.(chanson.id); setFenetre({ chanson, action }); };
  const [chansons, setChansons] = useState<SongRecord[] | null>(null);
  const [chargement, setChargement] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const enCours = useRef(false);

  const charger = useCallback(
    async (discret: boolean) => {
      if (enCours.current) return;
      enCours.current = true;
      if (!discret) setChargement(true);
      try {
        setChansons(await storage.listSongs());
        setErreur(null);
      } catch (e) {
        // Un rafraîchissement automatique raté ne doit pas masquer la liste déjà affichée.
        if (!discret) setErreur(messageDe(e));
      } finally {
        enCours.current = false;
        if (!discret) setChargement(false);
      }
    },
    [storage],
  );

  useEffect(() => {
    void charger(refreshKey > 0);
  }, [charger, refreshKey]);

  // Rafraîchissement automatique tant qu'une analyse est en cours.
  const analyseEnCours = chansons?.some((c) => c.statut === 'analyse') ?? false;
  useEffect(() => {
    if (!analyseEnCours || !actif) return;
    const minuterie = setInterval(() => void charger(true), RAFRAICHISSEMENT_MS);
    return () => clearInterval(minuterie);
  }, [analyseEnCours, actif, charger]);

  const supprimer = async (id: string) => {
    await storage.deleteSong(id);
    setChansons((liste) => liste?.filter((c) => c.id !== id) ?? null);
  };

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

      {erreur && (
        <p className="message message-erreur" role="alert">
          {erreur}
        </p>
      )}

      {chansons === null && !erreur && <p className="discret centre">Chargement de l’historique…</p>}

      {chansons !== null && chansons.length === 0 && (
        <div className="carte vide">
          <svg viewBox="0 0 24 24" width="40" height="40" aria-hidden="true">
            <path fill="currentColor" d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z" />
          </svg>
          <p className="vide-titre">Aucune chanson pour l’instant</p>
          <p className="discret">Importez un fichier audio dans l’onglet « Nouveau » : ses partitions apparaîtront ici.</p>
        </div>
      )}

      {chansons?.map((chanson) => <Carte key={chanson.id} chanson={chanson} storage={storage} onSupprimer={supprimer} onOuvrir={ouvrir} />)}
      {fenetre && (
        <FenetreModification
          storage={storage}
          chanson={fenetre.chanson}
          action={fenetre.action}
          onFermer={() => { setFenetre(null); void charger(true); }}
          onChange={() => void charger(true)}
        />
      )}
    </section>
  );
}

interface PropsCarte {
  chanson: SongRecord;
  storage: SongStorage;
  onSupprimer: (id: string) => Promise<void>;
  /** Ouvre l'écran de modification (modifier, réenregistrer, ou relancer une analyse en erreur). */
  onOuvrir: (chanson: SongRecord, action: ActionFiche) => void;
}

function Carte({ chanson, storage, onSupprimer, onOuvrir }: PropsCarte) {
  const [copie, setCopie] = useState<'non' | 'ok' | 'manuel'>('non');
  const [confirmation, setConfirmation] = useState(false);
  const [suppression, setSuppression] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  // L'Historique montre la dernière version qui a des partitions : une version ratée ne cache pas les bonnes.
  const versions = versionsDe(chanson);
  const derniere = derniereVersion(chanson);
  const affichee = versionAffichee(chanson);
  const derniereRatee = chanson.statut === 'erreur' && affichee.numero !== derniere.numero;
  const fichiers = fichiersDeVersion(chanson, affichee.numero);
  const audio = fichiers.find((f) => f.kind === 'audio');
  const relancable = fichiersDeVersion(chanson, derniere.numero).some((f) => f.kind === 'audio');
  const instruments = derniereRatee ? affichee.instruments ?? chanson.instruments : chanson.instruments;
  // Plusieurs versions : le morceau attend qu'on en choisisse une (« Finaliser avec cette version »).
  const aFinaliser = chanson.statut === 'termine' && versions.length > 1;

  const vue = derniereRatee ? affichee : chanson;
  const infos: string[] = [];
  if (vue.dureeSecondes !== undefined) infos.push(formatDuree(vue.dureeSecondes));
  if (vue.tempo !== undefined) infos.push(`${Math.round(vue.tempo)} bpm`);
  if (vue.tonalite) infos.push(vue.tonalite);
  if (vue.mesure) infos.push(vue.mesure);

  const confirmer = async () => {
    setSuppression(true);
    setErreur(null);
    try {
      await onSupprimer(chanson.id);
    } catch (e) {
      setErreur(messageDe(e));
      setSuppression(false);
      setConfirmation(false);
    }
  };
  const fermerConfirmation = useCallback(() => setConfirmation(false), []);
  const occupee = chanson.statut === 'analyse';

  return (
    <article className="carte chanson">
      <header className="chanson-entete">
        <div className="chanson-titres">
          <h3>{chanson.titre}</h3>
          <p className="discret petit">
            {formatDate(chanson.date)}
            {versions.length > 1 && ` · ${versions.length} versions (affichée : ${derniereRatee ? `la version ${versions.indexOf(versions.find((v) => v.numero === affichee.numero)!) + 1}, la dernière réussie` : 'la dernière'})`}
          </p>
        </div>
        <span className={`statut statut-${aFinaliser ? 'afinaliser' : chanson.statut}`}>
          {chanson.statut === 'analyse' && <span className="roue" aria-hidden="true" />}
          {aFinaliser ? `À finaliser · ${versions.length} versions` : STATUS_LABEL[chanson.statut]}
        </span>
      </header>

      {chanson.statut === 'analyse' && chanson.etape && <p className="etape">{chanson.etape}</p>}
      {chanson.statut === 'erreur' && (
        <div className="erreur-bloc">
          <p className="message message-erreur">
            {derniereRatee && <strong>La version {versions.length} a échoué : relancez-la, ou supprimez-la avec « Modifier ». Les partitions ci-dessous sont celles de la dernière version réussie.{'\n'}</strong>}
            {chanson.erreur || 'L’analyse a échoué.'}
          </p>
          <div className="erreur-actions">
            <button
              type="button"
              className="bouton bouton-secondaire"
              onClick={() => {
                const texte = rapportErreur(chanson);
                const repli = () => setCopie('manuel');
                if (navigator.clipboard?.writeText) navigator.clipboard.writeText(texte).then(() => setCopie('ok'), repli);
                else repli();
              }}
            >
              {copie === 'ok' ? '✓ Erreur copiée' : 'Copier l’erreur'}
            </button>
            {relancable && (
              <button type="button" className="bouton" onClick={() => onOuvrir(chanson, 'relancer')}>
                ↻ Relancer l’analyse
              </button>
            )}
          </div>
          {copie === 'manuel' && (
            <>
              <p className="discret petit">La copie automatique n’est pas permise ici : sélectionnez le texte ci-dessous et copiez-le.</p>
              <textarea className="erreur-texte" readOnly value={rapportErreur(chanson)} onFocus={(e) => e.currentTarget.select()} />
            </>
          )}
        </div>
      )}

      {infos.length > 0 && (
        <p className="infos">
          {infos.map((info) => (
            <span key={info}>{info}</span>
          ))}
        </p>
      )}

      {instruments.length > 0 && (
        <ul className="puces" aria-label="Instruments détectés">
          {instruments.map((instrument) => (
            <li key={instrument} className="puce">
              {instrument}
            </li>
          ))}
        </ul>
      )}

      <ListeFichiers storage={storage} songId={chanson.id} titre={chanson.titre} fichiers={fichiers} instruments={instruments} onErreur={setErreur} />

      {(audio || chanson.dossierUrl) && (
        <div className="chanson-liens">
          {audio && <BoutonMorceauOriginal storage={storage} songId={chanson.id} titre={chanson.titre} audio={audio} onErreur={setErreur} />}
          {chanson.dossierUrl && (
            <a className="bouton bouton-secondaire chanson-drive" href={chanson.dossierUrl} target="_blank" rel="noopener noreferrer">
              <IconeDossier /> Dossier Drive
            </a>
          )}
        </div>
      )}

      {erreur && (
        <p className="message message-erreur" role="alert">
          {erreur}
        </p>
      )}

      <footer className="chanson-actions">
        <button type="button" className="bouton bouton-secondaire" onClick={() => onOuvrir(chanson, 'modifier')} disabled={occupee}>
          <IconeCrayon /> Modifier
        </button>
        <button type="button" className="bouton bouton-secondaire" onClick={() => onOuvrir(chanson, 'reenregistrer')} disabled={occupee}>
          <IconeMicro /> Réenregistrer
        </button>
        <button type="button" className="bouton bouton-secondaire bouton-danger-texte" onClick={() => setConfirmation(true)}>
          <IconeCorbeille /> Supprimer la pièce
        </button>
      </footer>
      {confirmation && (
        <Confirmation
          titre="Supprimer cette pièce ?"
          texte={`« ${chanson.titre} » sera retiré de l’historique${chanson.dossierUrl ? ' (ligne du Sheet) et son dossier ira dans la corbeille du Drive, où il reste récupérable 30 jours' : ''}.${versions.length > 1 ? ` Ses ${versions.length} versions sont supprimées.` : ''}`}
          bouton="Supprimer la pièce"
          genre="danger"
          occupe={suppression}
          onConfirmer={() => void confirmer()}
          onAnnuler={fermerConfirmation}
        />
      )}
    </article>
  );
}
