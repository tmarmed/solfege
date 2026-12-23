// Les applications construites sur le socle (src/socle) : une entrée par application.
// Ajouter une application = un dossier src/<application>/ avec ses deux écrans, plus une entrée ici
// (voir docs/socle.md). Une compilation publie une seule application (VITE_APPLICATION=<id>), ou toutes
// avec la page d'accueil (VITE_APPLICATION absent ou « atelier »).

import type { Application } from './socle/application';
import { SERVICES } from './services/catalogue';
import type { Service } from './services/catalogue';

/** Un service de l'Atelier (src/services) devient une application du socle : mêmes onglets pour tous. */
function applicationDe(s: Service): Application {
  return {
    id: s.id,
    nom: s.nom,
    accroche: s.accroche,
    rangement: `Vos fichiers et votre historique sont rangés dans votre compte Google. ${s.nom} n’accède qu’aux fichiers qu’il crée lui-même.`,
    accueil: s.accueil,
    prefixe: s.id,
    dossier: s.nom,
    tableur: `${s.nom} – Historique`,
    exemples: `exemples-${s.id}/`,
    logo: s.logo,
    ecrans: {
      Nouveau: () => import('./services/Ecrans').then((m) => ({ default: m.NouveauService })),
      Historique: () => import('./services/Ecrans').then((m) => ({ default: m.HistoriqueService })),
    },
  };
}

export const APPLICATIONS = {
  solfege: {
    id: 'solfege',
    nom: 'Solfège',
    accroche: 'Importez un morceau : Solfège reconnaît les instruments et écrit une partition pour chacun d’eux.',
    rangement: 'Vos partitions et votre historique sont rangés dans votre compte Google. Solfège n’accède qu’aux fichiers qu’il crée lui-même.',
    accueil: { titre: 'Partitions (Solfège)', texte: 'Donnez un morceau ou chantez-le : chaque instrument reconnu reçoit sa partition (PDF, MusicXML, MIDI).' },
    prefixe: 'solfege',
    dossier: 'Solfège',
    tableur: 'Solfège – Historique',
    exemples: 'exemples/',
    // Note de musique
    logo: (
      <path
        d="M26 44.5a6.5 6.5 0 1 1-3-5.48V18.5a2 2 0 0 1 1.5-1.94l18-4.5A2 2 0 0 1 45 14v24.5a6.5 6.5 0 1 1-3-5.48V22.06l-16 4V44.5z"
        fill="#fff"
      />
    ),
    ecrans: {
      Nouveau: () => import('./solfege/Nouveau').then((m) => ({ default: m.Nouveau })),
      Historique: () => import('./solfege/Historique').then((m) => ({ default: m.Historique })),
    },
    // À la première connexion Google, un exemple est déposé dans l'historique.
    premiereConnexion: (storage, email, onChange) =>
      import('./solfege/exempleParDefaut').then((m) => m.ajouterExempleParDefaut(storage, email, onChange)),
  },
  balade: {
    id: 'balade',
    nom: 'Balade',
    accroche: 'Importez une photo : Balade en fait un lieu en 3D, où l’on se déplace en marchant avec son téléphone.',
    rangement: 'Vos photos, vos lieux en 3D et votre historique sont rangés dans votre compte Google. Balade n’accède qu’aux fichiers qu’il crée lui-même.',
    accueil: { titre: 'Lieu en 3D (Balade)', texte: 'Une photo devient un lieu en 3D où l’on se promène en marchant avec son téléphone.' },
    prefixe: 'balade',
    dossier: 'Balade',
    tableur: 'Balade – Historique',
    exemples: 'exemples-balade/',
    // Personnage qui marche
    logo: (
      <g fill="#fff">
        <circle cx="35" cy="12" r="5" />
        <path d="M31 20.5a3 3 0 0 1 3.9-1.4l5.6 2.6a3 3 0 0 1 1.6 1.9l1.8 6.2 5.3 2.8a2.5 2.5 0 1 1-2.3 4.4l-6.2-3.3a2.5 2.5 0 0 1-1.2-1.5l-.7-2.4-2.6 8.6 6 5.6a3 3 0 0 1 .9 1.8l1.2 9.5a2.8 2.8 0 1 1-5.5.7l-1.1-8.5-6.5-6-2.8 6.6a3 3 0 0 1-.9 1.1l-7.2 5.6a2.8 2.8 0 1 1-3.4-4.4l6.6-5.1 6.8-16.4-3.3-1.3-3 5.4a2.5 2.5 0 1 1-4.4-2.4l4-7.2a2.5 2.5 0 0 1 1.3-1.1z" />
      </g>
    ),
    ecrans: {
      Nouveau: () => import('./balade/NouveauBalade').then((m) => ({ default: m.NouveauBalade })),
      Historique: () => import('./balade/HistoriqueBalade').then((m) => ({ default: m.HistoriqueBalade })),
    },
  },
  ecole: {
    id: 'ecole',
    nom: 'À l’école',
    accroche: 'Donnez un cours (PDF, photo, lien) ou écrivez un sujet : l’IA le découpe en parties et en points à retenir, et vous suivez votre avancement.',
    rangement: 'Vos cours et votre suivi sont rangés dans votre compte Google. À l’école n’accède qu’aux fichiers qu’elle crée elle-même.',
    accueil: { titre: 'Cours et points à retenir (À l’école)', texte: 'Un PDF, une photo, un lien ou un sujet : l’IA le découpe en parties jusqu’aux formules et définitions à retenir ; vous suivez ce qui est lu, en cours ou finalisé.' },
    prefixe: 'ecole',
    dossier: 'À l’école',
    tableur: 'À l’école – Suivi',
    exemples: 'exemples-ecole/',
    ia: true,
    // Toque d'étudiant
    logo: (
      <g fill="#fff">
        <path d="M32 14 6 26l26 12 20-9.2V42h4V26z" />
        <path d="M18 35v9c4 4 9 6 14 6s10-2 14-6v-9l-14 6.5z" />
      </g>
    ),
    ecrans: {
      Nouveau: () => import('./ecole/NouveauEcole').then((m) => ({ default: m.NouveauEcole })),
      Historique: () => import('./ecole/SuiviEcole').then((m) => ({ default: m.SuiviEcole })),
    },
    // Version Google : les cours préparés sont déposés dans le compte, pour que l'avancement y soit gardé.
    premiereConnexion: (storage, email, onChange) =>
      import('./ecole/bibliotheque').then((m) => m.deposerCoursPrepares(storage, email, onChange)),
  },
  recherche: {
    id: 'recherche',
    nom: 'Recherche de travail',
    accroche: 'Suivez vos candidatures : triez les offres trouvées chaque matin, adaptez votre CV à chacune avec l’IA, puis préparez l’entretien.',
    rangement: 'Vos CV et vos préparations sont rangés dans votre compte Google. L’application lit et met à jour votre tableau de suivi des candidatures.',
    accueil: { titre: 'Candidatures (Recherche de travail)', texte: 'Les offres du jour à trier, un CV adapté à chaque offre avec l’IA, puis le suivi jusqu’à l’entretien.' },
    prefixe: 'recherche',
    dossier: 'Recherche de travail',
    tableur: 'Recherche de travail – Historique',
    exemples: 'exemples-recherche/',
    // Lire et mettre à jour le tableau de suivi existant (créé par la tâche planifiée, pas par l'application).
    scopes: 'https://www.googleapis.com/auth/spreadsheets',
    ia: true,
    // Mallette
    logo: (
      <g fill="#fff">
        <path d="M24 16a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v3h-4v-3h-8v3h-4z" />
        <rect x="10" y="21" width="44" height="31" rx="5" />
      </g>
    ),
    ecrans: {
      Nouveau: () => import('./recherche/NouveauRecherche').then((m) => ({ default: m.NouveauRecherche })),
      Historique: () => import('./recherche/SuiviRecherche').then((m) => ({ default: m.SuiviRecherche })),
    },
  },
  // Les services de l'ancien Atelier (src/services/catalogue.tsx).
  karaoke: applicationDe(SERVICES.karaoke),
  transcription: applicationDe(SERVICES.transcription),
  scanner: applicationDe(SERVICES.scanner),
  texte: applicationDe(SERVICES.texte),
  detourage: applicationDe(SERVICES.detourage),
  livret: applicationDe(SERVICES.livret),
  mixage: applicationDe(SERVICES.mixage),
} satisfies Record<string, Application>;
