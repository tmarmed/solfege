// Onglet « Nouveau » : import d'un morceau, analyse, partitions par instrument.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { analyze, decodeAudio } from '../browser/engine';
import { appareil, journalDebut, journalDetails, journalEfface, journalEtape } from '../browser/journal';
import { micBlockedByPage, micErrorOf, micSupported, openMic } from '../browser/recorder';
import type { MicSession } from '../browser/recorder';
import { renderScore, scoreToPdf } from '../browser/render';
import { inClaudeArtifact, saveFile } from '../browser/save';
import { toMidi } from '../core/midi';
import { toMusicXml } from '../core/musicxml';
import { buildScore } from '../core/pipeline';
import type { InstrumentChoice, RawAnalysis, SeparationMode } from '../core/pipeline';
import type { Score } from '../core/score';
import type { SongRecord, SongStorage } from '../types';
import { BoutonDouble } from './BoutonDouble';
import { Visionneuse } from './Visionneuse';
import type { OuvertureVisionneuse } from './Visionneuse';

interface Props {
  storage: SongStorage;
  onSongChanged: () => void;
  /** Morceau en erreur à relancer (depuis l'Historique). */
  relance?: SongRecord | null;
  /** Appelé une fois la relance prise en compte. */
  onRelancePrise?: () => void;
  /** Morceau de l'Historique à modifier : même fiche, même dossier, même ligne du Sheet. */
  modifier?: SongRecord | null;
  onModifierPrise?: () => void;
  onVoirHistorique?: () => void;
  /** Affiché dans la fenêtre de modification de l'Historique (et non dans l'onglet Nouveau). */
  enFenetre?: { onFermer: () => void; onOccupe?: (occupe: boolean) => void };
}

/** Morceau ouvert pour modification : son audio est remplacé dans le même dossier si on réenregistre ou change de fichier. */
interface Edition { id: string; nomOriginal: string; remplace: boolean }

type Phase = 'choix' | 'analyse' | 'resultat';

interface Reglages {
  instrument: InstrumentChoice;
  mesure: 'auto' | '3' | '4' | '2';
  decalage: number;
  tablature: boolean;
  /** Pulsation comptée à voix haute au début : non, à chercher, ou nombre de temps comptés. */
  compte: 'non' | 'auto' | '2' | '3' | '4' | '5' | '6' | '7' | '8';
}
const compteDe = (c: Reglages['compte']): 'auto' | number | undefined => (c === 'non' ? undefined : c === 'auto' ? 'auto' : Number(c));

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


/** Audio d'origine d'une fiche, en fichier (utilisé par « Modifier » et « Relancer »). */
async function audioDeLaFiche(storage: SongStorage, chanson: SongRecord): Promise<File | null> {
  const audio = chanson.fichiers.find((f) => f.kind === 'audio');
  if (!audio) return null;
  const blob = await storage.getFile(chanson.id, audio);
  return new File([blob], audio.name, { type: blob.type });
}

export function Nouveau({ storage, onSongChanged, relance, onRelancePrise, modifier, onModifierPrise, onVoirHistorique, enFenetre }: Props) {
  const [edition, setEdition] = useState<Edition | null>(null);
  const [phase, setPhase] = useState<Phase>('choix');
  const signalerOccupe = enFenetre?.onOccupe;
  useEffect(() => { signalerOccupe?.(phase === 'analyse'); }, [phase, signalerOccupe]);
  const [fichier, setFichier] = useState<File | null>(null);
  // Enregistrement au micro
  const [micro, setMicro] = useState<'repos' | 'ouverture' | 'enregistrement' | 'refuse' | 'aucun' | 'bloque'>('repos');
  const [secondes, setSecondes] = useState(0);
  const [niveaux, setNiveaux] = useState<number[]>([]);
  const [enregistre, setEnregistre] = useState(false);
  const [urlApercu, setUrlApercu] = useState<string | null>(null);
  const session = useRef<MicSession | null>(null);
  const minuteries = useRef<number[]>([]);
  const [titre, setTitre] = useState('');
  const [mode, setMode] = useState<SeparationMode>('auto');
  const [reglages, setReglages] = useState<Reglages>({ instrument: 'auto', mesure: 'auto', decalage: 0, tablature: true, compte: 'non' });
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
        countIn: compteDe(reglages.compte),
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
  const dansFenetre = !!enFenetre;
  useEffect(() => {
    if (dansFenetre) return;
    const ids = enCours();
    if (!ids.length) return;
    void (async () => {
      try {
        const songs = await storage.listSongs();
        for (const id of ids) {
          if (songs.some((s) => s.id === id && s.statut === 'analyse')) {
            const a = appareil();
            const cause = a.mobile
              ? 'La page a été fermée, rechargée, ou coupée par le téléphone (souvent par manque de mémoire).'
              : 'La page a été fermée ou rechargée pendant l’analyse.';
            await storage.updateSong(id, {
              statut: 'erreur',
              etape: undefined,
              erreur: `Analyse interrompue. ${cause} Utilisez « Relancer l’analyse » : elle reprend à la dernière étape terminée.\n${journalDetails(id)}`,
            });
          }
          noterEnCours(id, false);
        }
        onSongChanged();
      } catch { /* on réessaiera au prochain démarrage */ }
    })();
  }, [storage, onSongChanged, dansFenetre]);

  // Pendant l'analyse : on empêche l'écran de se mettre en veille (sinon le téléphone suspend le calcul)
  // et on prévient avant de quitter la page (l'analyse serait perdue).
  useEffect(() => {
    if (phase !== 'analyse' && micro !== 'enregistrement') return;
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
  }, [phase, micro]);

  /** Enregistre un fichier sur l'appareil et affiche l'éventuel message d'erreur. */
  async function telecharger(blob: Blob, nom: string) {
    const message = await saveFile(blob, nom);
    if (message) setErreur(message);
  }

  const DUREE_MAX = 300; // 5 minutes
  const arreterMinuteries = () => { minuteries.current.forEach((t) => window.clearInterval(t)); minuteries.current = []; };
  useEffect(() => () => { arreterMinuteries(); session.current?.close(); }, []);
  useEffect(() => () => { if (urlApercu) URL.revokeObjectURL(urlApercu); }, [urlApercu]);

  async function arreterMicro() {
    const s = session.current;
    if (!s) return;
    arreterMinuteries();
    session.current = null;
    try {
      const brut = await s.stop();
      const quand = new Date().toLocaleString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
      const nom = `Enregistrement du ${quand}`.replace(/[:/]/g, 'h').replace(/\s+/g, ' ');
      const f = edition
        ? new File([brut], edition.nomOriginal, { type: brut.type })
        : new File([brut], `${nom}.${brut.name.split('.').pop()}`, { type: brut.type });
      if (edition) setEdition({ ...edition, remplace: true });
      setFichier(f);
      if (!edition) setTitre(nom);
      setEnregistre(true);
      setReglages((r) => ({ ...r, compte: 'auto' }));
      setUrlApercu(URL.createObjectURL(f));
      setMicro('repos');
    } catch (e) {
      setErreur(e instanceof Error ? e.message : String(e));
      setMicro('repos');
    }
  }

  function annulerMicro() {
    arreterMinuteries();
    session.current?.close();
    session.current = null;
    setMicro('repos');
  }

  /** Le micro ne peut pas marcher sur cette page (démo hébergée par Claude, ou navigateur sans micro). */
  const microImpossible = () => inClaudeArtifact() || micBlockedByPage() || !micSupported();

  async function demarrerMicro() {
    setErreur(null);
    if (microImpossible()) { setMicro('bloque'); return; }
    setEnregistre(false);
    setFichier(null);
    setUrlApercu(null);
    setMicro('ouverture');
    try {
      const s = await openMic(); // le navigateur demande l'autorisation ici
      session.current = s;
      setSecondes(0);
      setNiveaux([]);
      s.start();
      const debut = Date.now();
      setMicro('enregistrement');
      const suivi = window.setInterval(() => {
        const t = (Date.now() - debut) / 1000;
        setSecondes(t);
        setNiveaux((n) => [...n.slice(-47), s.level()]);
        if (t >= DUREE_MAX) void arreterMicro();
      }, 100);
      minuteries.current.push(suivi);
    } catch (e) {
      const type = micErrorOf(e);
      setMicro(type === 'refuse' ? (microImpossible() ? 'bloque' : 'refuse') : type === 'aucun' ? 'aucun' : 'repos');
      if (type === 'autre') setErreur('Le micro n’a pas pu démarrer. Vérifiez qu’aucune autre application ne l’utilise.');
    }
  }

  function choisir(f: File | undefined | null) {
    if (!f) return;
    if (edition) setEdition({ ...edition, remplace: true, nomOriginal: f.name });
    setEnregistre(false);
    setUrlApercu(null);
    setMicro('repos');
    setReglages((r) => ({ ...r, compte: 'non' }));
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

  async function enregistrer(s: Score, id: string, base = nettoyer(titre)) {
    setEnregistrement('encours');
    try {
      const fichiers = await fabriquer(s, base);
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

  async function lancer(existant?: { id: string; fichier: File; titre: string; analyse?: RawAnalysis }) {
    const source = existant?.fichier ?? fichier;
    const nom = existant?.titre ?? nettoyer(titre);
    if (!source) return;
    // Sur iPhone et iPad, la séparation des instruments demande trop de mémoire : le navigateur coupe
    // la page. En « Automatique », on transcrit donc sans séparer (on peut toujours la forcer).
    const modeEffectif: SeparationMode = mode === 'auto' && appareil().ios ? 'solo' : mode;
    setPhase('analyse');
    setErreur(null);
    setBrut(null);
    setEnregistrement('non');
    let id: string | null = existant?.id ?? null;
    let etape = 'Démarrage';
    const avancer = (fraction: number, message: string) => {
      etape = message;
      setProgression({ fraction, message });
      if (id) journalEtape(id, message);
    };
    avancer(0, 'Lecture du fichier audio');
    try {
      await storage.prepare?.().catch(() => {});
      let raw = existant?.analyse;
      if (!raw) {
        const audio = await decodeAudio(source);
        setUrlAudio(URL.createObjectURL(source));
        if (existant && edition?.remplace) {
          // Nouvel enregistrement ou autre fichier : il remplace l'audio dans le même dossier (même nom de fichier).
          avancer(0, 'Mise à jour de l’audio du morceau');
          await storage.addFile(existant.id, { name: source.name, kind: 'audio', blob: source });
        }
        if (!existant) {
          avancer(0, 'Enregistrement du morceau original');
          id = (await storage.createSong(nom, source, source.name)).id;
        }
        const idCourant = id!;
        setSongId(idCourant);
        noterEnCours(idCourant, true);
        journalDebut(idCourant, modeEffectif === 'solo' ? 'un seul instrument' : modeEffectif === 'groupe' ? 'plusieurs instruments' : 'automatique');
        journalEtape(idCourant, 'Lecture du fichier audio');
        await storage.updateSong(idCourant, { statut: 'analyse', etape: 'Démarrage', erreur: undefined, dureeSecondes: Math.round(audio.durationSeconds) });
        onSongChanged();
        let dernier = 0;
        ({ raw } = await analyze(audio, modeEffectif, (fraction, message) => {
          avancer(fraction, message);
          const now = Date.now();
          if (now - dernier > 1500) { dernier = now; void storage.updateSong(idCourant, { etape: `${message} (${Math.round(fraction * 100)} %)` }).catch(() => {}); }
        }));
        if (!raw.tracks.some((t) => t.notes.length)) throw new Error('Aucune note n’a été reconnue dans ce morceau.');
        // Le résultat de l'écoute est gardé : une relance reprendra d'ici, sans refaire l'analyse.
        avancer(1, 'Sauvegarde du résultat de l’analyse');
        await storage.addFile(idCourant, { name: 'analyse.json', kind: 'analyse', blob: new Blob([JSON.stringify(raw)], { type: 'application/json' }) }).catch(() => {});
      } else {
        setSongId(id);
        noterEnCours(id!, true);
        journalEtape(id!, 'Reprise : analyse déjà faite, écriture des partitions');
        await storage.updateSong(id!, { statut: 'analyse', etape: 'Écriture des partitions', erreur: undefined });
        onSongChanged();
      }
      avancer(1, 'Écriture des partitions');
      const s = buildScore(raw, { title: nom, instrument: reglages.instrument, beatsPerMeasure: reglages.mesure === 'auto' ? undefined : Number(reglages.mesure), downbeatShift: reglages.decalage, tablature: reglages.tablature, countIn: compteDe(reglages.compte) });
      setBrut(raw);
      setPartie(s.parts.length > 1 ? 'tout' : s.parts[0].id);
      setPhase('resultat');
      await enregistrer(s, id!, nom);
      journalEfface(id!);
    } catch (e) {
      const brutMessage = e instanceof Error ? e.message : String(e);
      const technique = e instanceof Error && e.stack ? `Détail technique : ${e.name} — ${e.stack.split('\n').slice(0, 3).join(' | ')}` : '';
      const message = `${brutMessage}\nÉtape en cours : « ${etape} ».\n${journalDetails(id, technique ? [technique] : [])}`;
      setErreur(brutMessage);
      setPhase('choix');
      if (id) { await storage.updateSong(id, { statut: 'erreur', erreur: message, etape: undefined }).catch(() => {}); noterEnCours(id, false); onSongChanged(); }
    }
  }

  // Modifier depuis l'Historique : on ouvre la fiche (audio, titre, réglages) sans relancer l'analyse.
  const modifFaite = useRef<string | null>(null);
  useEffect(() => {
    if (!modifier) return;
    if (modifFaite.current === modifier.id) return;
    modifFaite.current = modifier.id;
    onModifierPrise?.();
    if (!modifier.fichiers.some((f) => f.kind === 'audio')) return;
    void (async () => {
      try {
        const f = await audioDeLaFiche(storage, modifier);
        if (!f) return;
        setFichier(f);
        setUrlApercu(null);
        setTitre(modifier.titre);
        setEnregistre(false);
        setEdition({ id: modifier.id, nomOriginal: f.name, remplace: false });
        setPhase('choix');
        setErreur(null);
      } catch (e) {
        setErreur(`Ouverture impossible : ${e instanceof Error ? e.message : e}`);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modifier]);

  // Relance depuis l'Historique : on récupère l'audio d'origine et on refait l'analyse dans la même fiche.
  const relanceFaite = useRef<string | null>(null);
  useEffect(() => {
    if (!relance) return;
    // Une seule relance par demande (React peut rejouer cet effet au montage).
    if (relanceFaite.current === relance.id) return;
    relanceFaite.current = relance.id;
    onRelancePrise?.();
    if (phase === 'analyse') { setErreur('Une analyse est déjà en cours : attendez la fin avant de relancer.'); return; }
    if (!relance.fichiers.some((f) => f.kind === 'audio')) return;
    void (async () => {
      try {
        setPhase('analyse');
        // Résultat de l'analyse déjà gardé ? On reprend à l'écriture des partitions.
        const garde = relance.fichiers.find((x) => x.kind === 'analyse');
        let analyse: RawAnalysis | undefined;
        if (garde) {
          setProgression({ fraction: 1, message: 'Reprise : lecture du résultat de l’analyse' });
          try { analyse = JSON.parse(await (await storage.getFile(relance.id, garde)).text()) as RawAnalysis; } catch { analyse = undefined; }
        }
        setProgression({ fraction: 0, message: 'Récupération du morceau original (déjà enregistré)' });
        const f = await audioDeLaFiche(storage, relance);
        if (!f) throw new Error('audio d’origine introuvable');
        setFichier(f);
        setTitre(relance.titre);
        setEnregistre(false);
        setUrlApercu(null);
        await lancer({ id: relance.id, fichier: f, titre: relance.titre, analyse });
      } catch (e) {
        setPhase('choix');
        setErreur(`Relance impossible : ${e instanceof Error ? e.message : e}`);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [relance]);

  function recommencer() {
    if (enFenetre) { enFenetre.onFermer(); return; }
    setEdition(null);
    setPhase('choix'); setFichier(null); setTitre(''); setBrut(null); setSongId(null); setErreur(null);
    setReglages({ instrument: 'auto', mesure: 'auto', decalage: 0, tablature: true, compte: 'non' }); setEnregistrement('non');
    setEnregistre(false); setUrlApercu(null); setMicro('repos');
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
    const aPianoGuitare = score.parts.some((p) => p.family === 'piano' || p.family === 'guitare' || (p.family === 'voix' && !brut.tracks.some((t) => t.source === 'vocals')));
    const courant = partieAffichee === 'tout' ? undefined : partieAffichee;
    const nomCourant = courant ? `${nettoyer(titre)} - ${score.parts.find((p) => p.id === courant)?.name}` : `${nettoyer(titre)}${score.parts.length > 1 ? ' - Conducteur' : ''}`;
    return (
      <section className="nouveau">
        <div className="carte">
          <div className="resultat-entete">
            <h2 className="titre-section">{titre}</h2>
            <button className="bouton bouton-secondaire" onClick={recommencer}>{enFenetre ? 'Fermer' : 'Nouveau morceau'}</button>
          </div>
          <div className="puces">
            <span className="puce">{L.unitsPerBeat === 6 ? `♩. = ${Math.round(L.bpm)}` : `♩ = ${quarterBpm}`}</span>
            <span className="puce">Mesure {L.meter.label}</span>
            <span className="puce">{L.key.label}</span>
            {score.parts.map((p) => <span key={p.id} className="puce puce-instrument">{p.name}</span>)}
            {score.countIn && <span className="puce">Pulsation comptée : {score.countIn.count} temps</span>}
          </div>
          {reglages.compte !== 'non' && !score.countIn && (
            <p className="discret petit">La pulsation comptée au début n’a pas été reconnue : le tempo est estimé d’après la musique. Vous pouvez indiquer le nombre de temps comptés dans « Corriger si besoin ».</p>
          )}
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
                  <option value="voix">Voix (mélodie chantée)</option>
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
            <label>Pulsation comptée au début
              <select value={reglages.compte} onChange={(e) => setReglages({ ...reglages, compte: e.target.value as Reglages['compte'], decalage: 0 })}>
                <option value="non">Non</option>
                <option value="auto">Oui, à retrouver automatiquement</option>
                {['2', '3', '4', '5', '6', '7', '8'].map((n) => <option key={n} value={n}>Oui, {n} temps comptés</option>)}
              </select>
            </label>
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

  const temps = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const microPossible = !microImpossible();
  const reglagesMorceau = (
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
            <option value="voix">Voix</option>
          </select>
        </label>
        <label>Pulsation comptée au début
          <select value={reglages.compte} onChange={(e) => setReglages({ ...reglages, compte: e.target.value as Reglages['compte'] })}>
            <option value="non">Non</option>
            <option value="auto">Oui, à retrouver automatiquement</option>
            {['2', '3', '4', '5', '6', '7', '8'].map((n) => <option key={n} value={n}>Oui, {n} temps comptés</option>)}
          </select>
        </label>
      </div>
      {appareil().ios && (
        <p className="discret petit">
          Sur iPhone et iPad, « Automatique » transcrit sans séparer les instruments : la séparation demande trop de mémoire au
          téléphone, qui risque de couper la page. « Plusieurs instruments » reste possible, à vos risques.
        </p>
      )}
      <button className="bouton" onClick={() => void lancer(edition ? { id: edition.id, fichier: fichier!, titre } : undefined)} disabled={!titre.trim() || !fichier}>{edition ? 'Analyser et mettre à jour la fiche' : 'Analyser et écrire les partitions'}</button>
    </>
  );

  // Enregistrement en cours
  if (micro === 'enregistrement') {
    return (
      <section className="carte nouveau micro-carte" aria-live="polite">
        <span className="micro-badge"><span className="micro-point" aria-hidden="true" />Enregistrement en cours</span>
        <span className="micro-chrono">{temps(secondes)}</span>
        <div className="micro-niveau" role="img" aria-label="Niveau du son">
          {Array.from({ length: 48 }, (_, i) => {
            const v = niveaux[niveaux.length - 48 + i] ?? 0;
            return <span key={i} className={v > 0.85 ? 'fort' : undefined} style={{ height: `${Math.max(6, v * 100)}%` }} />;
          })}
        </div>
        <p className="micro-consigne">
          <strong>Donnez d’abord la pulsation à voix haute</strong> : « 1, 2, 3, 4 » (ou plus, en montant ou en descendant, dans la langue que vous voulez), puis enchaînez sans vous arrêter.
        </p>
        <button type="button" className="micro-stop" onClick={() => void arreterMicro()} aria-label="Arrêter l’enregistrement">
          <svg aria-hidden="true" width="36" height="36" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2" /></svg>
          <span>Arrêter</span>
        </button>
        <button type="button" className="lien" onClick={annulerMicro}>Annuler</button>
        <p className="discret petit">Gardez cette page ouverte · 5 min au plus</p>
      </section>
    );
  }

  // Enregistrement terminé : réécouter, recommencer ou analyser
  if (fichier && enregistre) {
    return (
      <section className="carte nouveau">
        <div className="resultat-entete">
          <h2 className="titre-section">Enregistrement prêt</h2>
          <button type="button" className="bouton bouton-secondaire" onClick={() => void demarrerMicro()}>↺ Recommencer</button>
        </div>
        {edition && !enFenetre && <p className="message message-info">Modification de « {titre} » : l’analyse mettra à jour la même fiche.</p>}
        {urlApercu && <audio className="lecteur" controls src={urlApercu} />}
        {reglagesMorceau}
        {!enFenetre && <button type="button" className="lien" onClick={recommencer}>Importer un fichier à la place</button>}
        {erreur && <p className="message message-erreur">{erreur}</p>}
      </section>
    );
  }

  return (
    <section className="carte nouveau">
      {enFenetre ? null : edition ? (
        <div className="resultat-entete">
          <h2 className="titre-section">Modifier « {titre} »</h2>
          {!enFenetre && <button type="button" className="bouton bouton-secondaire" onClick={recommencer}>← Retour</button>}
        </div>
      ) : (
        <div className="resultat-entete">
          <h2 className="titre-section">Nouveau morceau</h2>
          {onVoirHistorique && <button type="button" className="lien" onClick={onVoirHistorique}>Voir l’historique</button>}
        </div>
      )}
      <div className="sources">
        <label
          className={survol ? 'depot depot-survol' : 'depot'}
          onDragOver={(e) => { e.preventDefault(); setSurvol(true); }}
          onDragLeave={() => setSurvol(false)}
          onDrop={(e) => { e.preventDefault(); setSurvol(false); choisir(e.dataTransfer.files[0]); }}
        >
          <input type="file" accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac,.aac" hidden onChange={(e) => choisir(e.target.files?.[0])} />
          <span className="depot-icone" aria-hidden="true">♪</span>
          {fichier ? <strong>{fichier.name}</strong> : <strong>Importer un fichier</strong>}
          <span className="discret petit">{fichier ? `${(fichier.size / 1e6).toFixed(1)} Mo — touchez pour changer` : 'MP3, WAV, M4A, OGG, FLAC — ou glissez le fichier ici'}</span>
        </label>
        <span className="sources-ou" aria-hidden="true">ou</span>
        <div className="source-micro">
          {micro === 'refuse' || micro === 'aucun' || micro === 'bloque' ? (
            <>
              <span className="micro-rond micro-rond-bloque" aria-hidden="true">
                <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="3" y1="3" x2="21" y2="21" /><path d="M9 9v2a3 3 0 0 0 5.1 2.1" /><path d="M15 9.3V5a3 3 0 0 0-5.9-.6" /><path d="M5 11a7 7 0 0 0 11 5.7" /><line x1="12" y1="18" x2="12" y2="22" /></svg>
              </span>
              <strong>{micro === 'bloque' ? 'Le micro ne fonctionne pas ici' : micro === 'refuse' ? 'Le micro est bloqué' : 'Aucun micro trouvé'}</strong>
              <span className="message message-erreur" role="alert">
                {micro === 'bloque'
                  ? inClaudeArtifact() || micBlockedByPage()
                    ? 'Cette page de démonstration est hébergée par Claude, qui interdit l’accès au micro. L’enregistrement fonctionnera dans la version installée de l’application. En attendant, importez un fichier audio.'
                    : 'Ce navigateur ne permet pas d’enregistrer avec le micro. Essayez Chrome ou Safari à jour, ou importez un fichier audio.'
                  : micro === 'refuse'
                    ? 'L’accès au micro a été refusé. Pour l’autoriser : touchez « aA » dans la barre d’adresse (iPhone) ou le cadenas (Android, ordinateur), puis Micro → Autoriser, et rechargez la page.'
                    : 'Aucun micro n’a été trouvé. Branchez un micro ou vérifiez les réglages de l’appareil.'}
              </span>
              {micro !== 'bloque' && <button type="button" className="bouton bouton-secondaire" onClick={() => void demarrerMicro()}>Réessayer</button>}
            </>
          ) : (
            <>
              <button type="button" className={microPossible ? 'micro-rond' : 'micro-rond micro-rond-indisponible'} onClick={() => void demarrerMicro()} disabled={micro === 'ouverture'} aria-label={edition ? 'Réenregistrer avec le micro' : 'Enregistrer avec le micro'}>
                <svg aria-hidden="true" width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0" /><line x1="12" y1="18" x2="12" y2="22" /><line x1="8" y1="22" x2="16" y2="22" /></svg>
              </button>
              <strong>{edition ? 'Réenregistrer avec le micro' : 'Enregistrer avec le micro'}</strong>
              {microPossible ? (
                <span className="discret petit">
                  {micro === 'ouverture'
                    ? 'Autorisez l’accès au micro dans la fenêtre du navigateur. Si rien ne s’affiche, le micro est bloqué sur cette page.'
                    : 'Comptez la pulsation à voix haute (1, 2, 3, 4…), puis chantez, jouez ou tapez dans les mains · 5 min au plus'}
                </span>
              ) : (
                <span className="message message-info">{micSupported() ? 'Le micro ne fonctionne pas dans cette démo : Claude, qui héberge la page, l’interdit. Il fonctionnera dans la version installée.' : 'Ce navigateur ne permet pas d’enregistrer avec le micro.'}</span>
              )}
            </>
          )}
        </div>
      </div>
      {fichier && reglagesMorceau}
      {erreur && <p className="message message-erreur">{erreur}</p>}
      <p className="discret petit">Le morceau est analysé sur votre appareil. Pour un enregistrement : pièce calme, téléphone posé près de l’instrument ou de la bouche. Lors de la première analyse d’un morceau à plusieurs instruments, un modèle d’environ 170 Mo est téléchargé une seule fois.</p>
    </section>
  );
}
