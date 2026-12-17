// Versions d'un bloc de résultat de l'IA (un résultat entier, ou une seule partie de ce résultat) :
// règles communes à toutes les applications. Chaque « Régénérer » ou modification à la main ajoute une
// version ; on passe de l'une à l'autre avec la navette « Version X sur N » ; 10 versions au plus
// (la plus ancienne part quand il y en a trop) ; « Garder cette version » efface les autres.

import { MAX_VERSIONS } from './versions';

export interface VersionBloc<T> {
  contenu: T;
  /** Date de création, ISO 8601. */
  date: string;
  /** D'où vient la version : « première lecture », « régénéré : … », « modifié à la main ». */
  origine: string;
}

export interface Versionne<T> {
  versions: VersionBloc<T>[];
  /** Position de la version affichée, à partir de 0. */
  active: number;
}

/** Un bloc encore sans historique : sa seule version est son contenu actuel. */
export function premiereVersion<T>(contenu: T, origine = 'première lecture', date = new Date().toISOString()): Versionne<T> {
  return { versions: [{ contenu, date, origine }], active: 0 };
}

/** Ajoute une version (elle devient l'affichée), en gardant au plus MAX_VERSIONS. */
export function ajouterVersion<T>(v: Versionne<T>, contenu: T, origine: string): Versionne<T> {
  const versions = [...v.versions, { contenu, date: new Date().toISOString(), origine }].slice(-MAX_VERSIONS);
  return { versions, active: versions.length - 1 };
}

export function allerA<T>(v: Versionne<T>, position: number): Versionne<T> {
  return { ...v, active: Math.max(0, Math.min(v.versions.length - 1, position)) };
}

/** Retire la version affichée (jamais la dernière qui reste). */
export function supprimerVersionBloc<T>(v: Versionne<T>): Versionne<T> {
  if (v.versions.length <= 1) return v;
  const versions = v.versions.filter((_, i) => i !== v.active);
  return { versions, active: Math.min(v.active, versions.length - 1) };
}

/** Garde seulement la version affichée. */
export function garderVersion<T>(v: Versionne<T>): Versionne<T> {
  return { versions: [v.versions[v.active]], active: 0 };
}

export const versionActive = <T,>(v: Versionne<T>): T => v.versions[v.active].contenu;
