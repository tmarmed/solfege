// À retenir — un cours de l'historique : ses photos, sa fiche (points à retenir, exercices) et les
// opérations qui la changent. La fiche est un fichier « fiche.json » rangé avec les photos.

import { noterTravail, texteErreurDetaille } from '../socle/navigateur/travaux';
import type { Progression } from '../socle/ui/Travail';
import type { SongFile, SongRecord, SongStorage } from '../socle/types';
import { elementsFiche, extraireExercice, extrairePoints, reconnaitre, relier } from './analyse';
import type { Exercice, Fiche, Genre } from './analyse';
import { chargerProximite } from './lecture';
import { lirePages, preparerPhoto } from '../socle/navigateur/lecture';

export const NOM_FICHE = 'fiche.json';
export const ficheDe = (c: SongRecord): SongFile | undefined => c.fichiers.find((f) => f.kind === 'analyse' && f.name === NOM_FICHE);
export const photosDe = (c: SongRecord): SongFile[] => c.fichiers.filter((f) => f.kind === 'image');
/** Numéros des exercices d'un cours, lus dans le nom de leurs photos (« Exercice 2 - page 1.jpg ») : pas besoin d'ouvrir la fiche. */
export function exercicesDe(c: SongRecord): number[] {
  const n = new Set<number>();
  for (const f of photosDe(c)) { const m = /^Exercice (\d+) - /.exec(f.name); if (m) n.add(Number(m[1])); }
  return [...n].sort((a, b) => a - b);
}
const nettoyer = (nom: string) => nom.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);

/** Ce que la lecture des photos a donné, avant tout enregistrement. */
export interface Lecture { pages: Blob[]; textes: string[]; genre: Genre; matiere: string; titre: string }

/** Lit les photos choisies et reconnaît de quoi il s'agit (cours ou exercices, matière, titre proposé). */
export async function lirePhotos(photos: File[], avance: (p: Progression) => void): Promise<Lecture> {
  let etape = 'ouverture des photos';
  try {
    avance({ fraction: 0, message: 'Ouverture des photos' });
    const pages: Blob[] = [];
    for (const p of photos) pages.push(await preparerPhoto(p));
    etape = 'lecture du texte';
    const textes = await lirePages(pages, (f, message) => avance({ fraction: 0.05 + 0.95 * f, message }));
    const tout = textes.join('\n');
    if ((tout.match(/[A-Za-zÀ-ÿ]{3,}/g) ?? []).length < 8) throw new Error('Aucun texte n’a pu être lu sur ces photos. Reprenez-les bien à plat, avec de la lumière, sans flou.');
    const premiere = tout.split('\n').map((l) => l.trim()).find((l) => (l.match(/[A-Za-zÀ-ÿ]/g) ?? []).length >= 4) ?? '';
    const titre = nettoyer(premiere.replace(/^(chapitre|leçon|séquence|thème)\s*\d*\s*[—:.-]*\s*/i, '').replace(/^[A-Za-zéèÉ-]+\s+—\s+/, '')) || 'Cours';
    return { pages, textes, ...reconnaitre(tout), titre };
  } catch (e) {
    throw new Error(texteErreurDetaille(e, etape));
  }
}

/** Écrit la fiche (en remplaçant l'ancienne) et met à jour la ligne de l'historique. */
async function enregistrerFiche(storage: SongStorage, cours: SongRecord, fiche: Fiche): Promise<SongRecord> {
  const ancienne = ficheDe(cours);
  let c = cours;
  if (ancienne) c = await storage.deleteFiles(c.id, [ancienne]);
  await storage.addFile(c.id, { name: NOM_FICHE, kind: 'analyse', blob: new Blob([JSON.stringify(fiche)], { type: 'application/json' }) });
  // La ligne « Mathématiques, 4 pages, 5 points à retenir » est gardée dans l'historique : la liste s'affiche sans ouvrir chaque fiche.
  return storage.updateSong(c.id, { statut: 'termine', etape: '', erreur: '', instruments: elementsFiche(fiche) });
}

export async function chargerFiche(storage: SongStorage, cours: SongRecord): Promise<Fiche> {
  const f = ficheDe(cours);
  if (!f) throw new Error('La fiche de ce cours est introuvable.');
  return JSON.parse(await (await storage.getFile(cours.id, f)).text()) as Fiche;
}

/** Crée le cours : photos rangées, points à retenir tirés du texte lu, fiche enregistrée. */
export async function creerCours(storage: SongStorage, lecture: Lecture, titre: string, avance: (p: Progression) => void, surCree?: (c: SongRecord) => void): Promise<{ cours: SongRecord; fiche: Fiche }> {
  await storage.prepare?.().catch(() => {});
  let cours: SongRecord | null = null;
  let etape = 'enregistrement des photos';
  try {
    avance({ fraction: 0.05, message: 'Enregistrement des photos' });
    cours = await storage.createSong(nettoyer(titre), lecture.pages[0], 'Cours - page 1.jpg', undefined, 'image');
    noterTravail(cours.id, true);
    surCree?.(cours);
    cours = await storage.updateSong(cours.id, { statut: 'analyse', etape: 'Enregistrement des photos' });
    for (let i = 1; i < lecture.pages.length; i++) {
      avance({ fraction: 0.05 + 0.7 * (i / lecture.pages.length), message: `Enregistrement de la page ${i + 1} sur ${lecture.pages.length}` });
      await storage.addFile(cours.id, { name: `Cours - page ${i + 1}.jpg`, kind: 'image', blob: lecture.pages[i] });
    }
    etape = 'points à retenir';
    avance({ fraction: 0.8, message: 'Recherche des points à retenir' });
    const points = extrairePoints(lecture.textes.join('\n'));
    if (points.length === 0) throw new Error('Aucun point à retenir n’a été trouvé. L’application repère les passages annoncés par « Définition », « Théorème », « Propriété », « Formule », « À retenir », « Repère »…');
    const fiche: Fiche = { matiere: lecture.matiere, pages: lecture.pages.length, points, exercices: [] };
    etape = 'enregistrement de la fiche';
    cours = await enregistrerFiche(storage, (await storage.listSongs()).find((c) => c.id === cours!.id) ?? cours, fiche);
    avance({ fraction: 1, message: 'Terminé' });
    return { cours, fiche };
  } catch (e) {
    const texte = texteErreurDetaille(e, etape);
    if (cours) await storage.updateSong(cours.id, { statut: 'erreur', etape: '', erreur: texte }).catch(() => {});
    throw new Error(texte);
  } finally {
    if (cours) noterTravail(cours.id, false);
  }
}

/** Refait la fiche d'un cours (après une erreur, ou « Refaire ») à partir de ses photos déjà enregistrées :
 * le cours et ses exercices sont relus, rien n'est à renvoyer. Les corrections faites à la main sont remplacées. */
export async function relancerCours(storage: SongStorage, cours: SongRecord, avance: (p: Progression) => void): Promise<{ cours: SongRecord; fiche: Fiche }> {
  await storage.prepare?.().catch(() => {});
  let etape = 'ouverture des photos';
  noterTravail(cours.id, true);
  try {
    const photos = photosDe(cours).filter((f) => f.name.startsWith('Cours - ')).sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true }));
    if (photos.length === 0) throw new Error('Les photos de ce cours sont introuvables.');
    await storage.updateSong(cours.id, { statut: 'analyse', etape: 'Lecture des photos', erreur: '' });
    const pages: Blob[] = [];
    for (const p of photos) pages.push(await storage.getFile(cours.id, p));
    etape = 'lecture du texte';
    const textes = await lirePages(pages, (f, message) => avance({ fraction: 0.9 * f, message }));
    etape = 'points à retenir';
    const tout = textes.join('\n');
    const points = extrairePoints(tout);
    if (points.length === 0) throw new Error('Aucun point à retenir n’a été trouvé sur ces photos.');
    // Les exercices déjà photographiés sont relus aussi, et reliés aux nouveaux points (« Refaire »).
    const exercices: Exercice[] = [];
    const numeros = exercicesDe(cours);
    for (const [i, n] of numeros.entries()) {
      etape = `exercice ${n}`;
      const pagesEx = photosDe(cours).filter((f) => f.name.startsWith(`Exercice ${n} - `)).sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true }));
      const blobs: Blob[] = [];
      for (const p of pagesEx) blobs.push(await storage.getFile(cours.id, p));
      const lus = await lirePages(blobs, (f, message) => avance({ fraction: 0.9 + (0.09 * (i + f)) / numeros.length, message: `Exercice ${n} : ${message}` }));
      exercices.push(relier(extraireExercice(lus.join('\n'), `E${n}`, `Exercice ${n}`), points, await chargerProximite()));
    }
    etape = 'enregistrement de la fiche';
    const fiche: Fiche = { matiere: reconnaitre(tout).matiere, pages: pages.length, points, exercices };
    const c = await enregistrerFiche(storage, (await storage.listSongs()).find((x) => x.id === cours.id) ?? cours, fiche);
    avance({ fraction: 1, message: 'Terminé' });
    return { cours: c, fiche };
  } catch (e) {
    const texte = texteErreurDetaille(e, etape);
    await storage.updateSong(cours.id, { statut: 'erreur', etape: '', erreur: texte }).catch(() => {});
    throw new Error(texte);
  } finally {
    noterTravail(cours.id, false);
  }
}

/** Ajoute un exercice au cours : photos rangées, questions trouvées, reliées aux points du cours. */
export async function ajouterExercice(storage: SongStorage, cours: SongRecord, lecture: Lecture, avance: (p: Progression) => void): Promise<{ cours: SongRecord; fiche: Fiche; exercice: Exercice }> {
  await storage.prepare?.().catch(() => {});
  let etape = 'lecture de la fiche';
  try {
    const fiche = await chargerFiche(storage, cours);
    const numero = fiche.exercices.reduce((n, e) => Math.max(n, Number(e.id.slice(1)) || 0), 0) + 1;
    etape = 'questions';
    avance({ fraction: 0.1, message: 'Recherche des questions' });
    let exercice = extraireExercice(lecture.textes.join('\n'), `E${numero}`, `Exercice ${numero}`);
    if (exercice.questions.length === 0) throw new Error('Aucune question numérotée (1., 2., 3.…) n’a été trouvée sur ces photos.');
    etape = 'lien avec le cours';
    avance({ fraction: 0.3, message: 'Lien avec les points du cours' });
    exercice = relier(exercice, fiche.points, await chargerProximite());
    etape = 'enregistrement des photos';
    for (let i = 0; i < lecture.pages.length; i++) {
      avance({ fraction: 0.4 + 0.5 * (i / lecture.pages.length), message: 'Enregistrement des photos' });
      await storage.addFile(cours.id, { name: `Exercice ${numero} - page ${i + 1}.jpg`, kind: 'image', blob: lecture.pages[i] });
    }
    etape = 'enregistrement de la fiche';
    const suivante: Fiche = { ...fiche, exercices: [...fiche.exercices, exercice] };
    const c = await enregistrerFiche(storage, (await storage.listSongs()).find((x) => x.id === cours.id) ?? cours, suivante);
    avance({ fraction: 1, message: 'Terminé' });
    return { cours: c, fiche: suivante, exercice };
  } catch (e) {
    throw new Error(texteErreurDetaille(e, etape));
  }
}

/** Remplace un exercice de la fiche (points corrigés à la main) ou le retire (`exercice` absent). */
export async function changerExercice(storage: SongStorage, cours: SongRecord, fiche: Fiche, id: string, exercice?: Exercice): Promise<{ cours: SongRecord; fiche: Fiche }> {
  const suivante: Fiche = { ...fiche, exercices: fiche.exercices.flatMap((e) => (e.id === id ? (exercice ? [exercice] : []) : [e])) };
  let c = cours;
  if (!exercice) {
    const photos = photosDe(c).filter((f) => f.name.startsWith(`Exercice ${id.slice(1)} - `));
    if (photos.length) c = await storage.deleteFiles(c.id, photos);
  }
  return { cours: await enregistrerFiche(storage, c, suivante), fiche: suivante };
}

/** Questions où un point du cours sert, dans tous les exercices. */
export function usagesDe(fiche: Fiche, idPoint: string): { exercice: Exercice; n: number; texte: string; avec: string[] }[] {
  return fiche.exercices.flatMap((exercice) =>
    exercice.questions.filter((q) => q.points.includes(idPoint)).map((q) => ({ exercice, n: q.n, texte: q.texte, avec: q.points.filter((p) => p !== idPoint) })));
}
