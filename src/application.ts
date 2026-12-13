// Les applications construites sur le même socle (connexion Google, onglets Nouveau / Historique,
// historique dans un Google Sheet, fichiers dans le compte Google).
// Une compilation publie une seule application : VITE_APPLICATION=balade (par défaut : solfege).
// En développement, `?app=balade` dans l'adresse choisit l'application.

export type IdApplication = 'solfege' | 'balade';

export interface Application {
  id: IdApplication;
  nom: string;
  /** Phrase d'accueil de l'écran de connexion. */
  accroche: string;
  /** Ce qui est rangé dans le compte Google (écran de connexion). */
  rangement: string;
  /** Préfixe des clés gardées sur l'appareil et des propriétés des fichiers Google. */
  prefixe: string;
  /** Dossier et tableur créés dans le compte Google. */
  dossier: string;
  tableur: string;
  /** Dossier des exemples du mode démo (fichiers statiques de public/). */
  exemples: string;
}

export const APPLICATIONS: Record<IdApplication, Application> = {
  solfege: {
    id: 'solfege',
    nom: 'Solfège',
    accroche: 'Importez un morceau : Solfège reconnaît les instruments et écrit une partition pour chacun d’eux.',
    rangement: 'Vos partitions et votre historique sont rangés dans votre compte Google. Solfège n’accède qu’aux fichiers qu’il crée lui-même.',
    prefixe: 'solfege',
    dossier: 'Solfège',
    tableur: 'Solfège – Historique',
    exemples: 'exemples/',
  },
  balade: {
    id: 'balade',
    nom: 'Balade',
    accroche: 'Importez une photo : Balade en fait un lieu en 3D, où l’on se déplace en marchant avec son téléphone.',
    rangement: 'Vos photos, vos lieux en 3D et votre historique sont rangés dans votre compte Google. Balade n’accède qu’aux fichiers qu’il crée lui-même.',
    prefixe: 'balade',
    dossier: 'Balade',
    tableur: 'Balade – Historique',
    exemples: 'exemples-balade/',
  },
};

function choisir(): IdApplication {
  const ids = Object.keys(APPLICATIONS) as IdApplication[];
  const env = (import.meta.env.VITE_APPLICATION ?? '').trim().toLowerCase() as IdApplication;
  if (ids.includes(env)) return env;
  if (import.meta.env.DEV && typeof window !== 'undefined') {
    const demande = new URLSearchParams(window.location.search).get('app') as IdApplication | null;
    if (demande && ids.includes(demande)) return demande;
  }
  return 'solfege';
}

export const APPLICATION: Application = APPLICATIONS[choisir()];
