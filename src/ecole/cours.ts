// École — un document du Suivi, cours ou série d'exercices : sa source (PDF, photos, texte d'un lien ou
// d'une saisie libre) et son découpage (« cours.json » ou « exercices.json »), rangés ensemble. La ligne du Suivi garde la spécialité, l'avancement et
// « 2/5 parties finalisées · 14 à retenir » : la liste s'affiche sans ouvrir chaque cours.

import { noterTravail, texteErreurDetaille } from '../socle/navigateur/travaux';
import type { Progression } from '../socle/ui/Travail';
import type { SongFile, SongRecord, SongStorage } from '../socle/types';
import { decouper, decouperExercices } from './ia';
import type { Source, SourcePrete } from './ia';
import { coursDepuisIA, exercicesDepuisIA, pointsDesCours, resume } from './modele';
import type { Cours, PointCours, Sorte } from './modele';

export const NOM_COURS = 'cours.json';
export const NOM_EXERCICES = 'exercices.json';
const NOMS = [NOM_COURS, NOM_EXERCICES];
export const fichierCours = (c: SongRecord): SongFile | undefined => c.fichiers.find((f) => f.kind === 'analyse' && NOMS.includes(f.name));
/** La sorte d'un élément du Suivi, lue dans le nom de son fichier (sans l'ouvrir). */
export const sorteDe = (c: SongRecord): Sorte => (c.fichiers.some((f) => f.kind === 'analyse' && f.name === NOM_EXERCICES) ? 'exercices' : 'cours');
const memeMatiere = (a: string | undefined, b: string) => (a ?? '').trim().toLocaleLowerCase('fr') === b.trim().toLocaleLowerCase('fr');
const nettoyer = (nom: string) => nom.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
const estPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

export async function chargerCours(storage: SongStorage, element: SongRecord): Promise<Cours> {
  const f = fichierCours(element);
  if (!f) throw new Error('Le découpage de ce cours est introuvable.');
  return JSON.parse(await (await storage.getFile(element.id, f)).text()) as Cours;
}

/** Écrit le cours (en remplaçant l'ancien fichier) et met à jour sa ligne du Suivi. */
export async function enregistrerCours(storage: SongStorage, element: SongRecord, cours: Cours): Promise<SongRecord> {
  let e = element;
  const ancien = fichierCours(e);
  if (ancien) e = await storage.deleteFiles(e.id, [ancien]);
  await storage.addFile(e.id, { name: cours.sorte === 'exercices' ? NOM_EXERCICES : NOM_COURS, kind: 'analyse', blob: new Blob([JSON.stringify(cours)], { type: 'application/json' }) });
  return storage.updateSong(e.id, { statut: 'termine', etape: '', erreur: '', ...resume(cours) });
}

/** Description courte de la source, gardée dans le cours. */
function detailSource(source: Source): string {
  if (source.genre === 'fichiers') return source.fichiers.map((f) => f.name).join(', ');
  if (source.genre === 'lien') return source.lien;
  return source.texte.length > 120 ? `${source.texte.slice(0, 117)}…` : source.texte;
}

/** Les cours d'une matière déjà dans le Suivi (pour relier des exercices, ou montrer « Où il sert »). */
export async function documentsDeLaMatiere(storage: SongStorage, matiere: string, sorte: Sorte): Promise<{ id: string; element: SongRecord; cours: Cours }[]> {
  const liste = (await storage.listSongs()).filter((c) => c.statut === 'termine' && fichierCours(c) && sorteDe(c) === sorte && memeMatiere(c.tonalite, matiere));
  const lus = await Promise.all(liste.map(async (element) => ({ id: element.id, element, cours: await chargerCours(storage, element) })));
  return lus;
}

/** Les points de tous les cours d'une matière, numérotés pour l'IA (« P1 »…). */
export async function pointsDeLaMatiere(storage: SongStorage, matiere: string): Promise<Map<string, PointCours>> {
  return pointsDesCours(await documentsDeLaMatiere(storage, matiere, 'cours'));
}

/** Crée le document : l'IA découpe (cours) ou relie aux points des cours (exercices), puis la source et le découpage sont rangés. */
export async function creerDocument(
  storage: SongStorage,
  source: Source,
  prete: SourcePrete,
  choix: { sorte: Sorte; titre: string; specialite: string },
  avance: (p: Progression) => void,
  surCree?: (c: SongRecord) => void,
): Promise<{ element: SongRecord; cours: Cours }> {
  await storage.prepare?.().catch(() => {});
  let element: SongRecord | null = null;
  let etape = choix.sorte === 'exercices' ? 'lecture des exercices par l’IA' : 'lecture du cours par l’IA';
  try {
    const sourceCours = { genre: source.genre, detail: detailSource(source) };
    let cours: Cours;
    if (choix.sorte === 'exercices') {
      etape = 'lecture des cours de la matière';
      avance({ fraction: 0.05, message: `Lecture des cours de ${choix.specialite}` });
      const points = await pointsDeLaMatiere(storage, choix.specialite);
      etape = 'lecture des exercices par l’IA';
      const { exercices, ia } = await decouperExercices(prete, points, (p) => avance({ fraction: 0.1 + 0.65 * p.fraction, message: p.message }));
      const parties = exercicesDepuisIA(exercices, points);
      if (!parties.length) throw new Error('L’IA n’a trouvé aucun exercice dans ce document. Essayez une photo plus nette, ou touchez « Changer » si c’est un cours.');
      cours = { sorte: 'exercices', titre: choix.titre.trim() || exercices.titre.trim() || 'Exercices', specialite: choix.specialite.trim() || exercices.specialite.trim() || 'Autre', source: sourceCours, ia, parties };
    } else {
      const { decoupage, ia } = await decouper(source, prete, (p) => avance({ fraction: 0.05 + 0.7 * p.fraction, message: p.message }));
      cours = { sorte: 'cours', ...coursDepuisIA(decoupage, sourceCours, ia, choix.specialite.trim() || undefined) };
      if (choix.titre.trim()) cours.titre = choix.titre.trim();
    }
    etape = 'enregistrement de la source';
    avance({ fraction: 0.8, message: 'Enregistrement' });
    const titre = nettoyer(cours.titre) || 'Cours';
    if (source.genre === 'fichiers') {
      const [premier, ...autres] = source.fichiers;
      element = await storage.createSong(titre, premier, premier.name, undefined, estPdf(premier) ? 'pdf' : 'image');
      noterTravail(element.id, true);
      surCree?.(element);
      for (const f of autres) await storage.addFile(element.id, { name: f.name, kind: estPdf(f) ? 'pdf' : 'image', blob: f });
    } else {
      const nom = source.genre === 'lien' ? 'Source.txt' : 'Saisie libre.txt';
      const texte = source.genre === 'lien' ? `${source.lien}\n\n${prete.texteSource ?? ''}` : source.texte;
      element = await storage.createSong(titre, new Blob([texte], { type: 'text/plain' }), nom, undefined, 'analyse');
      noterTravail(element.id, true);
      surCree?.(element);
    }
    etape = 'enregistrement du découpage';
    const fini = await enregistrerCours(storage, (await storage.listSongs()).find((c) => c.id === element!.id) ?? element, cours);
    avance({ fraction: 1, message: 'Terminé' });
    return { element: fini, cours };
  } catch (e) {
    const texte = texteErreurDetaille(e, etape);
    if (element) await storage.updateSong(element.id, { statut: 'erreur', etape: '', erreur: texte }).catch(() => {});
    throw new Error(texte);
  } finally {
    if (element) noterTravail(element.id, false);
  }
}
