// Onglet « Historique » : liste des chansons analysées, avec leurs partitions.

import { saveFile } from '../browser/save';
import { useCallback, useEffect, useRef, useState } from 'react';
import { STATUS_LABEL } from '../types';
import type { FileKind, SongFile, SongRecord, SongStorage } from '../types';
import { BoutonDouble } from './BoutonDouble';
import { FenetreModification } from './FenetreModification';
import { Visionneuse } from './Visionneuse';
import type { OuvertureVisionneuse } from './Visionneuse';

interface Props {
  storage: SongStorage;
  /** Change à chaque fois que l'onglet « Nouveau » a modifié une chanson. */
  refreshKey: number;
  /** Vrai quand l'onglet est affiché (pas de rafraîchissement automatique sinon). */
  actif?: boolean;
  /** Relancer l'analyse d'un morceau en erreur (ouvre l'onglet Nouveau). */
}

const LIBELLE_TYPE: Record<FileKind, string> = {
  audio: 'Audio',
  pdf: 'PDF',
  musicxml: 'MusicXML',
  midi: 'MIDI',
  analyse: 'Analyse',
};
const ORDRE_TYPE: FileKind[] = ['pdf', 'musicxml', 'midi', 'audio', 'analyse'];
const CONDUCTEUR = 'Conducteur';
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

/** Regroupe les partitions par instrument (le conducteur en premier), dans l'ordre de `instruments`. */
function grouper(chanson: SongRecord): { nom: string; fichiers: SongFile[] }[] {
  const groupes = new Map<string, SongFile[]>();
  for (const f of chanson.fichiers) {
    if (f.kind === 'audio' || f.kind === 'analyse') continue;
    const nom = f.instrument ?? CONDUCTEUR;
    groupes.set(nom, [...(groupes.get(nom) ?? []), f]);
  }
  const rang = (nom: string) => {
    if (nom === CONDUCTEUR) return -1;
    const i = chanson.instruments.indexOf(nom);
    return i === -1 ? chanson.instruments.length : i;
  };
  return [...groupes.entries()]
    .map(([nom, fichiers]) => ({
      nom,
      fichiers: fichiers.sort((a, b) => ORDRE_TYPE.indexOf(a.kind) - ORDRE_TYPE.indexOf(b.kind)),
    }))
    .sort((a, b) => rang(a.nom) - rang(b.nom));
}

function telecharger(blob: Blob, nom: string) {
  void saveFile(blob, nom);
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

export function Historique({ storage, refreshKey, actif = true }: Props) {
  const [fenetre, setFenetre] = useState<{ chanson: SongRecord; action: 'modifier' | 'relancer' } | null>(null);
  const onRelancer = (c: SongRecord) => setFenetre({ chanson: c, action: 'relancer' });
  const onModifier = (c: SongRecord) => setFenetre({ chanson: c, action: 'modifier' });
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

      {chansons?.map((chanson) => <Carte key={chanson.id} chanson={chanson} storage={storage} onSupprimer={supprimer} onRelancer={onRelancer} onModifier={onModifier} />)}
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
  onRelancer?: (chanson: SongRecord) => void;
  onModifier?: (chanson: SongRecord) => void;
}

function Carte({ chanson, storage, onSupprimer, onRelancer, onModifier }: PropsCarte) {
  const [copie, setCopie] = useState<'non' | 'ok' | 'manuel'>('non');
  const [confirmation, setConfirmation] = useState(false);
  const [suppression, setSuppression] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [telechargement, setTelechargement] = useState<string | null>(null);

  const infos: string[] = [];
  if (chanson.dureeSecondes !== undefined) infos.push(formatDuree(chanson.dureeSecondes));
  if (chanson.tempo !== undefined) infos.push(`${Math.round(chanson.tempo)} bpm`);
  if (chanson.tonalite) infos.push(chanson.tonalite);
  if (chanson.mesure) infos.push(chanson.mesure);

  const groupes = grouper(chanson);
  const audio = chanson.fichiers.find((f) => f.kind === 'audio');

  // Voir / écouter : tout s'ouvre dans la fenêtre plein écran.
  const [visio, setVisio] = useState<OuvertureVisionneuse | null>(null);
  const fermerVisio = useCallback(() => setVisio(null), []);
  const lire = async (f: SongFile) => storage.getFile(chanson.id, f);

  const ouvrirFichier = (nom: string, fichiers: SongFile[], fichier: SongFile) => {
    const xmlFile = fichiers.find((f) => f.kind === 'musicxml');
    const mode = fichier.kind === 'pdf' ? 'pdf' : fichier.kind === 'midi' ? 'midi' : 'musicxml';
    setVisio({
      titre: chanson.titre,
      sousTitre: nom,
      mode,
      charger: async () => ({
        xml: xmlFile ? await (await lire(xmlFile)).text() : undefined,
        midi: fichier.kind === 'midi' ? new Uint8Array(await (await lire(fichier)).arrayBuffer()) : undefined,
      }),
      telecharger: () => ouvrir(fichier),
    });
  };

  const ecouterMorceau = () => {
    if (!audio) return;
    setVisio({ titre: chanson.titre, sousTitre: 'Morceau d’origine', mode: 'audio', charger: async () => ({ audio: await lire(audio) }), telecharger: () => ouvrir(audio) });
  };

  const ouvrir = async (fichier: SongFile) => {
    setErreur(null);
    setTelechargement(fichier.name);
    try {
      telecharger(await storage.getFile(chanson.id, fichier), fichier.name);
    } catch (e) {
      setErreur(messageDe(e));
    } finally {
      setTelechargement(null);
    }
  };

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


  return (
    <article className="carte chanson">
      <header className="chanson-entete">
        <div className="chanson-titres">
          <h3>{chanson.titre}</h3>
          <p className="discret petit">{formatDate(chanson.date)}</p>
        </div>
        <span className={`statut statut-${chanson.statut}`}>
          {chanson.statut === 'analyse' && <span className="roue" aria-hidden="true" />}
          {STATUS_LABEL[chanson.statut]}
        </span>
      </header>

      {chanson.statut === 'analyse' && chanson.etape && <p className="etape">{chanson.etape}</p>}
      {chanson.statut === 'erreur' && (
        <div className="erreur-bloc">
          <p className="message message-erreur">{chanson.erreur || 'L’analyse a échoué.'}</p>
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
            {onRelancer && chanson.fichiers.some((f) => f.kind === 'audio') && (
              <button type="button" className="bouton" onClick={() => onRelancer(chanson)}>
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

      {chanson.instruments.length > 0 && (
        <ul className="puces" aria-label="Instruments détectés">
          {chanson.instruments.map((instrument) => (
            <li key={instrument} className="puce">
              {instrument}
            </li>
          ))}
        </ul>
      )}

      {groupes.length > 0 && (
        <ul className="fichiers">
          {groupes.map((groupe) => (
            <li key={groupe.nom} className="fichiers-ligne">
              <span className="fichiers-nom">{groupe.nom}</span>
              <span className="fichiers-boutons">
                {groupe.fichiers.map((f) => (
                  <BoutonDouble
                    key={f.name}
                    libelle={LIBELLE_TYPE[f.kind]}
                    action={f.kind === 'midi' ? 'ecouter' : 'voir'}
                    pour={groupe.nom}
                    onOuvrir={() => ouvrirFichier(groupe.nom, groupe.fichiers, f)}
                    onTelecharger={() => void ouvrir(f)}
                    occupe={telechargement === f.name}
                  />
                ))}
              </span>
            </li>
          ))}
        </ul>
      )}

      {erreur && (
        <p className="message message-erreur" role="alert">
          {erreur}
        </p>
      )}

      {visio && <Visionneuse ouverture={visio} onFermer={fermerVisio} />}

      <footer className="chanson-pied">
        <div className="chanson-liens">
          {onModifier && audio && (
            <button type="button" className="lien" onClick={() => onModifier(chanson)}>
              ✎ Modifier / réenregistrer
            </button>
          )}
          {chanson.dossierUrl && (
            <a className="lien" href={chanson.dossierUrl} target="_blank" rel="noopener noreferrer">
              Ouvrir le dossier Drive
            </a>
          )}
          {audio && (
            <BoutonDouble
              libelle="Morceau original"
              action="ecouter"
              pour={chanson.titre}
              onOuvrir={ecouterMorceau}
              onTelecharger={() => void ouvrir(audio)}
              occupe={telechargement === audio.name}
            />
          )}
        </div>
        {confirmation ? (
          <div className="confirmation" role="group" aria-label="Confirmer la suppression">
            <span className="petit">Supprimer cette chanson et ses fichiers ?</span>
            <button type="button" className="bouton bouton-secondaire" onClick={() => setConfirmation(false)} disabled={suppression}>
              Annuler
            </button>
            <button type="button" className="bouton bouton-danger" onClick={() => void confirmer()} disabled={suppression}>
              {suppression ? 'Suppression…' : 'Supprimer'}
            </button>
          </div>
        ) : (
          <button type="button" className="lien lien-danger" onClick={() => setConfirmation(true)}>
            Supprimer
          </button>
        )}
      </footer>
    </article>
  );
}
