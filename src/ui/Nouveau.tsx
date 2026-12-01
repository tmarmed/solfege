// Onglet « Nouveau » : import d'un morceau, analyse, partitions par instrument.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { analyze, decodeAudio } from '../browser/engine';
import { renderScore, scoreToPdf } from '../browser/render';
import { saveFile } from '../browser/save';
import { toMidi } from '../core/midi';
import { toMusicXml } from '../core/musicxml';
import { buildScore } from '../core/pipeline';
import type { InstrumentChoice, RawAnalysis, SeparationMode } from '../core/pipeline';
import type { Score } from '../core/score';
import type { SongStorage } from '../types';
import { BoutonDouble } from './BoutonDouble';
import { Visionneuse } from './Visionneuse';
import type { OuvertureVisionneuse } from './Visionneuse';

interface Props {
  storage: SongStorage;
  onSongChanged: () => void;
}

type Phase = 'choix' | 'analyse' | 'resultat';

interface Reglages { instrument: InstrumentChoice; mesure: 'auto' | '3' | '4' | '2'; decalage: number; tablature: boolean }

const nettoyer = (nom: string) => nom.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Morceau';

// Analyses lancées sur cet appareil et pas encore finies : si la page est rechargée, elles sont perdues
// et l'historique doit le dire (au lieu de rester sur « Analyse en cours »).
const CLE_EN_COURS = 'solfege-analyses-en-cours';
function enCours(): string[] {
  try { return JSON.parse(localStorage.getItem(CLE_EN_COURS) ?? '[]') as string[]; } catch { return []; }
}
function noterEnCours(id: string, actif: boolean) {
  const ids = enCours().filter((x) => x !== id);
  if (actif) ids.push(id);
  try { localStorage.setItem(CLE_EN_COURS, JSON.stringify(ids)); } catch { /* stockage indisponible */ }
}


export function Nouveau({ storage, onSongChanged }: Props) {
  const [phase, setPhase] = useState<Phase>('choix');
  const [fichier, setFichier] = useState<File | null>(null);
  const [titre, setTitre] = useState('');
  const [mode, setMode] = useState<SeparationMode>('auto');
  const [reglages, setReglages] = useState<Reglages>({ instrument: 'auto', mesure: 'auto', decalage: 0, tablature: true });
  const [progression, setProgression] = useState({ fraction: 0, message: '' });
  const [erreur, setErreur] = useState<string | null>(null);
  const [brut, setBrut] = useState<RawAnalysis | null>(null);
  const [songId, setSongId] = useState<string | null>(null);
  const [partie, setPartie] = useState<string>('tout');
  const [enregistrement, setEnregistrement] = useState<'non' | 'encours' | 'fait' | 'erreur'>('non');
  const [survol, setSurvol] = useState(false);
  const [visio, setVisio] = useState<OuvertureVisionneuse | null>(null);
  const fermerVisio = useCallback(() => setVisio(null), []);
  const [urlAudio, setUrlAudio] = useState<string | null>(null);
  const zonePartition = useRef<HTMLDivElement>(null);
  const [reglagesEnregistres, setReglagesEnregistres] = useState('');

  const score: Score | null = useMemo(() => {
    if (!brut) return null;
    try {
      return buildScore(brut, {
        title: titre || 'Morceau',
        instrument: reglages.instrument,
        beatsPerMeasure: reglages.mesure === 'auto' ? undefined : Number(reglages.mesure),
        downbeatShift: reglages.decalage,
        tablature: reglages.tablature,
      });
    } catch (e) {
      console.error(e);
      return null;
    }
  }, [brut, reglages, titre]);

  const partieAffichee = score && (partie === 'tout' || score.parts.some((p) => p.id === partie)) ? partie : 'tout';

  useEffect(() => {
    if (phase !== 'resultat' || !score || !zonePartition.current) return;
    const xml = toMusicXml(score, partieAffichee === 'tout' ? undefined : partieAffichee);
    void renderScore(zonePartition.current, xml).catch((e) => setErreur(`Affichage de la partition impossible : ${e instanceof Error ? e.message : e}`));
  }, [phase, score, partieAffichee]);

  useEffect(() => () => { if (urlAudio) URL.revokeObjectURL(urlAudio); }, [urlAudio]);

  // Au démarrage : les analyses interrompues par une fermeture de page passent en « Erreur ».
  useEffect(() => {
    const ids = enCours();
    if (!ids.length) return;
    void (async () => {
      try {
        const songs = await storage.listSongs();
        for (const id of ids) {
          if (songs.some((s) => s.id === id && s.statut === 'analyse')) {
            await storage.updateSong(id, { statut: 'erreur', etape: undefined, erreur: 'Analyse interrompue : la page a été fermée ou rechargée. Importez à nouveau le morceau.' });
          }
          noterEnCours(id, false);
        }
        onSongChanged();
      } catch { /* on réessaiera au prochain démarrage */ }
    })();
  }, [storage, onSongChanged]);

  // Pendant l'analyse : on empêche l'écran de se mettre en veille (sinon le téléphone suspend le calcul)
  // et on prévient avant de quitter la page (l'analyse serait perdue).
  useEffect(() => {
    if (phase !== 'analyse') return;
    let verrou: { release(): Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> } };
    const demander = () => { void nav.wakeLock?.request('screen').then((v) => { verrou = v; }).catch(() => {}); };
    demander();
    const retour = () => { if (document.visibilityState === 'visible') demander(); };
    const avertir = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    document.addEventListener('visibilitychange', retour);
    window.addEventListener('beforeunload', avertir);
    return () => {
      document.removeEventListener('visibilitychange', retour);
      window.removeEventListener('beforeunload', avertir);
      void verrou?.release().catch(() => {});
    };
  }, [phase]);

  /** Enregistre un fichier sur l'appareil et affiche l'éventuel message d'erreur. */
  async function telecharger(blob: Blob, nom: string) {
    const message = await saveFile(blob, nom);
    if (message) setErreur(message);
  }

  function choisir(f: File | undefined | null) {
    if (!f) return;
    setFichier(f);
    setTitre(nettoyer(f.name.replace(/\.[a-z0-9]+$/i, '')));
    setErreur(null);
  }

  /** Fabrique les fichiers (MusicXML, MIDI, PDF) de chaque instrument et du conducteur. */
  async function fabriquer(s: Score, base: string) {
    const out: { name: string; kind: 'pdf' | 'musicxml' | 'midi'; instrument?: string; blob: Blob }[] = [];
    const cibles: { id?: string; nom: string; instrument?: string }[] = s.parts.map((p) => ({ id: p.id, nom: `${base} - ${p.name}`, instrument: p.name }));
    if (s.parts.length > 1) cibles.unshift({ nom: `${base} - Conducteur` });
    for (const c of cibles) {
      const xml = toMusicXml(s, c.id);
      out.push({ name: `${c.nom}.pdf`, kind: 'pdf', instrument: c.instrument, blob: await scoreToPdf(xml) });
      out.push({ name: `${c.nom}.musicxml`, kind: 'musicxml', instrument: c.instrument, blob: new Blob([xml], { type: 'application/vnd.recordare.musicxml+xml' }) });
      out.push({ name: `${c.nom}.mid`, kind: 'midi', instrument: c.instrument, blob: new Blob([toMidi(s, c.id) as BlobPart], { type: 'audio/midi' }) });
    }
    return out;
  }

  async function enregistrer(s: Score, id: string) {
    setEnregistrement('encours');
    try {
      const fichiers = await fabriquer(s, nettoyer(titre));
      for (const f of fichiers) await storage.addFile(id, f);
      const quarterBpm = s.layout.unitsPerBeat === 6 ? s.layout.bpm * 1.5 : s.layout.bpm;
      await storage.updateSong(id, {
        statut: 'termine',
        etape: undefined,
        erreur: undefined,
        tempo: Math.round(quarterBpm),
        tonalite: s.layout.key.label,
        mesure: s.layout.meter.label,
        instruments: s.parts.map((p) => p.name),
      });
      setReglagesEnregistres(JSON.stringify(reglages));
      noterEnCours(id, false);
      setEnregistrement('fait');
    } catch (e) {
      setEnregistrement('erreur');
      setErreur(`Enregistrement impossible : ${e instanceof Error ? e.message : e}`);
    }
    onSongChanged();
  }

  async function lancer() {
    if (!fichier) return;
    setPhase('analyse');
    setErreur(null);
    setBrut(null);
    setEnregistrement('non');
    setProgression({ fraction: 0, message: 'Lecture du fichier audio' });
    let id: string | null = null;
    try {
      await storage.prepare?.().catch(() => {});
      const audio = await decodeAudio(fichier);
      setUrlAudio(URL.createObjectURL(fichier));
      setProgression({ fraction: 0, message: 'Enregistrement du morceau' });
      const song = await storage.createSong(nettoyer(titre), fichier, fichier.name);
      id = song.id;
      setSongId(id);
      noterEnCours(id, true);
      await storage.updateSong(id, { statut: 'analyse', etape: 'Démarrage', dureeSecondes: Math.round(audio.durationSeconds) });
      onSongChanged();
      let dernier = 0;
      const { raw } = await analyze(audio, mode, (fraction, message) => {
        setProgression({ fraction, message });
        const now = Date.now();
        if (id && now - dernier > 1500) { dernier = now; void storage.updateSong(id, { etape: `${message} (${Math.round(fraction * 100)} %)` }).catch(() => {}); }
      });
      if (!raw.tracks.some((t) => t.notes.length)) throw new Error('Aucune note n’a été reconnue dans ce morceau.');
      setProgression({ fraction: 1, message: 'Écriture des partitions' });
      const s = buildScore(raw, { title: nettoyer(titre), instrument: reglages.instrument, beatsPerMeasure: reglages.mesure === 'auto' ? undefined : Number(reglages.mesure), downbeatShift: reglages.decalage, tablature: reglages.tablature });
      setBrut(raw);
      setPartie(s.parts.length > 1 ? 'tout' : s.parts[0].id);
      setPhase('resultat');
      await enregistrer(s, id);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setErreur(message);
      setPhase('choix');
      if (id) { await storage.updateSong(id, { statut: 'erreur', erreur: message, etape: undefined }).catch(() => {}); noterEnCours(id, false); onSongChanged(); }
    }
  }

  function recommencer() {
    setPhase('choix'); setFichier(null); setTitre(''); setBrut(null); setSongId(null); setErreur(null);
    setReglages({ instrument: 'auto', mesure: 'auto', decalage: 0, tablature: true }); setEnregistrement('non');
  }

  if (phase === 'analyse') {
    return (
      <section className="carte nouveau">
        <h2 className="titre-section">Analyse de « {titre} »</h2>
        <div className="barre" role="progressbar" aria-valuenow={Math.round(progression.fraction * 100)} aria-valuemin={0} aria-valuemax={100}>
          <div className="barre-plein" style={{ width: `${Math.max(2, progression.fraction * 100)}%` }} />
        </div>
        <p className="etape"><span className="roue" aria-hidden="true" /> {progression.message || 'Analyse en cours'} — {Math.round(progression.fraction * 100)} %</p>
        <p className="discret petit">L’analyse se fait sur cet appareil : gardez cette page ouverte. Un morceau complet avec plusieurs instruments peut prendre plusieurs minutes.</p>
      </section>
    );
  }

  if (phase === 'resultat' && score && brut) {
    const L = score.layout;
    const quarterBpm = Math.round(L.unitsPerBeat === 6 ? L.bpm * 1.5 : L.bpm);
    const modifie = enregistrement === 'fait' && reglagesEnregistres !== JSON.stringify(reglages);
    const aPianoGuitare = score.parts.some((p) => p.family === 'piano' || p.family === 'guitare');
    const courant = partieAffichee === 'tout' ? undefined : partieAffichee;
    const nomCourant = courant ? `${nettoyer(titre)} - ${score.parts.find((p) => p.id === courant)?.name}` : `${nettoyer(titre)}${score.parts.length > 1 ? ' - Conducteur' : ''}`;
    return (
      <section className="nouveau">
        <div className="carte">
          <div className="resultat-entete">
            <h2 className="titre-section">{titre}</h2>
            <button className="bouton bouton-secondaire" onClick={recommencer}>Nouveau morceau</button>
          </div>
          <div className="puces">
            <span className="puce">{L.unitsPerBeat === 6 ? `♩. = ${Math.round(L.bpm)}` : `♩ = ${quarterBpm}`}</span>
            <span className="puce">Mesure {L.meter.label}</span>
            <span className="puce">{L.key.label}</span>
            {score.parts.map((p) => <span key={p.id} className="puce puce-instrument">{p.name}</span>)}
          </div>
          {urlAudio && <audio className="lecteur" controls src={urlAudio} />}
          {enregistrement === 'encours' && <p className="etape"><span className="roue" aria-hidden="true" /> Enregistrement des partitions…</p>}
          {enregistrement === 'fait' && !modifie && <p className="message message-info">Partitions enregistrées. Retrouvez-les dans l’onglet Historique.</p>}
          {erreur && <p className="message message-erreur">{erreur}</p>}
          {enregistrement === 'erreur' && songId && (
            <button className="bouton" onClick={() => { setErreur(null); void (async () => { await storage.prepare?.().catch(() => {}); await enregistrer(score, songId); })(); }}>Réessayer l’enregistrement</button>
          )}
        </div>

        <div className="carte">
          <h3 className="sous-titre">Corriger si besoin</h3>
          <p className="discret petit">Ces réglages refont la mise en partition instantanément, sans relancer l’analyse.</p>
          <div className="reglages">
            {aPianoGuitare && (
              <label>Instrument
                <select value={reglages.instrument} onChange={(e) => setReglages({ ...reglages, instrument: e.target.value as InstrumentChoice })}>
                  <option value="auto">Automatique</option>
                  <option value="piano">Piano (deux portées)</option>
                  <option value="guitare">Guitare (une portée)</option>
                </select>
              </label>
            )}
            {score.parts.some((p) => p.family === 'guitare') && (
              <label>Tablature
                <select value={reglages.tablature ? 'oui' : 'non'} onChange={(e) => setReglages({ ...reglages, tablature: e.target.value === 'oui' })}>
                  <option value="oui">Portée + tablature</option>
                  <option value="non">Portée seule</option>
                </select>
              </label>
            )}
            <label>Mesure
              <select value={reglages.mesure} onChange={(e) => setReglages({ ...reglages, mesure: e.target.value as Reglages['mesure'], decalage: 0 })}>
                <option value="auto">Automatique</option>
                <option value="2">2 temps</option>
                <option value="3">3 temps</option>
                <option value="4">4 temps</option>
              </select>
            </label>
            <label>Premier temps
              <span className="pas">
                <button className="bouton bouton-secondaire" aria-label="Décaler le premier temps d’un temps plus tôt" onClick={() => setReglages({ ...reglages, decalage: reglages.decalage - 1 })}>◀</button>
                <span className="petit">{reglages.decalage === 0 ? 'détecté' : `${reglages.decalage > 0 ? '+' : ''}${reglages.decalage} temps`}</span>
                <button className="bouton bouton-secondaire" aria-label="Décaler le premier temps d’un temps plus tard" onClick={() => setReglages({ ...reglages, decalage: reglages.decalage + 1 })}>▶</button>
              </span>
            </label>
          </div>
          {modifie && songId && (
            <button className="bouton" onClick={() => void enregistrer(score, songId)}>Enregistrer cette version</button>
          )}
        </div>

        <div className="carte">
          {score.parts.length > 1 && (
            <div className="parties" role="tablist">
              <button role="tab" aria-selected={partieAffichee === 'tout'} className={partieAffichee === 'tout' ? 'partie active' : 'partie'} onClick={() => setPartie('tout')}>Conducteur</button>
              {score.parts.map((p) => (
                <button key={p.id} role="tab" aria-selected={partieAffichee === p.id} className={partieAffichee === p.id ? 'partie active' : 'partie'} onClick={() => setPartie(p.id)}>{p.name}</button>
              ))}
            </div>
          )}
          <div className="fichiers-boutons">
            {(['pdf', 'musicxml', 'midi'] as const).map((kind) => {
              const libelle = kind === 'pdf' ? 'PDF' : kind === 'musicxml' ? 'MusicXML' : 'MIDI';
              const ext = kind === 'pdf' ? 'pdf' : kind === 'musicxml' ? 'musicxml' : 'mid';
              const pour = courant ? score.parts.find((p) => p.id === courant)?.name ?? '' : score.parts.length > 1 ? 'Conducteur' : score.parts[0]?.name ?? '';
              const fichier = async (): Promise<Blob> =>
                kind === 'pdf' ? scoreToPdf(toMusicXml(score, courant)) : kind === 'musicxml' ? new Blob([toMusicXml(score, courant)]) : new Blob([toMidi(score, courant) as BlobPart]);
              return (
                <BoutonDouble
                  key={kind}
                  libelle={libelle}
                  action={kind === 'midi' ? 'ecouter' : 'voir'}
                  pour={pour}
                  onOuvrir={() =>
                    setVisio({
                      titre: titre,
                      sousTitre: pour,
                      mode: kind,
                      charger: async () => ({ xml: toMusicXml(score, courant), midi: kind === 'midi' ? toMidi(score, courant) : undefined }),
                      telecharger: async () => telecharger(await fichier(), `${nomCourant}.${ext}`),
                    })
                  }
                  onTelecharger={() => void (async () => telecharger(await fichier(), `${nomCourant}.${ext}`))()}
                />
              );
            })}
          </div>
          <div className="partition" ref={zonePartition} />
          {visio && <Visionneuse ouverture={visio} onFermer={fermerVisio} />}
        </div>
      </section>
    );
  }

  return (
    <section className="carte nouveau">
      <h2 className="titre-section">Nouveau morceau</h2>
      <label
        className={survol ? 'depot depot-survol' : 'depot'}
        onDragOver={(e) => { e.preventDefault(); setSurvol(true); }}
        onDragLeave={() => setSurvol(false)}
        onDrop={(e) => { e.preventDefault(); setSurvol(false); choisir(e.dataTransfer.files[0]); }}
      >
        <input type="file" accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac,.aac" hidden onChange={(e) => choisir(e.target.files?.[0])} />
        <span className="depot-icone" aria-hidden="true">♪</span>
        {fichier ? <strong>{fichier.name}</strong> : <strong>Choisir un fichier audio</strong>}
        <span className="discret petit">{fichier ? `${(fichier.size / 1e6).toFixed(1)} Mo — touchez pour changer` : 'MP3, WAV, M4A, OGG, FLAC — ou glissez le fichier ici'}</span>
      </label>
      {fichier && (
        <>
          <div className="reglages">
            <label>Titre
              <input type="text" value={titre} onChange={(e) => setTitre(e.target.value)} />
            </label>
            <label>Type de morceau
              <select value={mode} onChange={(e) => setMode(e.target.value as SeparationMode)}>
                <option value="auto">Automatique</option>
                <option value="solo">Un seul instrument (rapide)</option>
                <option value="groupe">Plusieurs instruments (séparation)</option>
              </select>
            </label>
            <label>Instrument principal
              <select value={reglages.instrument} onChange={(e) => setReglages({ ...reglages, instrument: e.target.value as InstrumentChoice })}>
                <option value="auto">Automatique</option>
                <option value="piano">Piano</option>
                <option value="guitare">Guitare</option>
              </select>
            </label>
          </div>
          <button className="bouton" onClick={() => void lancer()} disabled={!titre.trim()}>Analyser et écrire les partitions</button>
        </>
      )}
      {erreur && <p className="message message-erreur">{erreur}</p>}
      <p className="discret petit">Le morceau est analysé sur votre appareil. Lors de la première analyse d’un morceau à plusieurs instruments, un modèle d’environ 170 Mo est téléchargé une seule fois.</p>
    </section>
  );
}
