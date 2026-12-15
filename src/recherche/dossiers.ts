// Recherche de travail — ce que l'application range elle-même dans le compte Google (stockage du socle) :
//   – « Mes CV modèles » : les CV de base (PDF) ;
//   – un dossier par offre suivie : le texte de l'offre, chaque version du CV adapté (avec les parties
//     validées), le CV final en PDF et la préparation d'entretien.
// Le lien entre une ligne du socle et son offre est gardé dans le champ `mesure` (inutile ici sinon).

import type { SongFile, SongRecord, SongStorage } from '../socle/types';
import type { CvAdapte, Preparation } from './ia';
import type { Offre } from './offres';
import { titreOffre } from './offres';

const MODELES = 'modeles-cv';
const cleOffre = (o: Offre) => `offre:${o.id}`;
const json = (v: unknown) => new Blob([JSON.stringify(v)], { type: 'application/json' });
const lireJson = async <T>(storage: SongStorage, r: SongRecord, f: SongFile) => JSON.parse(await (await storage.getFile(r.id, f)).text()) as T;

export const NOM_OFFRE = 'Offre.json';
export const NOM_CV_PDF = 'CV adapté.pdf';
export const NOM_PREPARATION = 'Préparation.json';
const nomVersion = (n: number) => `CV adapté - V${n}.json`;

// --- CV modèles ---

export interface Modele { nom: string; fichier: SongFile }

export async function modeles(storage: SongStorage): Promise<{ dossier: SongRecord | null; liste: Modele[] }> {
  const dossier = (await storage.listSongs()).find((r) => r.mesure === MODELES) ?? null;
  const liste = (dossier?.fichiers ?? []).filter((f) => f.kind === 'pdf').map((f) => ({ nom: f.name.replace(/\.pdf$/i, ''), fichier: f }));
  return { dossier, liste };
}

export async function ajouterModele(storage: SongStorage, pdf: Blob, nom: string): Promise<void> {
  const nomFichier = `${nom.replace(/\.pdf$/i, '').trim() || 'CV'}.pdf`;
  const { dossier } = await modeles(storage);
  if (dossier) { await storage.addFile(dossier.id, { name: nomFichier, kind: 'pdf', blob: pdf }); return; }
  const r = await storage.createSong('Mes CV modèles', pdf, nomFichier, undefined, 'pdf');
  await storage.updateSong(r.id, { mesure: MODELES, statut: 'termine' });
}

export async function supprimerModele(storage: SongStorage, dossier: SongRecord, m: Modele): Promise<void> {
  await storage.deleteFiles(dossier.id, [m.fichier]);
}

export async function lireModele(storage: SongStorage, dossier: SongRecord, m: Modele): Promise<Blob> {
  return storage.getFile(dossier.id, m.fichier);
}

/** Le modèle conseillé par la tâche planifiée (« TECH-LEAD (IA) » → TECH-LEAD), sinon le premier. */
export function modeleConseille(liste: Modele[], conseil: string): Modele | undefined {
  const c = conseil.toUpperCase();
  return liste.find((m) => c.startsWith(m.nom.toUpperCase())) ?? liste.find((m) => c.includes(m.nom.toUpperCase())) ?? liste[0];
}

// --- Dossier d'une offre ---

export interface ContenuOffre { lien: string; texte: string }
export interface VersionCv { cv: CvAdapte; valides: string[]; modele: string; date: string }

export async function trouverDossier(storage: SongStorage, o: Offre): Promise<SongRecord | null> {
  return (await storage.listSongs()).find((r) => r.mesure === cleOffre(o)) ?? null;
}

/** Crée le dossier de l'offre avec son texte (ou remplace le texte d'un dossier existant). */
export async function enregistrerOffre(storage: SongStorage, o: Offre, contenu: ContenuOffre): Promise<SongRecord> {
  const existant = await trouverDossier(storage, o);
  if (existant) {
    await storage.addFile(existant.id, { name: NOM_OFFRE, kind: 'analyse', blob: json(contenu) });
    return (await trouverDossier(storage, o)) ?? existant;
  }
  const r = await storage.createSong(titreOffre(o), json(contenu), NOM_OFFRE, undefined, 'analyse');
  return storage.updateSong(r.id, { mesure: cleOffre(o), statut: 'termine' });
}

export async function lireOffreRangee(storage: SongStorage, d: SongRecord): Promise<ContenuOffre | null> {
  const f = d.fichiers.find((x) => x.name === NOM_OFFRE);
  return f ? lireJson<ContenuOffre>(storage, d, f) : null;
}

export function versionsCv(d: SongRecord | null): number[] {
  return (d?.fichiers ?? []).map((f) => f.name.match(/^CV adapté - V(\d+)\.json$/)?.[1]).filter(Boolean).map(Number).sort((a, b) => a - b);
}

export async function lireVersion(storage: SongStorage, d: SongRecord, n: number): Promise<VersionCv> {
  const f = d.fichiers.find((x) => x.name === nomVersion(n));
  if (!f) throw new Error(`Version ${n} du CV introuvable.`);
  return lireJson<VersionCv>(storage, d, f);
}

/** Enregistre une version du CV (une même version est remplacée : parties validées). */
export async function enregistrerVersion(storage: SongStorage, d: SongRecord, n: number, v: VersionCv): Promise<SongRecord> {
  await storage.addFile(d.id, { name: nomVersion(n), kind: 'analyse', version: n, blob: json(v) });
  return relire(storage, d);
}

export async function enregistrerPdf(storage: SongStorage, d: SongRecord, pdf: Blob): Promise<SongRecord> {
  await storage.addFile(d.id, { name: NOM_CV_PDF, kind: 'pdf', blob: pdf });
  return relire(storage, d);
}

export async function lirePdf(storage: SongStorage, d: SongRecord): Promise<Blob | null> {
  const f = d.fichiers.find((x) => x.name === NOM_CV_PDF);
  return f ? storage.getFile(d.id, f) : null;
}

export async function enregistrerPreparation(storage: SongStorage, d: SongRecord, p: Preparation): Promise<SongRecord> {
  await storage.addFile(d.id, { name: NOM_PREPARATION, kind: 'analyse', blob: json(p) });
  return relire(storage, d);
}

export async function lirePreparation(storage: SongStorage, d: SongRecord): Promise<Preparation | null> {
  const f = d.fichiers.find((x) => x.name === NOM_PREPARATION);
  return f ? lireJson<Preparation>(storage, d, f) : null;
}

async function relire(storage: SongStorage, d: SongRecord): Promise<SongRecord> {
  return (await storage.listSongs()).find((r) => r.id === d.id) ?? d;
}
