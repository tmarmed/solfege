// Écran « Nouveau » et écran de modification : c'est le même composant.
// 1. Choix du morceau (fichier ou micro) → 2. analyse → 3. fiche du morceau, avec ses versions.
// La fiche s'ouvre aussi depuis l'Historique (Modifier, Réenregistrer, Relancer), dans une fenêtre.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { analyze, decodeAudio } from '../browser/engine';
import { appareil, journalDebut, journalDetails, journalEfface, journalEtape } from '../browser/journal';
import { micBlockedByPage, micErrorOf, micSupported, openMic } from '../browser/recorder';
import type { MicSession } from '../browser/recorder';
import { renderScore, scoreToPdf } from '../browser/render';
import { inClaudeArtifact, saveFile } from '../browser/save';
import { toMidi } from '../core/midi';
import { toMusicXml } from '../core/musicxml';
import { buildScore } from '../core/pipeline';
import type { RawAnalysis, SeparationMode } from '../core/pipeline';
import type { Score } from '../core/score';
import type { ReglagesVersion, SongRecord, SongStorage, VersionInfo } from '../types';
import {
  MAX_VERSIONS, champsDeVersion, derniereVersion, fichiersDeVersion, heureDeVersion, numeroDuFichier, prefixeVersion, prochainNumero, versionsDe,
} from '../versions';
import { BoutonDouble } from './BoutonDouble';
import { Confirmation } from './Confirmation';
import type { ActionFiche } from './FenetreModification';
import { BoutonMorceauOriginal, ListeFichiers } from './Fichiers';
import { IconeCorbeille, IconeDrapeau, IconeFermer, IconeFichier, IconeMicro, IconeRelancer } from './Icones';
import { Navette } from './Navette';
import { Visionneuse } from './Visionneuse';
import type { OuvertureVisionneuse } from './Visionneuse';

interface Props {
  storage: SongStorage;
  onSongChanged: () => void;
  onVoirHistorique?: () => void;
  /** Morceau de l'Historique à ouvrir, et ce qu'il faut faire en l'ouvrant. */
  ouvrir?: { chanson: SongRecord; action: ActionFiche } | null;
  /** Morceau qui vient de s'ouvrir dans la fenêtre de l'Historique : l'onglet Nouveau le lâche s'il l'affichait. */
  ouvertAilleurs?: string | null;
  /** Affiché dans la fenêtre de modification de l'Historique (et non dans l'onglet Nouveau). */
  enFenetre?: { onFermer: () => void; onOccupe?: (occupe: boolean) => void; avis?: string | null; onTermine: () => void };
}

type Phase = 'choix' | 'analyse' | 'fiche';
type Reglages = Omit<ReglagesVersion, 'mode'>;
type EtatMicro = 'repos' | 'ouverture' | 'enregistrement' | 'refuse' | 'aucun' | 'bloque';

const REGLAGES_DEFAUT: Reglages = { instrument: 'auto', mesure: 'auto', decalage: 0, tablature: true, compte: 'non' };
/** Réglages de départ de tout nouvel audio (fichier, enregistrement, réenregistrement) : tout en automatique. */
const REGLAGES_DEPART: Reglages = { ...REGLAGES_DEFAUT, compte: 'auto' };
const compteDe = (c: Reglages['compte']): 'auto' | number | undefined => (c === 'non' ? undefined : c === 'auto' ? 'auto' : Number(c));
const optionsScore = (r: Reglages, titre: string) => ({
  title: titre || 'Morceau',
  instrument: r.instrument,
  beatsPerMeasure: r.mesure === 'auto' ? undefined : Number(r.mesure),
  downbeatShift: r.decalage,
  tablature: r.tablature,
  countIn: compteDe(r.compte),
});
/** Réglages comparables (pour savoir s'ils ont changé depuis ceux de la version affichée). */
const cleReglages = (r: Reglages, mode: SeparationMode) => JSON.stringify({ ...REGLAGES_DEFAUT, ...r, mode });

const nettoyer = (nom: string) => nom.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Morceau';
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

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

/** Le micro ne peut pas marcher sur cette page (démo hébergée par Claude, ou navigateur sans micro). */
const microImpossible = () => inClaudeArtifact() || micBlockedByPage() || !micSupported();

/** Message à afficher quand le micro ne marche pas (même texte sur l'écran de choix et sur la fiche). */
function problemeMicro(etat: EtatMicro): { titre: string; texte: string } | null {
  if (etat === 'bloque') {
    return {
      titre: 'Le micro ne fonctionne pas ici',
      texte: inClaudeArtifact() || micBlockedByPage()
        ? 'Cette page de démonstration est hébergée par Claude, qui interdit l’accès au micro. L’enregistrement fonctionnera dans la version installée de l’application. En attendant, importez un fichier audio.'
        : 'Ce navigateur ne permet pas d’enregistrer avec le micro. Essayez Chrome ou Safari à jour, ou importez un fichier audio.',
    };
  }
  if (etat === 'refuse') {
    return { titre: 'Le micro est bloqué', texte: 'L’accès au micro a été refusé. Pour l’autoriser : touchez « aA » dans la barre d’adresse (iPhone) ou le cadenas (Android, ordinateur), puis Micro → Autoriser, et rechargez la page.' };
  }
  if (etat === 'aucun') return { titre: 'Aucun micro trouvé', texte: 'Aucun micro n’a été trouvé. Branchez un micro ou vérifiez les réglages de l’appareil.' };
  return null;
}

/** « Les 2 autres versions sont… » / « L’autre version est… » (après ou avant « Finaliser »). */
function autresVersions(n: number, drive: boolean, avant = false): string {
  const sujet = n > 1 ? `Les ${n} autres versions` : 'L’autre version';
  const pluriel = n > 1;
  if (drive) return `${sujet} ${avant ? (pluriel ? 'partent' : 'part') : (pluriel ? 'sont' : 'est')} dans la corbeille du Drive (récupérable${pluriel ? 's' : ''} 30 jours).`;
  return `${sujet} ${avant ? (pluriel ? 'sont' : 'est') : (pluriel ? 'ont été' : 'a été')} supprimée${pluriel ? 's' : ''}.`;
}

/** Audio d'une version, en fichier (nom d'origine, sans le préfixe « V2 - »). */
async function audioDeVersion(storage: SongStorage, chanson: SongRecord, numero: number): Promise<File> {
  const audio = fichiersDeVersion(chanson, numero).find((f) => f.kind === 'audio');
  if (!audio) throw new Error('l’audio de cette version est introuvable');
  const blob = await storage.getFile(chanson.id, audio);
  return new File([blob], audio.name.replace(/^V\d+ - /, ''), { type: blob.type });
}

/** Ce qu'il faut pour lancer une analyse. */
interface Lancement {
  fichier: File;
  titre: string;
  /** Morceau existant ; absent = nouveau morceau. */
  chanson?: SongRecord;
  /** Version à compléter (relance après une erreur) ; absent = nouvelle version. */
  numero?: number;
  /** D'où vient la nouvelle version (affiché sous la navette). */
  origine?: string;
  /** Analyse déjà faite : on ne refait que les partitions. */
  analyse?: RawAnalysis;
  dureeSecondes?: number;
}

interface Sauvegarde {
  s: Score;
  id: string;
  base: string;
  numero: number;
  versions: VersionInfo[];
  reglages: ReglagesVersion;
}

export function Nouveau({ storage, onSongChanged, onVoirHistorique, ouvrir, ouvertAilleurs, enFenetre }: Props) {
  const [phase, setPhase] = useState<Phase>('choix');
  // Audio en attente d'analyse (fichier choisi ou enregistrement du micro).
  const [fichier, setFichier] = useState<File | null>(null);
  /** Un nouvel audio est prêt : on l'écoute et on lance l'analyse. */
  const [pret, setPret] = useState(false);
  const [depuisMicro, setDepuisMicro] = useState(false);
  const [micro, setMicro] = useState<EtatMicro>('repos');
  const [secondes, setSecondes] = useState(0);
  const [niveaux, setNiveaux] = useState<number[]>([]);
  const [urlApercu, setUrlApercu] = useState<string | null>(null);
  const session = useRef<MicSession | null>(null);
  const minuteries = useRef<number[]>([]);
  const [titre, setTitre] = useState('');
  const [mode, setMode] = useState<SeparationMode>('auto');
  const [reglages, setReglages] = useState<Reglages>(REGLAGES_DEPART);
  const [progression, setProgression] = useState({ fraction: 0, message: '' });
  const [erreur, setErreur] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [survol, setSurvol] = useState(false);
  const [visio, setVisio] = useState<OuvertureVisionneuse | null>(null);
  const fermerVisio = useCallback(() => setVisio(null), []);
  const zonePartition = useRef<HTMLDivElement>(null);

  // Fiche du morceau et version affichée
  const [chanson, setChanson] = useState<SongRecord | null>(null);
  const [numeroVu, setNumeroVu] = useState<number | null>(null);
  const [brut, setBrut] = useState<RawAnalysis | null>(null);
  const [chargementVersion, setChargementVersion] = useState(false);
  const [reglagesVersion, setReglagesVersion] = useState('');
  const [partie, setPartie] = useState<string>('tout');
  const [enregistrement, setEnregistrement] = useState<'non' | 'encours' | 'fait' | 'erreur'>('non');
  const [confirmation, setConfirmation] = useState<null | 'version' | 'piece' | 'finaliser'>(null);
  const [action, setAction] = useState(false);
  /** Résultats d'analyse déjà lus, par « morceau#version ». */
  const analyses = useRef(new Map<string, RawAnalysis>());
  // Fiche ouverte, lue par les minuteries du micro (qui gardent l'état du moment où elles ont démarré).
  const chansonCourante = useRef<SongRecord | null>(null);
  chansonCourante.current = chanson;
  const aReessayer = useRef<Sauvegarde | null>(null);

  const occupe = phase === 'analyse' || enregistrement === 'encours' || action || micro === 'enregistrement';
  const signalerOccupe = enFenetre?.onOccupe;
  useEffect(() => { signalerOccupe?.(occupe); }, [occupe, signalerOccupe]);

  const versions = chanson ? versionsDe(chanson) : [];
  const position = versions.findIndex((v) => v.numero === numeroVu) + 1;
  const versionVue: VersionInfo | undefined = versions[position - 1];
  const fichiersVus = chanson && versionVue ? fichiersDeVersion(chanson, versionVue.numero) : [];
  const audioVu = fichiersVus.find((f) => f.kind === 'audio');
  const aDesPartitions = fichiersVus.some((f) => f.kind === 'pdf' || f.kind === 'musicxml');
  const plein = versions.length >= MAX_VERSIONS;
  /** Les réglages affichés ne sont plus ceux de la version : l'aperçu n'appartient à aucune version. */
  const modifie = phase === 'fiche' && !!versionVue && reglagesVersion !== cleReglages(reglages, mode);
  /** Version demandée avec la navette alors que des réglages ne sont pas enregistrés. */
  const [allerVers, setAllerVers] = useState<number | null>(null);
  const aller = (p: number) => { setAllerVers(null); setInfo(null); setErreur(null); setNumeroVu(versions[p - 1].numero); };

  const score: Score | null = useMemo(() => {
    if (!brut) return null;
    try {
      return buildScore(brut, optionsScore(reglages, titre));
    } catch (e) {
      console.error(e);
      return null;
    }
  }, [brut, reglages, titre]);

  const partieAffichee = score && (partie === 'tout' || score.parts.some((p) => p.id === partie)) ? partie : 'tout';

  // Version affichée : ses réglages, et son résultat d'analyse s'il a été gardé.
  useEffect(() => {
    if (!chanson || numeroVu === null) return;
    const v = versionsDe(chanson).find((x) => x.numero === numeroVu);
    if (!v) return;
    const { mode: m, ...r } = { ...REGLAGES_DEFAUT, ...(v.reglages ?? {}) } as ReglagesVersion;
    setReglages(r);
    setMode(m ?? 'auto');
    setReglagesVersion(cleReglages(r, m ?? 'auto'));
    const cle = `${chanson.id}#${v.numero}`;
    const connue = analyses.current.get(cle);
    if (connue) { setBrut(connue); setChargementVersion(false); return; }
    setBrut(null);
    const fichierAnalyse = fichiersDeVersion(chanson, v.numero).find((f) => f.kind === 'analyse');
    if (!fichierAnalyse) { setChargementVersion(false); return; }
    let annule = false;
    setChargementVersion(true);
    void storage.getFile(chanson.id, fichierAnalyse)
      .then(async (b) => {
        const raw = JSON.parse(await b.text()) as RawAnalysis;
        analyses.current.set(cle, raw);
        if (!annule) setBrut(raw);
      })
      .catch(() => { /* sans analyse : on montre les partitions enregistrées */ })
      .finally(() => { if (!annule) setChargementVersion(false); });
    return () => { annule = true; };
  }, [chanson, numeroVu, storage]);

  useEffect(() => {
    if (phase !== 'fiche' || !score || !zonePartition.current) return;
    const xml = toMusicXml(score, partieAffichee === 'tout' ? undefined : partieAffichee);
    void renderScore(zonePartition.current, xml).catch((e) => setErreur(`Affichage de la partition impossible : ${message(e)}`));
  }, [phase, score, partieAffichee, pret, micro]);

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
    const m = await saveFile(blob, nom);
    if (m) setErreur(m);
  }

  // ---------------------------------------------------------------- Micro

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
      const audio = await s.stop();
      const quand = new Date().toLocaleString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
      const nom = `Enregistrement du ${quand}`.replace(/[:/]/g, 'h').replace(/\s+/g, ' ');
      const f = new File([audio], `${nom}.${audio.name.split('.').pop()}`, { type: audio.type });
      setFichier(f);
      if (!chansonCourante.current) setTitre(nom);
      setPret(true);
      setDepuisMicro(true);
      // Même règle pour un premier enregistrement et un réenregistrement : tout en automatique,
      // l'utilisateur précise s'il le veut avant de lancer l'analyse.
      setReglages(REGLAGES_DEPART);
      setMode('auto');
      setUrlApercu(URL.createObjectURL(f));
      setMicro('repos');
    } catch (e) {
      setErreur(message(e));
      setMicro('repos');
    }
  }

  function annulerMicro() {
    arreterMinuteries();
    session.current?.close();
    session.current = null;
    setMicro('repos');
  }

  async function demarrerMicro() {
    setErreur(null);
    setInfo(null);
    if (microImpossible()) { setMicro('bloque'); return; }
    if (chanson && plein) { setErreur(`${MAX_VERSIONS} versions au plus : supprimez-en une avant d’en enregistrer une nouvelle.`); return; }
    setPret(false);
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
    setMicro('repos');
    setErreur(null);
    setInfo(null);
    setFichier(f);
    setDepuisMicro(false);
    setReglages(REGLAGES_DEPART);
    setMode('auto');
    if (chanson) {
      // Sur la fiche : le nouveau fichier deviendra une nouvelle version.
      if (plein) { setErreur(`${MAX_VERSIONS} versions au plus : supprimez-en une avant d’en ajouter une nouvelle.`); setFichier(null); return; }
      setPret(true);
      setUrlApercu(URL.createObjectURL(f));
    } else {
      setPret(false);
      setUrlApercu(null);
      setTitre(nettoyer(f.name.replace(/\.[a-z0-9]+$/i, '')));
    }
  }

  // ---------------------------------------------------------------- Analyse et versions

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

  /** Recharge la fiche depuis le stockage et affiche la version demandée (la dernière par défaut). */
  async function afficher(id: string, numero?: number) {
    const c = (await storage.listSongs()).find((x) => x.id === id);
    if (!c) throw new Error('ce morceau n’est plus dans l’historique');
    setChanson(c);
    setTitre(c.titre);
    setNumeroVu(numero ?? derniereVersion(c).numero);
    setPhase('fiche');
    return c;
  }

  async function enregistrer(ctx: Sauvegarde): Promise<boolean> {
    aReessayer.current = ctx;
    setEnregistrement('encours');
    try {
      for (const f of await fabriquer(ctx.s, ctx.base)) {
        await storage.addFile(ctx.id, { ...f, name: `${prefixeVersion(ctx.numero)}${f.name}`, version: ctx.numero });
      }
      const L = ctx.s.layout;
      const meta = {
        tempo: Math.round(L.unitsPerBeat === 6 ? L.bpm * 1.5 : L.bpm),
        tonalite: L.key.label,
        mesure: L.meter.label,
        instruments: ctx.s.parts.map((p) => p.name),
      };
      const versionsFinies = ctx.versions.map((v) => (v.numero === ctx.numero ? { ...v, ...meta, reglages: ctx.reglages } : v));
      const estDerniere = versionsFinies[versionsFinies.length - 1]?.numero === ctx.numero;
      await storage.updateSong(ctx.id, { statut: 'termine', etape: undefined, erreur: undefined, versions: versionsFinies, ...(estDerniere ? meta : {}) });
      noterEnCours(ctx.id, false);
      aReessayer.current = null;
      setEnregistrement('fait');
      await afficher(ctx.id, ctx.numero);
      onSongChanged();
      return true;
    } catch (e) {
      setEnregistrement('erreur');
      setErreur(`Enregistrement impossible : ${message(e)}`);
      onSongChanged();
      return false;
    }
  }

  async function lancer(l: Lancement) {
    // Sur iPhone et iPad, la séparation des instruments demande trop de mémoire : le navigateur coupe
    // la page. En « Automatique », on transcrit donc sans séparer (on peut toujours la forcer).
    const modeEffectif: SeparationMode = mode === 'auto' && appareil().ios ? 'solo' : mode;
    const reg: ReglagesVersion = { ...reglages, mode };
    setPhase('analyse');
    setErreur(null);
    setInfo(null);
    setEnregistrement('non');
    setPret(false);
    let id: string | null = l.chanson?.id ?? null;
    let etape = 'Démarrage';
    const avancer = (fraction: number, texte: string) => {
      etape = texte;
      setProgression({ fraction, message: texte });
      if (id) journalEtape(id, texte);
    };
    avancer(0, 'Préparation');
    try {
      await storage.prepare?.().catch(() => {});
      let numero: number;
      let versions: VersionInfo[];
      if (!l.chanson) {
        avancer(0, 'Enregistrement du morceau original');
        const c = await storage.createSong(l.titre, l.fichier, l.fichier.name);
        id = c.id;
        numero = 1;
        versions = [{ numero, date: c.date, origine: l.origine ?? 'première analyse', reglages: reg }];
      } else if (l.numero !== undefined) {
        numero = l.numero;
        versions = versionsDe(l.chanson).map((v) => (v.numero === numero ? { ...v, reglages: reg } : v));
      } else {
        const existantes = versionsDe(l.chanson);
        if (existantes.length >= MAX_VERSIONS) throw new Error(`${MAX_VERSIONS} versions au plus : supprimez-en une avant d’en créer une nouvelle.`);
        numero = prochainNumero(l.chanson);
        avancer(0, `Enregistrement de l’audio de la version ${existantes.length + 1}`);
        await storage.addFile(l.chanson.id, { name: `${prefixeVersion(numero)}${l.fichier.name}`, kind: 'audio', version: numero, blob: l.fichier });
        versions = [...existantes, { numero, date: new Date().toISOString(), origine: l.origine ?? 'nouvel enregistrement', reglages: reg, dureeSecondes: l.dureeSecondes }];
      }
      const idCourant = id!;
      noterEnCours(idCourant, true);
      journalDebut(idCourant, modeEffectif === 'solo' ? 'un seul instrument' : modeEffectif === 'groupe' ? 'plusieurs instruments' : 'automatique');
      let raw = l.analyse;
      if (!raw) {
        avancer(0, 'Lecture du fichier audio');
        const audio = await decodeAudio(l.fichier);
        const duree = Math.round(audio.durationSeconds);
        versions = versions.map((v) => (v.numero === numero ? { ...v, dureeSecondes: duree } : v));
        await storage.updateSong(idCourant, { statut: 'analyse', etape: 'Démarrage', erreur: undefined, versions, dureeSecondes: duree });
        onSongChanged();
        let dernier = 0;
        ({ raw } = await analyze(audio, modeEffectif, (fraction, texte) => {
          avancer(fraction, texte);
          const now = Date.now();
          if (now - dernier > 1500) { dernier = now; void storage.updateSong(idCourant, { etape: `${texte} (${Math.round(fraction * 100)} %)` }).catch(() => {}); }
        }));
        if (!raw.tracks.some((t) => t.notes.length)) throw new Error('Aucune note n’a été reconnue dans ce morceau.');
        // Le résultat de l'écoute est gardé : une relance ou de nouveaux réglages repartiront d'ici.
        avancer(1, 'Sauvegarde du résultat de l’analyse');
        await storage.addFile(idCourant, {
          name: `${prefixeVersion(numero)}analyse.json`, kind: 'analyse', version: numero, blob: new Blob([JSON.stringify(raw)], { type: 'application/json' }),
        }).catch(() => {});
      } else {
        journalEtape(idCourant, 'Analyse déjà faite : écriture des partitions');
        // Nouvelle version née de nouveaux réglages : elle garde sa propre copie du résultat de l'écoute.
        if (l.numero === undefined) {
          await storage.addFile(idCourant, {
            name: `${prefixeVersion(numero)}analyse.json`, kind: 'analyse', version: numero, blob: new Blob([JSON.stringify(raw)], { type: 'application/json' }),
          }).catch(() => {});
        }
        await storage.updateSong(idCourant, {
          statut: 'analyse', etape: 'Écriture des partitions', erreur: undefined, versions,
          ...(l.dureeSecondes !== undefined ? { dureeSecondes: l.dureeSecondes } : {}),
        });
        onSongChanged();
      }
      analyses.current.set(`${idCourant}#${numero}`, raw);
      avancer(1, 'Écriture des partitions');
      const s = buildScore(raw, optionsScore(reg, l.titre));
      setPartie('tout');
      // La fiche s'affiche tout de suite (nouvelle version), pendant l'enregistrement des partitions.
      await afficher(idCourant, numero);
      setInfo(versions.length > 1 ? `Nouvelle analyse ajoutée : version ${versions.length}. Les versions précédentes restent accessibles avec ‹.` : null);
      const ok = await enregistrer({ s, id: idCourant, base: nettoyer(l.titre), numero, versions, reglages: reg });
      if (ok && versions.length === 1) setInfo(enFenetre ? 'Partitions enregistrées.' : 'Partitions enregistrées. Retrouvez-les aussi dans l’onglet Historique.');
      journalEfface(idCourant);
    } catch (e) {
      const brutMessage = message(e);
      const technique = e instanceof Error && e.stack ? `Détail technique : ${e.name} — ${e.stack.split('\n').slice(0, 3).join(' | ')}` : '';
      const detail = `${brutMessage}\nÉtape en cours : « ${etape} ».\n${journalDetails(id, technique ? [technique] : [])}`;
      if (id) {
        await storage.updateSong(id, { statut: 'erreur', erreur: detail, etape: undefined }).catch(() => {});
        noterEnCours(id, false);
        onSongChanged();
      }
      // Sur un morceau existant, on revient sur sa fiche ; sinon, à l'écran de choix.
      if (id && l.chanson) await afficher(id).catch(() => setPhase('choix'));
      else setPhase('choix');
      setErreur(brutMessage);
    }
  }

  /** Relance l'analyse d'une version restée en erreur : même version, à partir de la dernière étape faite. */
  async function relancerVersion(c: SongRecord, numero: number) {
    setPhase('analyse');
    setErreur(null);
    try {
      await storage.prepare?.().catch(() => {});
      const garde = fichiersDeVersion(c, numero).find((x) => x.kind === 'analyse');
      let analyse: RawAnalysis | undefined;
      if (garde) {
        setProgression({ fraction: 1, message: 'Reprise : lecture du résultat de l’analyse' });
        try { analyse = JSON.parse(await (await storage.getFile(c.id, garde)).text()) as RawAnalysis; } catch { analyse = undefined; }
      }
      setProgression({ fraction: 0, message: 'Récupération du morceau original (déjà enregistré)' });
      const f = await audioDeVersion(storage, c, numero);
      await lancer({ fichier: f, titre: c.titre, chanson: c, numero, analyse });
    } catch (e) {
      setErreur(`Relance impossible : ${message(e)}`);
      setPhase('fiche');
    }
  }

  /** « Relancer avec ces réglages » : une nouvelle version, sans refaire l'écoute si l'analyse est gardée. */
  async function relancerReglages() {
    if (!chanson || !versionVue) return;
    setPhase('analyse');
    setProgression({ fraction: 0, message: 'Récupération du morceau original (déjà enregistré)' });
    try {
      await storage.prepare?.().catch(() => {});
      const f = await audioDeVersion(storage, chanson, versionVue.numero);
      const memeEcoute = brut && (versionVue.reglages?.mode ?? 'auto') === mode;
      await lancer({ fichier: f, titre: chanson.titre, chanson, origine: 'nouveaux réglages', analyse: memeEcoute ? brut : undefined, dureeSecondes: versionVue.dureeSecondes });
    } catch (e) {
      setErreur(`Impossible de relancer : ${message(e)}`);
      setPhase('fiche');
    }
  }

  async function supprimerVersion() {
    if (!chanson || !versionVue || versions.length < 2) return;
    setAction(true);
    try {
      const restantes = versions.filter((v) => v.numero !== versionVue.numero);
      await storage.deleteFiles(chanson.id, fichiersVus);
      const nouvelleDerniere = restantes[restantes.length - 1];
      const etaitDerniere = position === versions.length;
      await storage.updateSong(chanson.id, {
        versions: restantes,
        ...(etaitDerniere ? champsDeVersion(nouvelleDerniere) : {}),
        // La version en erreur supprimée était la dernière : le morceau redevient « Terminé ».
        ...(etaitDerniere && chanson.statut === 'erreur' ? { statut: 'termine' as const, erreur: undefined } : {}),
      });
      analyses.current.delete(`${chanson.id}#${versionVue.numero}`);
      await afficher(chanson.id, restantes[Math.min(position, restantes.length) - 1].numero);
      setInfo(`La version ${position} a été supprimée.`);
      onSongChanged();
    } catch (e) {
      setErreur(`Suppression impossible : ${message(e)}`);
    }
    setAction(false);
    setConfirmation(null);
  }

  async function finaliser() {
    if (!chanson || !versionVue) return;
    setAction(true);
    try {
      const autres = chanson.fichiers.filter((f) => numeroDuFichier(f) !== versionVue.numero);
      if (autres.length) await storage.deleteFiles(chanson.id, autres);
      // La version finale devient la version 1 : ses fichiers perdent leur préfixe « V3 - ».
      if (versionVue.numero !== 1) {
        await storage.renameFiles(chanson.id, fichiersVus.map((f) => ({ fichier: f, name: f.name.replace(/^V\d+ - /, ''), version: 1 })));
        analyses.current.delete(`${chanson.id}#${versionVue.numero}`);
      }
      await storage.updateSong(chanson.id, { versions: [{ ...versionVue, numero: 1 }], ...champsDeVersion(versionVue), statut: 'termine', erreur: undefined, etape: undefined });
      onSongChanged();
      setAction(false);
      setConfirmation(null);
      // Le morceau est fini : retour à la liste (l'Historique), là où on était parti.
      terminer();
    } catch (e) {
      setErreur(`Finalisation impossible : ${message(e)}`);
      setAction(false);
      setConfirmation(null);
    }
  }

  async function supprimerPiece() {
    if (!chanson) return;
    setAction(true);
    try {
      await storage.deleteSong(chanson.id);
      onSongChanged();
      setAction(false);
      setConfirmation(null);
      terminer();
    } catch (e) {
      setErreur(`Suppression impossible : ${message(e)}`);
      setAction(false);
      setConfirmation(null);
    }
  }

  // Ouverture depuis l'Historique : la fiche du morceau, puis le micro (Réenregistrer) ou la relance.
  const ouvertureFaite = useRef<SongRecord | null>(null);
  useEffect(() => {
    if (!ouvrir || ouvertureFaite.current === ouvrir.chanson) return;
    ouvertureFaite.current = ouvrir.chanson;
    const c = ouvrir.chanson;
    setChanson(c);
    setTitre(c.titre);
    setNumeroVu(derniereVersion(c).numero);
    setPhase('fiche');
    if (ouvrir.action === 'reenregistrer') {
      if (versionsDe(c).length >= MAX_VERSIONS) setErreur(`${MAX_VERSIONS} versions au plus : supprimez-en une avant d’en enregistrer une nouvelle.`);
      else void demarrerMicro();
    }
    if (ouvrir.action === 'relancer') void relancerVersion(c, derniereVersion(c).numero);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ouvrir]);

  // Le même morceau s'ouvre dans la fenêtre de l'Historique : l'onglet Nouveau le lâche (un seul écran par morceau).
  const idAffiche = chanson?.id;
  useEffect(() => {
    if (enFenetre || !ouvertAilleurs || ouvertAilleurs !== idAffiche || occupe) return;
    recommencer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ouvertAilleurs]);

  function recommencer() {
    if (enFenetre) { enFenetre.onFermer(); return; }
    setPhase('choix'); setFichier(null); setTitre(''); setBrut(null); setChanson(null); setNumeroVu(null); setErreur(null); setInfo(null);
    setReglages(REGLAGES_DEPART); setMode('auto'); setEnregistrement('non');
    setPret(false); setUrlApercu(null); setMicro('repos');
  }

  /** Fin du travail sur le morceau (finalisé ou supprimé) : retour à la liste, là où on était parti. */
  function terminer() {
    if (enFenetre) { enFenetre.onTermine(); return; }
    recommencer();
    onVoirHistorique?.();
  }

  /** Revient sur la fiche sans analyser le nouvel audio. */
  function annulerNouvelAudio() {
    setPret(false); setFichier(null); setUrlApercu(null);
    if (chanson && versionVue) {
      const { mode: m, ...r } = { ...REGLAGES_DEFAUT, ...(versionVue.reglages ?? {}) } as ReglagesVersion;
      setReglages(r);
      setMode(m ?? 'auto');
    }
  }

  // ---------------------------------------------------------------- Affichage

  const temps = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const navette = chanson && versionVue ? (
    <Navette
      position={position}
      total={versions.length}
      detail={[heureDeVersion(versionVue.date), versionVue.origine].filter(Boolean).join(' · ')}
      onAller={(p) => (modifie ? setAllerVers(p) : aller(p))}
      desactive={phase !== 'fiche' || occupe || pret}
    />
  ) : null;

  const reglagesMorceau = (
    <>
      <div className="reglages">
        {!chanson && (
          <label>Titre
            <input type="text" value={titre} onChange={(e) => setTitre(e.target.value)} />
          </label>
        )}
        <label>Type de morceau
          <select value={mode} onChange={(e) => setMode(e.target.value as SeparationMode)}>
            <option value="auto">Automatique</option>
            <option value="solo">Un seul instrument (rapide)</option>
            <option value="groupe">Plusieurs instruments (séparation)</option>
          </select>
        </label>
        <label>Instrument principal
          <select value={reglages.instrument} onChange={(e) => setReglages({ ...reglages, instrument: e.target.value as Reglages['instrument'] })}>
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
      <button
        className="bouton"
        onClick={() => fichier && void lancer({ fichier, titre: chanson?.titre ?? nettoyer(titre), chanson: chanson ?? undefined, origine: chanson ? (depuisMicro ? 'réenregistrement' : 'nouveau fichier') : undefined })}
        disabled={!fichier || (!chanson && !titre.trim()) || (!!chanson && plein)}
      >
        {chanson ? `Analyser : créer la version ${versions.length + 1}` : 'Analyser et écrire les partitions'}
      </button>
    </>
  );

  let contenu: ReactNode;

  if (phase === 'analyse') {
    contenu = (
      <section className="carte nouveau">
        <h2 className="titre-section">Analyse de « {chanson?.titre ?? titre} »</h2>
        <div className="barre" role="progressbar" aria-valuenow={Math.round(progression.fraction * 100)} aria-valuemin={0} aria-valuemax={100}>
          <div className="barre-plein" style={{ width: `${Math.max(2, progression.fraction * 100)}%` }} />
        </div>
        <p className="etape"><span className="roue" aria-hidden="true" /> {progression.message || 'Analyse en cours'} — {Math.round(progression.fraction * 100)} %</p>
        <p className="discret petit">L’analyse se fait sur cet appareil : gardez cette page ouverte. Un morceau complet avec plusieurs instruments peut prendre plusieurs minutes.</p>
      </section>
    );
  } else if (micro === 'enregistrement') {
    contenu = (
      <section className="carte nouveau micro-carte" aria-live="polite">
        <span className="micro-badge"><span className="micro-point" aria-hidden="true" />{chanson ? `Enregistrement de la version ${versions.length + 1}` : 'Enregistrement en cours'}</span>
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
  } else if (fichier && pret) {
    // Nouvel audio prêt : réécouter, recommencer ou analyser
    contenu = (
      <section className="carte nouveau">
        <div className="resultat-entete">
          <h2 className="titre-section">{depuisMicro ? 'Enregistrement prêt' : 'Nouveau fichier prêt'}</h2>
          {depuisMicro && <button type="button" className="bouton bouton-secondaire" onClick={() => void demarrerMicro()}>↺ Recommencer</button>}
        </div>
        {chanson && <p className="message message-info">Il deviendra la version {versions.length + 1} de « {chanson.titre} ». Les versions précédentes sont gardées.</p>}
        {!depuisMicro && <p className="discret petit">{fichier.name}</p>}
        {urlApercu && <audio className="lecteur" controls src={urlApercu} />}
        {reglagesMorceau}
        {chanson
          ? <button type="button" className="lien" onClick={annulerNouvelAudio}>Annuler et revenir à la fiche</button>
          : <button type="button" className="lien" onClick={recommencer}>Importer un fichier à la place</button>}
        {erreur && <p className="message message-erreur">{erreur}</p>}
      </section>
    );
  } else if (phase === 'fiche' && chanson && versionVue) {
    contenu = fiche();
  } else {
    contenu = choix();
  }

  if (!enFenetre) return contenu;
  return (
    <>
      <div className="fenetre-entete">
        <span className="fenetre-titre">Modifier le morceau</span>
        {navette}
        <button type="button" className="visio-bouton-carre fenetre-fermer" aria-label="Fermer" onClick={enFenetre.onFermer}>
          <IconeFermer />
        </button>
      </div>
      {enFenetre.avis && <p className="message message-info fenetre-avis" role="alert">{enFenetre.avis}</p>}
      <div className="fenetre-corps">{contenu}</div>
    </>
  );

  // ---------------------------------------------------------------- Fiche du morceau (une version)

  function fiche() {
    if (!chanson || !versionVue) return null;
    const derniere = position === versions.length;
    const enErreur = chanson.statut === 'erreur' && derniere;
    const probleme = problemeMicro(micro);
    const L = score?.layout;
    const quarterBpm = L ? Math.round(L.unitsPerBeat === 6 ? L.bpm * 1.5 : L.bpm) : versionVue.tempo;
    const aPianoGuitare = !score || score.parts.some((p) => p.family === 'piano' || p.family === 'guitare' || (p.family === 'voix' && !brut?.tracks.some((t) => t.source === 'vocals')));
    const courant = partieAffichee === 'tout' ? undefined : partieAffichee;
    const base = `${prefixeVersion(versionVue.numero)}${nettoyer(chanson.titre)}`;
    const nomCourant = score ? (courant ? `${base} - ${score.parts.find((p) => p.id === courant)?.name}` : `${base}${score.parts.length > 1 ? ' - Conducteur' : ''}`) : base;
    const bloque = occupe;

    return (
      <section className="nouveau fiche">
        {!enFenetre && navette && <div className="carte fiche-navette">{navette}</div>}
        <div className="carte">
          <div className="resultat-entete">
            <h2 className="titre-section">{chanson.titre}</h2>
            {!enFenetre && <button className="bouton bouton-secondaire" onClick={recommencer} disabled={bloque}>Nouveau morceau</button>}
          </div>
          {info && <p className="message message-succes" role="status">{info}</p>}
          {modifie && (
            <p className="message message-info" role="status">
              <strong>Aperçu non enregistré.</strong> Ces réglages ne font partie d’aucune version : « Relancer avec ces réglages » en crée une.
            </p>
          )}
          {!derniere && !info && !modifie && (
            <p className="message message-info" role="status">
              <strong>Vous regardez la version {position} sur {versions.length}.</strong> Rien n’est perdu : utilisez ‹ › pour comparer.
            </p>
          )}
          <div className="puces">
            {L ? (
              <>
                <span className="puce">{L.unitsPerBeat === 6 ? `♩. = ${Math.round(L.bpm)}` : `♩ = ${quarterBpm}`}</span>
                <span className="puce">Mesure {L.meter.label}</span>
                <span className="puce">{L.key.label}</span>
                {score!.parts.map((p) => <span key={p.id} className="puce puce-instrument">{p.name}</span>)}
                {score!.countIn && <span className="puce">Pulsation comptée : {score!.countIn.count} temps</span>}
              </>
            ) : (
              <>
                {versionVue.tempo !== undefined && <span className="puce">♩ = {versionVue.tempo}</span>}
                {versionVue.mesure && <span className="puce">Mesure {versionVue.mesure}</span>}
                {versionVue.tonalite && <span className="puce">{versionVue.tonalite}</span>}
                {(versionVue.instruments ?? []).map((n) => <span key={n} className="puce puce-instrument">{n}</span>)}
              </>
            )}
          </div>
          {score && reglages.compte !== 'non' && reglages.compte !== 'auto' && !score.countIn && (
            <p className="discret petit">La pulsation comptée au début n’a pas été reconnue : le tempo est estimé d’après la musique. Vous pouvez indiquer le nombre de temps comptés dans « Corriger si besoin ».</p>
          )}
          <div className="fiche-sources">
            {audioVu && <BoutonMorceauOriginal storage={storage} songId={chanson.id} titre={chanson.titre} audio={audioVu} onErreur={setErreur} />}
            <div className="fiche-sources-boutons">
              <button type="button" className="bouton bouton-secondaire" onClick={() => void demarrerMicro()} disabled={bloque || micro === 'ouverture'}>
                <IconeMicro /> Réenregistrer
              </button>
              <label className={bloque ? 'bouton bouton-secondaire desactive' : 'bouton bouton-secondaire'}>
                <input type="file" accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac,.aac" hidden disabled={bloque} onChange={(e) => { choisir(e.target.files?.[0]); e.target.value = ''; }} />
                <IconeFichier /> Changer de fichier
              </label>
            </div>
          </div>
          {micro === 'ouverture' && <p className="discret petit">Autorisez l’accès au micro dans la fenêtre du navigateur. Si rien ne s’affiche, le micro est bloqué sur cette page.</p>}
          {probleme && <p className="message message-erreur" role="alert"><strong>{probleme.titre}.</strong> {probleme.texte}</p>}
          {plein && <p className="discret petit">{MAX_VERSIONS} versions au plus : supprimez-en une pour en créer une nouvelle.</p>}
          {enregistrement === 'encours' && <p className="etape"><span className="roue" aria-hidden="true" /> Enregistrement des partitions de la version {position}…</p>}
          {erreur && <p className="message message-erreur">{erreur}</p>}
          {enregistrement === 'erreur' && aReessayer.current && (
            <button className="bouton" onClick={() => { setErreur(null); void (async () => { await storage.prepare?.().catch(() => {}); await enregistrer(aReessayer.current!); })(); }}>Réessayer l’enregistrement</button>
          )}
          {enErreur && enregistrement !== 'erreur' && (
            <div className="erreur-bloc">
              {!erreur && <p className="message message-erreur">Cette version n’a pas abouti. {(chanson.erreur ?? '').split('\n')[0]}</p>}
              {audioVu && <button type="button" className="bouton" onClick={() => void relancerVersion(chanson, versionVue.numero)} disabled={bloque}><IconeRelancer /> Relancer l’analyse</button>}
            </div>
          )}
        </div>

        <div className="carte">
          <h3 className="sous-titre">Corriger si besoin</h3>
          <p className="discret petit">
            {brut
              ? 'L’aperçu change tout de suite. « Relancer avec ces réglages » crée une nouvelle version, sans effacer celle-ci.'
              : 'Choisissez les réglages, puis « Relancer avec ces réglages » : le morceau est réanalysé et donne une nouvelle version.'}
          </p>
          <div className="reglages">
            {aPianoGuitare && (
              <label>Instrument
                <select value={reglages.instrument} onChange={(e) => setReglages({ ...reglages, instrument: e.target.value as Reglages['instrument'] })}>
                  <option value="auto">Automatique</option>
                  <option value="piano">Piano (deux portées)</option>
                  <option value="guitare">Guitare (une portée)</option>
                  <option value="voix">Voix (mélodie chantée)</option>
                </select>
              </label>
            )}
            {score?.parts.some((p) => p.family === 'guitare') && (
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
            {score && (
              <label>Premier temps
                <span className="pas">
                  <button className="bouton bouton-secondaire" aria-label="Décaler le premier temps d’un temps plus tôt" onClick={() => setReglages({ ...reglages, decalage: reglages.decalage - 1 })}>◀</button>
                  <span className="petit">{reglages.decalage === 0 ? 'détecté' : `${reglages.decalage > 0 ? '+' : ''}${reglages.decalage} temps`}</span>
                  <button className="bouton bouton-secondaire" aria-label="Décaler le premier temps d’un temps plus tard" onClick={() => setReglages({ ...reglages, decalage: reglages.decalage + 1 })}>▶</button>
                </span>
              </label>
            )}
            <label>Type de morceau
              <select value={mode} onChange={(e) => setMode(e.target.value as SeparationMode)}>
                <option value="auto">Automatique</option>
                <option value="solo">Un seul instrument (rapide)</option>
                <option value="groupe">Plusieurs instruments (séparation)</option>
              </select>
            </label>
          </div>
          <div className="fiche-relancer">
            <button type="button" className="bouton" onClick={() => void relancerReglages()} disabled={!modifie || bloque || plein || !audioVu}>
              <IconeRelancer /> Relancer avec ces réglages
            </button>
          </div>
        </div>

        <div className="carte">
          {score ? (
            <>
              <div className="fiche-partitions-entete">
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
                    const contenuFichier = async (): Promise<Blob> =>
                      kind === 'pdf' ? scoreToPdf(toMusicXml(score, courant)) : kind === 'musicxml' ? new Blob([toMusicXml(score, courant)]) : new Blob([toMidi(score, courant) as BlobPart]);
                    return (
                      <BoutonDouble
                        key={kind}
                        libelle={libelle}
                        action={kind === 'midi' ? 'ecouter' : 'voir'}
                        pour={pour}
                        onOuvrir={() =>
                          setVisio({
                            titre: chanson!.titre,
                            sousTitre: pour,
                            mode: kind,
                            charger: async () => ({ xml: toMusicXml(score, courant), midi: kind === 'midi' ? toMidi(score, courant) : undefined }),
                            telecharger: async () => telecharger(await contenuFichier(), `${nomCourant}.${ext}`),
                          })
                        }
                        onTelecharger={() => void (async () => telecharger(await contenuFichier(), `${nomCourant}.${ext}`))()}
                      />
                    );
                  })}
                </div>
              </div>
              <div className="partition" ref={zonePartition} />
              {visio && <Visionneuse ouverture={visio} onFermer={fermerVisio} />}
            </>
          ) : chargementVersion ? (
            <p className="etape"><span className="roue" aria-hidden="true" /> Chargement de la version {position}…</p>
          ) : aDesPartitions ? (
            <ListeFichiers storage={storage} songId={chanson.id} titre={chanson.titre} fichiers={fichiersVus} instruments={versionVue.instruments ?? chanson.instruments} onErreur={setErreur} />
          ) : (
            <p className="discret">Aucune partition pour cette version.</p>
          )}
        </div>

        <div className="fiche-actions">
          {versions.length > 1 ? (
            <button type="button" className="bouton bouton-secondaire bouton-danger-texte" onClick={() => setConfirmation('version')} disabled={bloque}>
              <IconeCorbeille /> Supprimer cette version
            </button>
          ) : (
            <button type="button" className="bouton bouton-secondaire bouton-danger-texte" onClick={() => setConfirmation('piece')} disabled={bloque}>
              <IconeCorbeille /> Supprimer la pièce
            </button>
          )}
          <button type="button" className="bouton bouton-valider" onClick={() => setConfirmation('finaliser')} disabled={bloque || !aDesPartitions || modifie}>
            <IconeDrapeau /> Finaliser avec cette version
          </button>
        </div>
        {modifie && <p className="discret petit fiche-note">« Finaliser » attend que l’aperçu soit enregistré (« Relancer avec ces réglages ») ou abandonné.</p>}
        {allerVers !== null && (
          <Confirmation
            titre="Réglages non enregistrés"
            texte={`Vous avez changé des réglages sans les relancer : ils ne font partie d’aucune version et seront perdus si vous changez de version.${plein ? ` Il y a déjà ${MAX_VERSIONS} versions : supprimez-en une pour pouvoir les enregistrer.` : ''}`}
            bouton={plein ? 'Abandonner les changements' : 'Relancer avec ces réglages'}
            genre={plein ? 'danger' : 'principal'}
            autre={plein ? undefined : { libelle: 'Abandonner les changements', onClick: () => aller(allerVers) }}
            onConfirmer={() => { if (plein) aller(allerVers); else { setAllerVers(null); void relancerReglages(); } }}
            onAnnuler={() => setAllerVers(null)}
          />
        )}

        {confirmation === 'version' && (
          <Confirmation
            titre={`Supprimer la version ${position} ?`}
            texte={`${chanson.dossierUrl ? 'Ses fichiers partent dans la corbeille du Drive (récupérables 30 jours).' : 'Ses fichiers sont supprimés.'} La navette passera à ${versions.length - 1} version${versions.length - 1 > 1 ? 's' : ''}.`}
            bouton="Supprimer cette version"
            genre="danger"
            occupe={action}
            onConfirmer={() => void supprimerVersion()}
            onAnnuler={() => setConfirmation(null)}
          />
        )}
        {confirmation === 'finaliser' && (
          <Confirmation
            titre={`Finaliser avec la version ${position} ?`}
            texte={versions.length > 1
              ? `Ses partitions deviennent les partitions définitives du morceau. ${autresVersions(versions.length - 1, !!chanson.dossierUrl, true)}`
              : 'Ses partitions deviennent les partitions définitives du morceau.'}
            bouton="Finaliser avec cette version"
            genre="valider"
            occupe={action}
            onConfirmer={() => void finaliser()}
            onAnnuler={() => setConfirmation(null)}
          />
        )}
        {confirmation === 'piece' && (
          <Confirmation
            titre="Supprimer cette pièce ?"
            texte={`« ${chanson.titre} » sera retiré de l’historique${chanson.dossierUrl ? ' (ligne du Sheet) et son dossier ira dans la corbeille du Drive, où il reste récupérable 30 jours' : ''}.`}
            bouton="Supprimer la pièce"
            genre="danger"
            occupe={action}
            onConfirmer={() => void supprimerPiece()}
            onAnnuler={() => setConfirmation(null)}
          />
        )}
      </section>
    );
  }

  // ---------------------------------------------------------------- Choix du morceau (fichier ou micro)

  function choix() {
    const microPossible = !microImpossible();
    const probleme = problemeMicro(micro);
    return (
      <section className="carte nouveau">
        <div className="resultat-entete">
          <h2 className="titre-section">Nouveau morceau</h2>
          {onVoirHistorique && <button type="button" className="lien" onClick={onVoirHistorique}>Voir l’historique</button>}
        </div>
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
            {probleme ? (
              <>
                <span className="micro-rond micro-rond-bloque" aria-hidden="true">
                  <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="3" y1="3" x2="21" y2="21" /><path d="M9 9v2a3 3 0 0 0 5.1 2.1" /><path d="M15 9.3V5a3 3 0 0 0-5.9-.6" /><path d="M5 11a7 7 0 0 0 11 5.7" /><line x1="12" y1="18" x2="12" y2="22" /></svg>
                </span>
                <strong>{probleme.titre}</strong>
                <span className="message message-erreur" role="alert">{probleme.texte}</span>
                {micro !== 'bloque' && <button type="button" className="bouton bouton-secondaire" onClick={() => void demarrerMicro()}>Réessayer</button>}
              </>
            ) : (
              <>
                <button type="button" className={microPossible ? 'micro-rond' : 'micro-rond micro-rond-indisponible'} onClick={() => void demarrerMicro()} disabled={micro === 'ouverture'} aria-label="Enregistrer avec le micro">
                  <IconeMicro taille={38} />
                </button>
                <strong>Enregistrer avec le micro</strong>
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
}
