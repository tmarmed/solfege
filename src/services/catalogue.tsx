// Les services de l'Atelier : des applications simples du socle, décrites ici (entrées, réglages,
// textes). Chacune devient une application à part entière (src/applications.tsx) : sa carte sur la page
// d'accueil, ses onglets Nouveau et Historique (src/services/Ecrans.tsx), son dossier dans le compte Google.
// Le travail lui-même est dans src/services/execution/<service>.ts, chargé seulement quand il sert.

import type { ReactNode } from 'react';
import type { ExecutionService } from './types';

export interface Reglage {
  cle: string;
  libelle: string;
  type: 'choix' | 'texte';
  defaut: string;
  options?: { valeur: string; libelle: string }[];
  aide?: string;
}

export interface Service {
  id: string;
  nom: string;
  /** Phrase de l'écran de connexion. */
  accroche: string;
  /** Carte de la page d'accueil. */
  accueil: { titre: string; texte: string };
  /** Dessin du logo, en blanc, dans un carré de 64 × 64. */
  logo: ReactNode;
  entrees: {
    type: 'image' | 'audio';
    accept: string;
    min: number;
    max: number;
    /** Nom d'une entrée, au singulier et au pluriel (« page », « pages »). */
    nom: [string, string];
    /** Le gros bouton rond : appareil photo ou micro. */
    second: 'photo' | 'micro';
    /** Ligne d'aide sous le bouton rond. */
    aideSecond: string;
    /** Ligne d'aide de la zone « Importer ». */
    formats: string;
  };
  saisie: { titre: string; bouton: string; note: string };
  /** Mots de l'élément, pour Renommer et Supprimer. */
  mots: { nom: string; le: string; ce: string };
  /** Texte de l'historique vide. */
  vide: string;
  reglages: Reglage[];
  executer: () => Promise<ExecutionService>;
  /** Facultatif : pourquoi le service ne peut pas marcher sur ce site (null s'il marche). */
  indisponible?: () => Promise<string | null>;
}

const AUDIO = 'audio/*,.mp3,.wav,.m4a,.ogg,.flac,.aac,.webm';
const IMAGE = 'image/*,.jpg,.jpeg,.png,.webp,.heic,.heif';

export const SERVICES = {
  karaoke: {
    id: 'karaoke',
    nom: 'Karaoké',
    accroche: 'Donnez une chanson : Karaoké en sépare la voix. Vous obtenez la musique sans la voix, et la voix seule.',
    accueil: { titre: 'Enlever la voix (Karaoké)', texte: 'Donnez une chanson : vous obtenez la musique sans la voix, et la voix seule. Ou les 4 pistes séparées.' },
    // Micro de chanteur
    logo: <path fill="#fff" d="M32 10a8 8 0 0 1 8 8v12a8 8 0 0 1-16 0V18a8 8 0 0 1 8-8zm-14 19a2 2 0 0 1 2 2 12 12 0 0 0 24 0 2 2 0 0 1 4 0 16 16 0 0 1-14 15.9V52h7a2 2 0 0 1 0 4H23a2 2 0 0 1 0-4h7v-5.1A16 16 0 0 1 16 31a2 2 0 0 1 2-2z" />,
    entrees: { type: 'audio', accept: AUDIO, min: 1, max: 1, nom: ['chanson', 'chansons'], second: 'micro', aideSecond: 'Chantez près du téléphone, avec la musique · 5 min au plus', formats: 'MP3, WAV, M4A, OGG, FLAC — ou glissez le fichier ici' },
    saisie: { titre: 'Nouvelle chanson', bouton: 'Séparer la voix', note: 'La chanson est séparée sur votre appareil. La première fois, un modèle d’environ 170 Mo est téléchargé une seule fois. Comptez une à quelques minutes.' },
    mots: { nom: 'chanson', le: 'la chanson', ce: 'cette chanson' },
    vide: 'Donnez une chanson dans l’onglet « Nouveau » : ses pistes apparaîtront ici.',
    reglages: [
      { cle: 'pistes', libelle: 'Pistes', type: 'choix', defaut: 'deux', options: [{ valeur: 'deux', libelle: 'Musique sans voix + voix seule' }, { valeur: 'quatre', libelle: '4 pistes : voix, batterie, basse, autres' }] },
    ],
    executer: () => import('./execution/karaoke').then((m) => m.executer),
  },
  scanner: {
    id: 'scanner',
    nom: 'Scanner',
    accroche: 'Photographiez une ou plusieurs pages : Scanner en fait un PDF propre, prêt à envoyer ou à imprimer.',
    accueil: { titre: 'Scanner un document', texte: 'Photographiez une ou plusieurs pages : vous obtenez un PDF propre, prêt à envoyer ou à imprimer.' },
    // Page avec un coin plié
    logo: <path fill="#fff" fillRule="evenodd" d="M18 8h20l12 12v34a2 2 0 0 1-2 2H18a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2zm19 4v9h9zM22 30v3h20v-3zm0 8v3h20v-3zm0 8v3h14v-3z" />,
    entrees: { type: 'image', accept: IMAGE, min: 1, max: 30, nom: ['page', 'pages'], second: 'photo', aideSecond: 'Une page à la fois, bien à plat, avec assez de lumière', formats: 'JPEG, PNG, HEIC — plusieurs pages possibles' },
    saisie: { titre: 'Nouveau document', bouton: 'Faire le PDF', note: 'Les pages sont mises en PDF sur votre appareil, dans l’ordre de la liste.' },
    mots: { nom: 'document', le: 'le document', ce: 'ce document' },
    vide: 'Photographiez des pages dans l’onglet « Nouveau » : leur PDF apparaîtra ici.',
    reglages: [
      { cle: 'rendu', libelle: 'Rendu', type: 'choix', defaut: 'gris', options: [{ valeur: 'gris', libelle: 'Gris (texte bien lisible)' }, { valeur: 'nb', libelle: 'Noir et blanc (comme une photocopie)' }, { valeur: 'couleur', libelle: 'Couleur (photos, schémas)' }] },
      { cle: 'format', libelle: 'Format du papier', type: 'choix', defaut: 'A4', options: [{ valeur: 'A4', libelle: 'A4' }, { valeur: 'Lettre', libelle: 'Lettre (Amérique du Nord)' }] },
    ],
    executer: () => import('./execution/scanner').then((m) => m.executer),
  },
  texte: {
    id: 'texte',
    nom: 'Texte d’une photo',
    accroche: 'Photographiez des pages : vous obtenez leur texte, à copier. Tout se fait sur l’appareil.',
    accueil: { titre: 'Texte d’une photo', texte: 'Photographiez des pages : vous obtenez leur texte, à copier. Tout se fait sur l’appareil.' },
    // Lettre T dans un cadre
    logo: <path fill="#fff" fillRule="evenodd" d="M12 14a4 4 0 0 1 4-4h8v5h-7v7h-5zm28-4h8a4 4 0 0 1 4 4v8h-5v-7h-7zM12 42h5v7h7v5h-8a4 4 0 0 1-4-4zm35 0h5v8a4 4 0 0 1-4 4h-8v-5h7zM22 20h20v6h-4v-2h-4v18h3v4H27v-4h3V24h-4v2h-4z" />,
    entrees: { type: 'image', accept: IMAGE, min: 1, max: 30, nom: ['page', 'pages'], second: 'photo', aideSecond: 'Une page à la fois, bien à plat, avec assez de lumière', formats: 'JPEG, PNG, HEIC — plusieurs pages possibles' },
    saisie: { titre: 'Nouveau texte', bouton: 'Lire le texte', note: 'Le texte est lu sur votre appareil. Photographiez les pages bien à plat, avec assez de lumière.' },
    mots: { nom: 'texte', le: 'le texte', ce: 'ce texte' },
    vide: 'Photographiez des pages dans l’onglet « Nouveau » : leur texte apparaîtra ici.',
    reglages: [
      { cle: 'langue', libelle: 'Langue du texte', type: 'choix', defaut: 'fra+eng', options: [{ valeur: 'fra+eng', libelle: 'Français (et anglais)' }, { valeur: 'eng', libelle: 'Anglais' }, { valeur: 'ara', libelle: 'Arabe' }, { valeur: 'ara+fra', libelle: 'Arabe et français' }] },
    ],
    executer: () => import('./execution/texte').then((m) => m.executer),
  },
  transcription: {
    id: 'transcription',
    nom: 'Transcription',
    accroche: 'Enregistrez ou choisissez un son : Transcription en écrit le texte, avec des sous-titres. Tout se fait sur l’appareil.',
    accueil: { titre: 'Transcrire une voix', texte: 'Réunion, cours, message ou vidéo : vous obtenez le texte et des sous-titres. Tout se fait sur l’appareil.' },
    // Bulle de parole avec des lignes
    logo: <path fill="#fff" fillRule="evenodd" d="M14 12h36a4 4 0 0 1 4 4v24a4 4 0 0 1-4 4H30l-10 9v-9h-6a4 4 0 0 1-4-4V16a4 4 0 0 1 4-4zm6 9v4h24v-4zm0 9v4h16v-4z" />,
    entrees: { type: 'audio', accept: `${AUDIO},video/*`, min: 1, max: 1, nom: ['enregistrement', 'enregistrements'], second: 'micro', aideSecond: 'Parlez près du téléphone, dans une pièce calme · 30 min au plus', formats: 'MP3, WAV, M4A, vidéo — ou glissez le fichier ici' },
    saisie: { titre: 'Nouvel enregistrement', bouton: 'Écrire le texte', note: 'Le texte est écrit sur votre appareil. La première fois, un modèle d’environ 160 Mo est téléchargé une seule fois.' },
    mots: { nom: 'enregistrement', le: 'l’enregistrement', ce: 'cet enregistrement' },
    vide: 'Donnez un enregistrement dans l’onglet « Nouveau » : son texte apparaîtra ici.',
    reglages: [
      { cle: 'langue', libelle: 'Langue parlée', type: 'choix', defaut: 'auto', options: [{ valeur: 'auto', libelle: 'Reconnue toute seule' }, { valeur: 'fr', libelle: 'Français' }, { valeur: 'ar', libelle: 'Arabe' }, { valeur: 'en', libelle: 'Anglais' }] },
    ],
    executer: () => import('./execution/transcription').then((m) => m.executer),
    indisponible: () => import('./execution/transcription').then((m) => m.indisponible()),
  },
  detourage: {
    id: 'detourage',
    nom: 'Détourage',
    accroche: 'Donnez une photo : Détourage sépare le sujet (objet, personne, animal) du fond.',
    accueil: { titre: 'Détourer une photo', texte: 'Le sujet de la photo est séparé du fond : fond transparent ou blanc, prêt pour une annonce ou un montage.' },
    // Ciseaux
    logo: <path fill="#fff" fillRule="evenodd" d="M20 8a9 9 0 0 1 7.6 13.8L32 26.2l13-13a3 3 0 0 1 4.2 4.2L36.2 30.4l13 13A3 3 0 0 1 45 47.6l-13-13-4.4 4.4A9 9 0 1 1 23.4 35l4.4-4.6-4.4-4.4A9 9 0 1 1 20 8zm0 5a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm0 30a4 4 0 1 0 0 8 4 4 0 0 0 0-8z" />,
    entrees: { type: 'image', accept: IMAGE, min: 1, max: 20, nom: ['photo', 'photos'], second: 'photo', aideSecond: 'Le sujet bien visible, devant un fond simple si possible', formats: 'JPEG, PNG, HEIC — plusieurs photos possibles' },
    saisie: { titre: 'Nouvelle photo à détourer', bouton: 'Détourer', note: 'Les photos sont détourées sur votre appareil. La première fois, un modèle d’environ 5 Mo est téléchargé une seule fois.' },
    mots: { nom: 'détourage', le: 'le détourage', ce: 'ce détourage' },
    vide: 'Donnez une photo dans l’onglet « Nouveau » : la photo détourée apparaîtra ici.',
    reglages: [
      { cle: 'fond', libelle: 'Fond', type: 'choix', defaut: 'transparent', options: [{ valeur: 'transparent', libelle: 'Transparent (image PNG)' }, { valeur: 'blanc', libelle: 'Blanc (annonce de vente)' }] },
    ],
    executer: () => import('./execution/detourage').then((m) => m.executer),
  },
  livret: {
    id: 'livret',
    nom: 'Livret photo',
    accroche: 'Choisissez vos photos dans l’ordre : Livret photo en fait un livret prêt à imprimer, à plier en deux.',
    accueil: { titre: 'Faire un livret photo', texte: 'Choisissez vos photos dans l’ordre : vous obtenez un livret prêt à imprimer, à plier en deux.' },
    // Livre ouvert
    logo: <path fill="#fff" d="M8 14c8-2 16-1 22 3v35c-6-4-14-5-22-3zm48 0c-8-2-16-1-22 3v35c6-4 14-5 22-3z" />,
    entrees: { type: 'image', accept: IMAGE, min: 1, max: 60, nom: ['photo', 'photos'], second: 'photo', aideSecond: 'Ajoutez les photos dans l’ordre du livret', formats: 'JPEG, PNG, HEIC — plusieurs photos possibles' },
    saisie: { titre: 'Nouveau livret', bouton: 'Faire le livret', note: 'Le livret est fait sur votre appareil, dans l’ordre de la liste. La première photo sert aussi de couverture.' },
    mots: { nom: 'livret', le: 'le livret', ce: 'ce livret' },
    vide: 'Donnez des photos dans l’onglet « Nouveau » : leur livret apparaîtra ici.',
    reglages: [
      { cle: 'couverture', libelle: 'Titre de la couverture', type: 'texte', defaut: '', aide: 'Vide : le nom du livret.' },
      { cle: 'legendes', libelle: 'Légendes', type: 'choix', defaut: 'numero', options: [{ valeur: 'numero', libelle: 'Numéro de page' }, { valeur: 'aucune', libelle: 'Aucune' }] },
      { cle: 'fond', libelle: 'Photos', type: 'choix', defaut: 'marges', options: [{ valeur: 'marges', libelle: 'Avec marges blanches' }, { valeur: 'pleine', libelle: 'Pleine page' }] },
    ],
    executer: () => import('./execution/livret').then((m) => m.executer),
  },
  mixage: {
    id: 'mixage',
    nom: 'Mixage',
    accroche: 'Enregistrez ou importez plusieurs voix : Mixage les met au même niveau et les mélange en un seul fichier.',
    accueil: { titre: 'Mixer des voix', texte: 'Enregistrez ou importez plusieurs voix : elles sont mises au même niveau et mélangées en un seul fichier.' },
    // Curseurs de table de mixage
    logo: <path fill="#fff" d="M16 10h4v14h4v8h-4v22h-4V32h-4v-8h4zm14 0h4v26h4v8h-4v10h-4V44h-4v-8h4zm14 0h4v6h4v8h-4v30h-4V24h-4v-8h4z" />,
    entrees: { type: 'audio', accept: AUDIO, min: 2, max: 8, nom: ['voix', 'voix'], second: 'micro', aideSecond: 'Une voix à la fois : enregistrez-les l’une après l’autre · 5 min au plus', formats: 'MP3, WAV, M4A, OGG — plusieurs fichiers possibles' },
    saisie: { titre: 'Nouveau mixage', bouton: 'Mixer les voix', note: 'Les voix sont mélangées sur votre appareil. Il en faut au moins 2.' },
    mots: { nom: 'mixage', le: 'le mixage', ce: 'ce mixage' },
    vide: 'Donnez plusieurs voix dans l’onglet « Nouveau » : leur mixage apparaîtra ici.',
    reglages: [
      { cle: 'equilibrer', libelle: 'Niveaux', type: 'choix', defaut: 'oui', options: [{ valeur: 'oui', libelle: 'Mettre chaque voix au même niveau' }, { valeur: 'non', libelle: 'Garder les niveaux d’origine' }] },
      { cle: 'debut', libelle: 'Silence au début', type: 'choix', defaut: 'couper', options: [{ valeur: 'couper', libelle: 'Couper le silence avant chaque voix' }, { valeur: 'garder', libelle: 'Garder tel quel' }] },
    ],
    executer: () => import('./execution/mixage').then((m) => m.executer),
  },
} satisfies Record<string, Service>;

export type IdService = keyof typeof SERVICES;
