// École — un cours du Suivi : sa source (PDF, photos, texte d'un lien ou d'une saisie libre) et son
// découpage « cours.json », rangés ensemble. La ligne du Suivi garde la spécialité, l'avancement et
// « 2/5 parties finalisées · 14 à retenir » : la liste s'affiche sans ouvrir chaque cours.

import { noterTravail, texteErreurDetaille } from '../socle/navigateur/travaux';
import type { Progression } from '../socle/ui/Travail';
import type { SongFile, SongRecord, SongStorage } from '../socle/types';
import { decouper } from './ia';
import type { Source } from './ia';
import { coursDepuisIA, resume } from './modele';
import type { Cours } from './modele';

export const NOM_COURS = 'cours.json';
export const fichierCours = (c: SongRecord): SongFile | undefined => c.fichiers.find((f) => f.kind === 'analyse' && f.name === NOM_COURS);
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
  await storage.addFile(e.id, { name: NOM_COURS, kind: 'analyse', blob: new Blob([JSON.stringify(cours)], { type: 'application/json' }) });
  return storage.updateSong(e.id, { statut: 'termine', etape: '', erreur: '', ...resume(cours) });
}

/** Description courte de la source, gardée dans le cours. */
function detailSource(source: Source): string {
  if (source.genre === 'fichiers') return source.fichiers.map((f) => f.name).join(', ');
  if (source.genre === 'lien') return source.lien;
  return source.texte.length > 120 ? `${source.texte.slice(0, 117)}…` : source.texte;
}

/** Crée le cours : la source est rangée, l'IA découpe, le découpage est enregistré. */
export async function creerCours(
  storage: SongStorage,
  source: Source,
  options: { titre?: string; specialite?: string },
  avance: (p: Progression) => void,
  surCree?: (c: SongRecord) => void,
): Promise<{ element: SongRecord; cours: Cours }> {
  await storage.prepare?.().catch(() => {});
  let element: SongRecord | null = null;
  let etape = 'lecture du cours par l’IA';
  try {
    const { decoupage, texteSource, ia } = await decouper(source, (p) => avance({ fraction: 0.05 + 0.7 * p.fraction, message: p.message }));
    const cours = coursDepuisIA(decoupage, { genre: source.genre, detail: detailSource(source) }, ia, options.specialite?.trim() || undefined);
    if (options.titre?.trim()) cours.titre = options.titre.trim();
    etape = 'enregistrement de la source';
    avance({ fraction: 0.8, message: 'Enregistrement du cours' });
    const titre = nettoyer(cours.titre) || 'Cours';
    if (source.genre === 'fichiers') {
      const [premier, ...autres] = source.fichiers;
      element = await storage.createSong(titre, premier, premier.name, undefined, estPdf(premier) ? 'pdf' : 'image');
      noterTravail(element.id, true);
      surCree?.(element);
      for (const f of autres) await storage.addFile(element.id, { name: f.name, kind: estPdf(f) ? 'pdf' : 'image', blob: f });
    } else {
      const nom = source.genre === 'lien' ? 'Source.txt' : 'Saisie libre.txt';
      const texte = source.genre === 'lien' ? `${source.lien}\n\n${texteSource ?? ''}` : source.texte;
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
