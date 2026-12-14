// Balade : fabrication d'un lieu et lecture de ses fichiers, communes à « Nouveau » et à l'Historique.
// Un lieu = une ligne de l'historique (SongRecord) avec :
//   – la photo d'origine (type « image ») ;
//   – « Aperçu.jpg » (type « image ») : petite image pour l'Historique ;
//   – « <nom>.spz » (type « scene ») : le lieu en 3D ;
//   – « infos.json » (type « analyse ») : réglages de la visite (distances, focale…).

import type { PackedSplats } from '@sparkjsdev/spark';
import { appareil } from '../socle/navigateur/journal';
import type { SongFile, SongRecord, SongStorage } from '../socle/types';
import type { InfosLieu } from './moteur';
import { ErreurScene, apercu, calculerScene, lirePhoto, versPackedSplats, versSpz } from './moteur';

export const NOM_APERCU = 'Aperçu.jpg';
export const NOM_INFOS = 'infos.json';

const nettoyer = (nom: string) => nom.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Lieu';

export const photoDe = (lieu: SongRecord): SongFile | undefined => lieu.fichiers.find((f) => f.kind === 'image' && f.name !== NOM_APERCU);
export const apercuDe = (lieu: SongRecord): SongFile | undefined => lieu.fichiers.find((f) => f.kind === 'image' && f.name === NOM_APERCU);
export const sceneDe = (lieu: SongRecord): SongFile | undefined => lieu.fichiers.find((f) => f.kind === 'scene');
export const infosDe = (lieu: SongRecord): SongFile | undefined => lieu.fichiers.find((f) => f.kind === 'analyse' && f.name === NOM_INFOS);
export const nomScene = (titre: string) => `${nettoyer(titre)}.spz`;

/** Nom proposé pour un nouveau lieu : le nom du fichier, ou « Photo du 13 décembre » pour une photo prise. */
export function nomPropose(fichier: File): string {
  const base = fichier.name.replace(/\.[^.]+$/, '');
  if (!base || /^(image|photo|img|dsc|pxl)[\s_-]?\d/i.test(base) || /^\d+$/.test(base)) {
    return `Photo du ${new Date(fichier.lastModified || Date.now()).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`;
  }
  return nettoyer(base.replace(/[_]+/g, ' '));
}

// Fabrications lancées sur cet appareil et pas encore finies : si la page est rechargée, elles sont
// perdues, et l'Historique doit le dire (au lieu de rester sur « en cours »).
const CLE_EN_COURS = 'balade.en-cours';
export function enCours(): string[] {
  try { return JSON.parse(localStorage.getItem(CLE_EN_COURS) ?? '[]') as string[]; } catch { return []; }
}
function noterEnCours(id: string, actif: boolean) {
  const ids = enCours().filter((x) => x !== id);
  if (actif) ids.push(id);
  try { localStorage.setItem(CLE_EN_COURS, JSON.stringify(ids)); } catch { /* stockage indisponible */ }
}

/** Texte d'erreur détaillé et copiable : ce qui s'est passé, l'étape atteinte, l'appareil. */
export function texteErreur(e: unknown, etape?: string): string {
  const a = appareil();
  const message = e instanceof Error ? e.message : String(e);
  const ou = e instanceof ErreurScene ? e.etape : etape ?? 'inconnue';
  const memoire = a.memoire ? `, ${a.memoire} Go de mémoire` : '';
  return `${message}\nÉtape : ${ou}\nAppareil : ${a.nom}${memoire}, ${a.coeurs ?? '?'} cœurs`;
}

export interface Progression { fraction: number; message: string }

/**
 * Fabrique le lieu en 3D et l'enregistre.
 * – `photo` : nouvelle photo (crée un lieu) ; sans elle, `lieu` est refait depuis sa photo enregistrée
 *   (« Relancer » après une erreur, ou « Refaire ») : la photo n'est jamais renvoyée.
 * Renvoie le lieu enregistré et les taches déjà prêtes à afficher (pas besoin de relire le fichier).
 */
export async function fabriquerLieu(
  storage: SongStorage,
  demande: { photo: File; titre: string } | { lieu: SongRecord },
  onProgress: (p: Progression) => void,
  onCree?: (lieu: SongRecord) => void,
): Promise<{ lieu: SongRecord; splats: PackedSplats; infos: InfosLieu }> {
  await storage.prepare?.().catch(() => {});
  let lieu: SongRecord;
  let fichier: Blob;
  let etape = 'enregistrement de la photo';
  if ('photo' in demande) {
    onProgress({ fraction: 0.01, message: 'Enregistrement de la photo' });
    lieu = await storage.createSong(nettoyer(demande.titre), demande.photo, demande.photo.name || 'photo.jpg', undefined, 'image');
    fichier = demande.photo;
  } else {
    lieu = demande.lieu;
    const photo = photoDe(lieu);
    if (!photo) throw new Error('La photo de ce lieu est introuvable : il ne peut pas être refait.');
    etape = 'lecture de la photo enregistrée';
    onProgress({ fraction: 0.01, message: 'Lecture de la photo enregistrée' });
    fichier = await storage.getFile(lieu.id, photo);
  }
  onCree?.(lieu);
  noterEnCours(lieu.id, true);
  try {
    lieu = await storage.updateSong(lieu.id, { statut: 'analyse', etape: 'Préparation', erreur: '' });
    etape = 'lecture de la photo';
    const image = await lirePhoto(fichier);
    let derniere = 0;
    const { scene, moteur } = await calculerScene(image, (fraction, message) => {
      onProgress({ fraction: 0.03 + 0.8 * fraction, message });
      // L'Historique suit l'avancement (au plus une écriture toutes les 2 s).
      const t = Date.now();
      if (t - derniere > 2000) { derniere = t; void storage.updateSong(lieu.id, { etape: message }).catch(() => {}); }
    });
    etape = 'mise au format 3D (.spz)';
    onProgress({ fraction: 0.85, message: 'Mise au format 3D' });
    const splats = versPackedSplats(scene);
    const spz = await versSpz(splats);
    const infos: InfosLieu = { ...scene.infos, moteur, photo: { largeur: image.width, hauteur: image.height } };
    const petite = await apercu(image);
    image.close();

    etape = 'enregistrement du lieu';
    onProgress({ fraction: 0.9, message: 'Enregistrement du lieu' });
    // « Refaire » : les anciens fichiers du lieu sont remplacés (supprimés définitivement).
    const anciens = [sceneDe(lieu), apercuDe(lieu), infosDe(lieu)].filter((f): f is SongFile => !!f);
    if (anciens.length) lieu = await storage.deleteFiles(lieu.id, anciens);
    await storage.addFile(lieu.id, { name: nomScene(lieu.titre), kind: 'scene', blob: spz });
    await storage.addFile(lieu.id, { name: NOM_APERCU, kind: 'image', blob: petite });
    await storage.addFile(lieu.id, { name: NOM_INFOS, kind: 'analyse', blob: new Blob([JSON.stringify(infos)], { type: 'application/json' }) });
    lieu = await storage.updateSong(lieu.id, { statut: 'termine', etape: '', erreur: '' });
    onProgress({ fraction: 1, message: 'Lieu prêt' });
    return { lieu, splats, infos };
  } catch (e) {
    const texte = texteErreur(e, etape);
    await storage.updateSong(lieu.id, { statut: 'erreur', etape: '', erreur: texte }).catch(() => {});
    throw new Error(texte);
  } finally {
    noterEnCours(lieu.id, false);
  }
}

/** Contenu pour la visite : le fichier .spz et les réglages enregistrés. */
export async function chargerLieu(storage: SongStorage, lieu: SongRecord): Promise<{ splats: Blob; infos: InfosLieu | null }> {
  const scene = sceneDe(lieu);
  if (!scene) throw new Error('Ce lieu n’a pas encore de version en 3D.');
  const infos = infosDe(lieu);
  const [splats, texte] = await Promise.all([
    storage.getFile(lieu.id, scene),
    infos ? storage.getFile(lieu.id, infos).then((b) => b.text()).catch(() => null) : Promise.resolve(null),
  ]);
  let lus: InfosLieu | null = null;
  try { lus = texte ? (JSON.parse(texte) as InfosLieu) : null; } catch { /* réglages par défaut */ }
  return { splats, infos: lus };
}

/** Points en 3D, distances : texte séparé par des virgules (comme les infos d'un morceau). */
export function elementsLieu(i: InfosLieu): string[] {
  const n = i.nombre.photo + i.nombre.fond + i.nombre.marge + (i.nombre.secours ?? 0);
  return [
    `photo ${i.photo.largeur} × ${i.photo.hauteur}`,
    `${new Intl.NumberFormat('fr-FR').format(n)} points en 3D`,
    `objets les plus proches à ${i.procheM.toFixed(1).replace('.', ',')} m`,
  ];
}
