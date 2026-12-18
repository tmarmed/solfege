// Ce qu'un service reçoit et rend (src/services/execution/<service>.ts).

export type ValeursReglages = Record<string, string>;

export interface ContexteService {
  /** Les entrées, dans l'ordre choisi (photos, sons). */
  entrees: File[];
  reglages: ValeursReglages;
  /** Nom de l'élément (« Vacances 2026 »). */
  titre: string;
  /** Avancement, de 0 à 1, avec l'étape en cours. */
  avancer: (fraction: number, message: string) => void;
}

export interface FichierProduit {
  /** Nom du fichier (« document.pdf ») ; son extension dit comment il s'ouvre. */
  nom: string;
  /** Texte du bouton (« Document (PDF) »). */
  libelle: string;
  blob: Blob;
}

export interface ResultatService {
  fichiers: FichierProduit[];
  /** Informations à montrer sous le titre (« Pages » → « 3 »). */
  infos: Record<string, string>;
}

export type ExecutionService = (contexte: ContexteService) => Promise<ResultatService>;
