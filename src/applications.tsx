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
  aretenir: {
    id: 'aretenir',
    nom: 'À retenir',
    accroche: 'Photographiez un cours : À retenir en tire les points à retenir, puis montre pour chaque question d’exercice les points du cours à utiliser.',
    rangement: 'Vos photos, vos fiches et votre historique sont rangés dans votre compte Google. À retenir n’accède qu’aux fichiers qu’il crée lui-même.',
    accueil: { titre: 'Points à retenir (À retenir)', texte: 'Photographiez un cours : vous obtenez ses points à retenir. Photographiez un exercice : chaque question montre les points du cours à utiliser.' },
    prefixe: 'aretenir',
    dossier: 'À retenir',
    tableur: 'À retenir – Historique',
    exemples: 'exemples-aretenir/',
    // Marque-page
    logo: <path d="M20 12h24a2 2 0 0 1 2 2v38l-14-10-14 10V14a2 2 0 0 1 2-2z" fill="#fff" />,
    ecrans: {
      Nouveau: () => import('./aretenir/NouveauARetenir').then((m) => ({ default: m.NouveauARetenir })),
      Historique: () => import('./aretenir/HistoriqueARetenir').then((m) => ({ default: m.HistoriqueARetenir })),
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
