// Types partagés entre l'analyse (src/core), le stockage (src/storage) et l'interface (src/ui).

export type SongStatus = 'en_attente' | 'analyse' | 'termine' | 'erreur';

export const STATUS_LABEL: Record<SongStatus, string> = {
  en_attente: 'En attente',
  analyse: 'Analyse en cours',
  termine: 'Terminé',
  erreur: 'Erreur',
};

/**
 * « analyse » : le résultat de l'écoute (notes, temps), gardé pour reprendre sans tout refaire.
 * « image » : la photo d'origine (Balade) ; « scene » : le lieu en 3D (Balade, format .spz).
 * « texte » : un texte lu ou écrit (transcription, sous-titres).
 */
export type FileKind = 'audio' | 'pdf' | 'musicxml' | 'midi' | 'analyse' | 'image' | 'scene' | 'texte';

export interface SongFile {
  name: string;
  kind: FileKind;
  /** Nom de l'instrument (« Piano », « Guitare »…) ; absent pour l'audio d'origine et le conducteur. */
  instrument?: string;
  /** Identifiant Google Drive (mode Google) ou clé locale (mode démo). */
  fileId?: string;
  /** Lien pour ouvrir le fichier (Drive) ; absent en mode démo. */
  url?: string;
  /** Version du morceau à laquelle appartient le fichier (absent = version 1). */
  version?: number;
}

/** Réglages de mise en partition gardés avec chaque version (pour la rouvrir telle quelle). */
export interface ReglagesVersion {
  instrument: 'auto' | 'piano' | 'guitare' | 'voix';
  mesure: 'auto' | '2' | '3' | '4';
  decalage: number;
  tablature: boolean;
  compte: 'non' | 'auto' | '2' | '3' | '4' | '5' | '6' | '7' | '8';
  mode?: 'auto' | 'solo' | 'groupe';
}

/** Une version du morceau : chaque analyse (premier enregistrement, réenregistrement, nouveaux réglages) en crée une. */
export interface VersionInfo {
  /** Identifiant stable de la version (sert à nommer ses fichiers) ; l'affichage utilise la position. */
  numero: number;
  /** Date de création, ISO 8601. */
  date: string;
  /** D'où vient la version : « première analyse », « réenregistrement », « nouveaux réglages »… */
  origine: string;
  reglages?: ReglagesVersion;
  dureeSecondes?: number;
  tempo?: number;
  tonalite?: string;
  mesure?: string;
  instruments?: string[];
}

export interface SongRecord {
  id: string;
  titre: string;
  /** Date d'import, ISO 8601. */
  date: string;
  statut: SongStatus;
  /** Étape en cours, texte libre affiché sous le statut (« Séparation des instruments 40 % »). */
  etape?: string;
  erreur?: string;
  dureeSecondes?: number;
  tempo?: number;
  tonalite?: string;
  mesure?: string;
  instruments: string[];
  dossierId?: string;
  dossierUrl?: string;
  /** Fichiers de toutes les versions (chacun porte son numéro de version). */
  fichiers: SongFile[];
  /** Versions du morceau, de la plus ancienne à la plus récente. Absent = une seule version. */
  versions?: VersionInfo[];
}

export interface NouveauFichier { name: string; kind: FileKind; instrument?: string; version?: number; blob: Blob }

export interface Renommage { fichier: SongFile; name: string; version: number }

/** Stockage de l'historique et des fichiers : Google (Sheet + Drive) ou démo (dans le navigateur). */
export interface SongStorage {
  listSongs(): Promise<SongRecord[]>;
  /**
   * Crée le dossier de la chanson, y enregistre l'audio d'origine et ajoute la ligne d'historique.
   * `id` : identifiant imposé (mode démo seulement, pour copier un exemple et le rendre modifiable).
   * `kind` : type du fichier d'origine (« audio » par défaut ; « image » pour une photo).
   */
  createSong(titre: string, audio: Blob, audioName: string, id?: string, kind?: FileKind): Promise<SongRecord>;
  updateSong(id: string, patch: Partial<Omit<SongRecord, 'id'>>): Promise<SongRecord>;
  /** Enregistre un fichier produit (PDF, MusicXML, MIDI) dans le dossier de la chanson. */
  addFile(id: string, file: NouveauFichier): Promise<SongFile>;
  getFile(id: string, file: SongFile): Promise<Blob>;
  /** Supprime définitivement des fichiers du morceau (rien n'est gardé de côté) et les retire de sa fiche. */
  deleteFiles(id: string, fichiers: SongFile[]): Promise<SongRecord>;
  /** Renomme des fichiers du morceau et change leur numéro de version (version finale : sans « V3 - »). */
  renameFiles(id: string, renommages: Renommage[]): Promise<SongRecord>;
  /** Change le titre du morceau : ligne de l'historique et, en mode Google, nom du dossier de stockage. */
  renameSong(id: string, titre: string): Promise<SongRecord>;
  deleteSong(id: string): Promise<void>;
  /** Facultatif : prépare un long travail (renouvelle la session Google pendant le clic de l'utilisateur). */
  prepare?(): Promise<void>;
}

export interface UserInfo {
  nom: string;
  email: string;
  photo?: string;
}
