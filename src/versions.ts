// Versions d'un morceau : règles communes à l'Historique, à l'écran de modification et aux stockages.
// Chaque analyse crée une version ; ses fichiers portent son numéro (« V2 - … » dans le nom à partir de la 2e).

import type { Renommage, SongFile, SongRecord, VersionInfo } from './types';

/** Nombre maximal de versions gardées pour un morceau. */
export const MAX_VERSIONS = 10;

export const numeroDuFichier = (f: SongFile): number => f.version ?? 1;

/** Versions du morceau, de la plus ancienne à la plus récente (un ancien morceau a une seule version). */
export function versionsDe(c: SongRecord): VersionInfo[] {
  if (c.versions?.length) return [...c.versions].sort((a, b) => a.numero - b.numero);
  return [{
    numero: 1,
    date: c.date,
    origine: 'première analyse',
    dureeSecondes: c.dureeSecondes,
    tempo: c.tempo,
    tonalite: c.tonalite,
    mesure: c.mesure,
    instruments: c.instruments,
  }];
}

export function derniereVersion(c: SongRecord): VersionInfo {
  const v = versionsDe(c);
  return v[v.length - 1];
}

export function fichiersDeVersion(c: SongRecord, numero: number): SongFile[] {
  return c.fichiers.filter((f) => numeroDuFichier(f) === numero);
}

/** Numéro de la prochaine version (jamais un numéro déjà porté par un fichier, même orphelin). */
export function prochainNumero(c: SongRecord): number {
  return Math.max(0, ...versionsDe(c).map((v) => v.numero), ...c.fichiers.map(numeroDuFichier)) + 1;
}

/** Version montrée dans l'Historique : la dernière qui a des partitions (une version ratée ne cache pas les bonnes). */
export function versionAffichee(c: SongRecord): VersionInfo {
  const v = versionsDe(c);
  const reussies = v.filter((x) => fichiersDeVersion(c, x.numero).some((f) => f.kind === 'pdf' || f.kind === 'musicxml'));
  return reussies[reussies.length - 1] ?? v[v.length - 1];
}

/** Liste des fichiers d'une fiche après des renommages (`fileId` : nouvel identifiant éventuel, par ancien nom). */
export function appliquerRenommages(fichiers: SongFile[], renommages: Renommage[], fileId?: (r: Renommage) => string | undefined): SongFile[] {
  const parNom = new Map(renommages.map((r) => [r.fichier.name, r]));
  return fichiers.map((f) => {
    const r = parNom.get(f.name);
    if (!r) return f;
    const { version: _ancienne, ...reste } = f;
    return { ...reste, name: r.name, ...(fileId?.(r) ? { fileId: fileId(r) } : {}), ...(r.version !== 1 ? { version: r.version } : {}) };
  });
}

/**
 * Nouveaux noms des partitions d'un morceau renommé : « {V2 - }{ancien titre} - Piano.pdf » devient
 * « {V2 - }{nouveau titre} - Piano.pdf ». Les autres fichiers (audio d'origine, analyse) gardent leur nom.
 */
export function renommagesPourTitre(c: SongRecord, ancienBase: string, nouvelleBase: string): Renommage[] {
  const resultat: Renommage[] = [];
  for (const f of c.fichiers) {
    if (f.kind !== 'pdf' && f.kind !== 'musicxml' && f.kind !== 'midi') continue;
    const debut = `${prefixeVersion(numeroDuFichier(f))}${ancienBase}`;
    if (!f.name.startsWith(debut)) continue;
    resultat.push({ fichier: f, name: `${prefixeVersion(numeroDuFichier(f))}${nouvelleBase}${f.name.slice(debut.length)}`, version: numeroDuFichier(f) });
  }
  return resultat;
}

/** Texte de confirmation d'une suppression de morceau : identique dans l'Historique et sur la fiche. */
export function texteSuppressionPiece(titre: string, nbVersions: number): string {
  return `« ${titre} » sera supprimé définitivement${nbVersions > 1 ? `, avec ses ${nbVersions} versions` : ''}. On ne pourra pas le récupérer.`;
}

/** Texte de confirmation de la suppression d'une version. */
export function texteSuppressionVersion(position: number, versionsRestantes: number): string {
  return `La version ${position} sera supprimée définitivement : on ne pourra pas la récupérer. La navette passera à ${versionsRestantes} version${versionsRestantes > 1 ? 's' : ''}.`;
}

/** Texte de confirmation de « Finaliser » : les autres versions disparaissent pour de bon. */
export function texteFinaliser(nbAutres: number): string {
  if (nbAutres < 1) return 'Ses partitions deviennent les partitions définitives du morceau.';
  return `Ses partitions deviennent les partitions définitives du morceau. ${nbAutres > 1 ? `Les ${nbAutres} autres versions seront supprimées` : 'L’autre version sera supprimée'} définitivement : on ne pourra pas ${nbAutres > 1 ? 'les' : 'la'} récupérer.`;
}

/** Préfixe des noms de fichiers d'une version (rien pour la version 1, pour garder les anciens noms). */
export const prefixeVersion = (numero: number): string => (numero === 1 ? '' : `V${numero} - `);

/** Champs de la fiche (ceux affichés dans l'Historique) repris d'une version. */
export function champsDeVersion(v: VersionInfo): Pick<SongRecord, 'dureeSecondes' | 'tempo' | 'tonalite' | 'mesure' | 'instruments'> {
  return { dureeSecondes: v.dureeSecondes, tempo: v.tempo, tonalite: v.tonalite, mesure: v.mesure, instruments: v.instruments ?? [] };
}

const CONDUCTEUR = 'Conducteur';
const ORDRE_TYPE = ['pdf', 'musicxml', 'midi', 'audio', 'analyse'];

/** Partitions regroupées par instrument (le conducteur en premier), dans l'ordre de `instruments`. */
export function grouperParInstrument(fichiers: SongFile[], instruments: string[]): { nom: string; fichiers: SongFile[] }[] {
  const groupes = new Map<string, SongFile[]>();
  for (const f of fichiers) {
    if (f.kind === 'audio' || f.kind === 'analyse') continue;
    const nom = f.instrument ?? CONDUCTEUR;
    groupes.set(nom, [...(groupes.get(nom) ?? []), f]);
  }
  const rang = (nom: string) => {
    if (nom === CONDUCTEUR) return -1;
    const i = instruments.indexOf(nom);
    return i === -1 ? instruments.length : i;
  };
  return [...groupes.entries()]
    .map(([nom, liste]) => ({ nom, fichiers: liste.sort((a, b) => ORDRE_TYPE.indexOf(a.kind) - ORDRE_TYPE.indexOf(b.kind)) }))
    .sort((a, b) => rang(a.nom) - rang(b.nom));
}

/** Date courte d'une version, pour la navette (« 13:02 »  ou « 2 déc. 13:02 » si ce n'est pas aujourd'hui). */
export function heureDeVersion(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const heure = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? heure : `${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} ${heure}`;
}
