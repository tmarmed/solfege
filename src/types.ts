// Types partagés entre l'analyse (src/core), le stockage (src/storage) et l'interface (src/ui).

export type SongStatus = 'en_attente' | 'analyse' | 'termine' | 'erreur';

export const STATUS_LABEL: Record<SongStatus, string> = {
  en_attente: 'En attente',
  analyse: 'Analyse en cours',
  termine: 'Terminé',
  erreur: 'Erreur',
};

/** « analyse » : le résultat de l'écoute (notes, temps), gardé pour reprendre sans tout refaire. */
export type FileKind = 'audio' | 'pdf' | 'musicxml' | 'midi' | 'analyse';

export interface SongFile {
  name: string;
  kind: FileKind;
  /** Nom de l'instrument (« Piano », « Guitare »…) ; absent pour l'audio d'origine et le conducteur. */
  instrument?: string;
  /** Identifiant Google Drive (mode Google) ou clé locale (mode démo). */
  fileId?: string;
  /** Lien pour ouvrir le fichier (Drive) ; absent en mode démo. */
  url?: string;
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
  fichiers: SongFile[];
}

/** Stockage de l'historique et des fichiers : Google (Sheet + Drive) ou démo (dans le navigateur). */
export interface SongStorage {
  listSongs(): Promise<SongRecord[]>;
  /** Crée le dossier de la chanson, y enregistre l'audio d'origine et ajoute la ligne d'historique. */
  createSong(titre: string, audio: Blob, audioName: string): Promise<SongRecord>;
  updateSong(id: string, patch: Partial<Omit<SongRecord, 'id'>>): Promise<SongRecord>;
  /** Enregistre un fichier produit (PDF, MusicXML, MIDI) dans le dossier de la chanson. */
  addFile(id: string, file: { name: string; kind: FileKind; instrument?: string; blob: Blob }): Promise<SongFile>;
  getFile(id: string, file: SongFile): Promise<Blob>;
  deleteSong(id: string): Promise<void>;
  /** Facultatif : prépare un long travail (renouvelle la session Google pendant le clic de l'utilisateur). */
  prepare?(): Promise<void>;
}

export interface UserInfo {
  nom: string;
  email: string;
  photo?: string;
}
