// Onglet « Historique » : liste des chansons analysées, avec leurs partitions.

import { playMidi, stopPlayback } from '../browser/playback';
import { renderPages, renderScore } from '../browser/render';
import { saveFile } from '../browser/save';
import { useCallback, useEffect, useRef, useState } from 'react';
import { STATUS_LABEL } from '../types';
import type { FileKind, SongFile, SongRecord, SongStorage } from '../types';

interface Props {
  storage: SongStorage;
  /** Change à chaque fois que l'onglet « Nouveau » a modifié une chanson. */
  refreshKey: number;
  /** Vrai quand l'onglet est affiché (pas de rafraîchissement automatique sinon). */
  actif?: boolean;
}

const LIBELLE_TYPE: Record<FileKind, string> = {
  audio: 'Audio',
  pdf: 'PDF',
  musicxml: 'MusicXML',
  midi: 'MIDI',
};
const ORDRE_TYPE: FileKind[] = ['pdf', 'musicxml', 'midi', 'audio'];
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
    if (f.kind === 'audio') continue;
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

export function Historique({ storage, refreshKey, actif = true }: Props) {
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

      {chansons?.map((chanson) => <Carte key={chanson.id} chanson={chanson} storage={storage} onSupprimer={supprimer} />)}
    </section>
  );
}

interface PropsCarte {
  chanson: SongRecord;
  storage: SongStorage;
  onSupprimer: (id: string) => Promise<void>;
}

function Carte({ chanson, storage, onSupprimer }: PropsCarte) {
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

  // Écoute et visualisation dans l'application (en plus du téléchargement).
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [vue, setVue] = useState<{ nom: string; instrument: string; mode: 'partition' | 'pages' } | null>(null);
  const fichiersRef = useRef(chanson.fichiers);
  useEffect(() => { fichiersRef.current = chanson.fichiers; }, [chanson.fichiers]);
  const [midiEnCours, setMidiEnCours] = useState<string | null>(null);
  const [occupe, setOccupe] = useState<string | null>(null);
  const zoneVue = useRef<HTMLDivElement>(null);

  useEffect(() => () => { if (audioUrl) URL.revokeObjectURL(audioUrl); }, [audioUrl]);
  useEffect(() => () => stopPlayback(), []);

  const ecouterMorceau = async () => {
    if (!audio) return;
    if (audioUrl) { setAudioUrl(null); return; }
    setErreur(null);
    setOccupe('audio');
    try {
      setAudioUrl(URL.createObjectURL(await storage.getFile(chanson.id, audio)));
    } catch (e) {
      setErreur(messageDe(e));
    } finally {
      setOccupe(null);
    }
  };

  const ecouterMidi = async (nom: string, fichier: SongFile) => {
    if (midiEnCours === nom) { stopPlayback(); setMidiEnCours(null); return; }
    setErreur(null);
    setOccupe(`midi:${nom}`);
    try {
      const blob = await storage.getFile(chanson.id, fichier);
      playMidi(new Uint8Array(await blob.arrayBuffer()), () => setMidiEnCours(null));
      setMidiEnCours(nom);
    } catch (e) {
      setErreur(messageDe(e));
    } finally {
      setOccupe(null);
    }
  };

  // Affichage de la partition (MusicXML) ou de ses pages A4 (celles du PDF) sous la ligne de l'instrument.
  useEffect(() => {
    if (!vue) return;
    const xmlFile = fichiersRef.current.find((f) => f.kind === 'musicxml' && (f.instrument ?? '') === vue.instrument);
    const zone = zoneVue.current;
    if (!xmlFile || !zone) return;
    let annule = false;
    zone.textContent = 'Chargement de la partition…';
    void (async () => {
      try {
        const xml = await (await storage.getFile(chanson.id, xmlFile)).text();
        if (annule) return;
        if (vue.mode === 'pages') await renderPages(zone, xml);
        else await renderScore(zone, xml);
      } catch (e) {
        if (!annule) zone.textContent = `Affichage impossible : ${messageDe(e)}`;
      }
    })();
    return () => { annule = true; };
  }, [vue, chanson.id, storage]);

  const basculerVue = (nom: string, instrument: string, mode: 'partition' | 'pages') =>
    setVue((v) => (v && v.nom === nom && v.mode === mode ? null : { nom, instrument, mode }));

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

  const boutonFichier = (fichier: SongFile, libelle: string) =>
    fichier.url ? (
      <a key={fichier.name} className="bouton bouton-fichier" href={fichier.url} target="_blank" rel="noopener noreferrer" title={fichier.name}>
        {libelle}
      </a>
    ) : (
      <button
        key={fichier.name}
        type="button"
        className="bouton bouton-fichier"
        onClick={() => void ouvrir(fichier)}
        disabled={telechargement === fichier.name}
        title={`Télécharger ${fichier.name}`}
      >
        {telechargement === fichier.name ? '…' : libelle}
      </button>
    );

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
        <p className="message message-erreur">{chanson.erreur || 'L’analyse a échoué.'}</p>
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
            <li key={groupe.nom} className="fichiers-ligne fichiers-ligne-riche">
              <span className="fichiers-nom">{groupe.nom}</span>
              <div className="fichiers-actions">
                <span className="fichiers-boutons" aria-label="Ouvrir dans l’application">
                  <span className="discret petit">Ouvrir</span>
                  {groupe.fichiers.some((f) => f.kind === 'musicxml') && (
                    <>
                      <button type="button" className={`bouton bouton-fichier${vue?.nom === groupe.nom && vue.mode === 'partition' ? ' actif' : ''}`} aria-pressed={vue?.nom === groupe.nom && vue.mode === 'partition'} onClick={() => basculerVue(groupe.nom, groupe.fichiers.find((f) => f.kind === 'musicxml')?.instrument ?? '', 'partition')} title="Voir la partition (MusicXML) dans l’application">
                        Partition
                      </button>
                      <button type="button" className={`bouton bouton-fichier${vue?.nom === groupe.nom && vue.mode === 'pages' ? ' actif' : ''}`} aria-pressed={vue?.nom === groupe.nom && vue.mode === 'pages'} onClick={() => basculerVue(groupe.nom, groupe.fichiers.find((f) => f.kind === 'musicxml')?.instrument ?? '', 'pages')} title="Voir les pages du PDF dans l’application">
                        Pages PDF
                      </button>
                    </>
                  )}
                  {groupe.fichiers.filter((f) => f.kind === 'midi').slice(0, 1).map((f) => (
                    <button key={f.name} type="button" className={`bouton bouton-fichier${midiEnCours === groupe.nom ? ' actif' : ''}`} onClick={() => void ecouterMidi(groupe.nom, f)} disabled={occupe === `midi:${groupe.nom}`} title="Écouter le MIDI dans l’application">
                      {midiEnCours === groupe.nom ? '■ Arrêter' : '▶ MIDI'}
                    </button>
                  ))}
                </span>
                <span className="fichiers-boutons" aria-label="Télécharger">
                  <span className="discret petit">Télécharger</span>
                  {groupe.fichiers.map((f) => boutonFichier(f, LIBELLE_TYPE[f.kind]))}
                </span>
              </div>
              {vue?.nom === groupe.nom && (
                <div className="visionneuse">
                  <div className="visionneuse-entete">
                    <span className="petit discret">{vue.mode === 'pages' ? 'Pages du PDF' : 'Partition (MusicXML)'} — {groupe.nom}</span>
                    <button type="button" className="lien" onClick={() => setVue(null)}>Fermer</button>
                  </div>
                  <div className={vue.mode === 'pages' ? 'visionneuse-zone visionneuse-pages' : 'visionneuse-zone'} ref={zoneVue} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {erreur && (
        <p className="message message-erreur" role="alert">
          {erreur}
        </p>
      )}

      {audioUrl && <audio className="lecteur" controls autoPlay src={audioUrl} />}

      <footer className="chanson-pied">
        <div className="chanson-liens">
          {chanson.dossierUrl && (
            <a className="lien" href={chanson.dossierUrl} target="_blank" rel="noopener noreferrer">
              Ouvrir le dossier Drive
            </a>
          )}
          {audio && (
            <button type="button" className="lien" onClick={() => void ecouterMorceau()} disabled={occupe === 'audio'}>
              {audioUrl ? 'Fermer le lecteur' : occupe === 'audio' ? 'Chargement…' : '▶ Écouter le morceau'}
            </button>
          )}
          {audio && !chanson.dossierUrl && (
            <button type="button" className="lien" onClick={() => void ouvrir(audio)}>
              Télécharger l’audio d’origine
            </button>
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
