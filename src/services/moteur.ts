// Le travail d'un service, avec l'historique : les entrées sont enregistrées d'abord (pour « Relancer » et
// « Refaire » sans rien renvoyer), puis le service tourne, puis ses fichiers sont enregistrés.
// Le fichier « traitement.json » de chaque élément garde ses entrées, ses réglages, ses sorties et ses infos.

import type { FileKind, SongFile, SongRecord, SongStorage } from '../socle/types';
import { noterTravail, texteErreurDetaille } from '../socle/navigateur/travaux';
import type { Service } from './catalogue';
import type { ValeursReglages } from './types';

export const MANIFESTE = 'traitement.json';

export interface Manifeste {
  /** Noms des fichiers d'entrée, dans l'ordre. */
  entrees: string[];
  reglages: ValeursReglages;
  sorties: { nom: string; libelle: string }[];
  infos: Record<string, string>;
}

export interface Progression { fraction: number; message: string }

const extension = (nom: string) => (nom.match(/\.([a-z0-9]+)$/i)?.[1] ?? '').toLowerCase();

/** Type d'un fichier d'après son extension : il dit comment le fichier s'ouvre. */
export function typeDe(nom: string): FileKind {
  const e = extension(nom);
  if (e === 'pdf') return 'pdf';
  if (['png', 'jpg', 'jpeg', 'webp', 'heic', 'heif', 'gif'].includes(e)) return 'image';
  if (['txt', 'srt'].includes(e)) return 'texte';
  if (e === 'json') return 'analyse';
  return 'audio';
}

/** Réglages de départ d'un service. */
export const reglagesDepart = (s: Service): ValeursReglages => Object.fromEntries(s.reglages.map((r) => [r.cle, r.defaut]));

const fichierDe = (e: SongRecord, nom: string) => e.fichiers.find((f) => f.name === nom);

export async function lireManifeste(storage: SongStorage, e: SongRecord): Promise<Manifeste | null> {
  const f = fichierDe(e, MANIFESTE);
  if (!f) return null;
  try { return JSON.parse(await (await storage.getFile(e.id, f)).text()) as Manifeste; } catch { return null; }
}

const json = (m: Manifeste) => new Blob([JSON.stringify(m)], { type: 'application/json' });

/** Nom d'une entrée enregistrée : « page 1.jpg », « voix 2.m4a ». */
function nomEntree(s: Service, i: number, f: File): string {
  const e = extension(f.name) || (s.entrees.type === 'image' ? 'jpg' : 'webm');
  return `${s.entrees.nom[0]} ${i + 1}.${e}`;
}

/**
 * Lance le service : nouvel élément (`entrees`), ou élément existant à relancer ou refaire (`element`,
 * avec ses entrées enregistrées et, si on les donne, de nouveaux réglages).
 */
export async function traiter(
  storage: SongStorage,
  service: Service,
  demande: { entrees: File[]; titre: string; reglages: ValeursReglages } | { element: SongRecord; reglages?: ValeursReglages },
  onProgress: (p: Progression) => void,
  onCree?: (e: SongRecord) => void,
): Promise<{ element: SongRecord; manifeste: Manifeste }> {
  await storage.prepare?.().catch(() => {});
  let element: SongRecord;
  let entrees: File[];
  let manifeste: Manifeste;
  if ('entrees' in demande) {
    onProgress({ fraction: 0.01, message: 'Enregistrement des fichiers donnés' });
    const noms = demande.entrees.map((f, i) => nomEntree(service, i, f));
    element = await storage.createSong(demande.titre.trim() || service.saisie.titre, demande.entrees[0], noms[0], undefined, service.entrees.type);
    for (let i = 1; i < demande.entrees.length; i++) {
      onProgress({ fraction: 0.01 + (0.04 * i) / demande.entrees.length, message: `Enregistrement des fichiers donnés (${i + 1} sur ${demande.entrees.length})` });
      await storage.addFile(element.id, { name: noms[i], kind: service.entrees.type, blob: demande.entrees[i] });
    }
    manifeste = { entrees: noms, reglages: demande.reglages, sorties: [], infos: {} };
    await storage.addFile(element.id, { name: MANIFESTE, kind: 'analyse', blob: json(manifeste) });
    entrees = demande.entrees;
  } else {
    element = demande.element;
    const lu = await lireManifeste(storage, element);
    if (!lu) throw new Error('Les fichiers donnés au départ sont introuvables : refaites-le depuis l’onglet « Nouveau ».');
    manifeste = { ...lu, reglages: demande.reglages ?? lu.reglages };
    onProgress({ fraction: 0.01, message: 'Lecture des fichiers déjà enregistrés' });
    entrees = [];
    for (const nom of manifeste.entrees) {
      const f = fichierDe(element, nom);
      if (!f) throw new Error(`Le fichier « ${nom} » est introuvable : refaites-le depuis l’onglet « Nouveau ».`);
      const b = await storage.getFile(element.id, f);
      entrees.push(new File([b], nom, { type: b.type }));
    }
  }
  onCree?.(element);
  noterTravail(element.id, true);
  let etape = 'préparation';
  try {
    element = await storage.updateSong(element.id, { statut: 'analyse', etape: 'Préparation', erreur: '' });
    const executer = await service.executer();
    etape = service.saisie.bouton.toLowerCase();
    let derniere = 0;
    const resultat = await executer({
      entrees,
      reglages: manifeste.reglages,
      titre: element.titre,
      avancer: (fraction, message) => {
        etape = message;
        onProgress({ fraction: 0.05 + 0.85 * fraction, message });
        // L'Historique suit l'avancement (au plus une écriture toutes les 2 s).
        const t = Date.now();
        if (t - derniere > 2000) { derniere = t; void storage.updateSong(element.id, { etape: message }).catch(() => {}); }
      },
    });
    etape = 'enregistrement des résultats';
    onProgress({ fraction: 0.92, message: 'Enregistrement des résultats' });
    // « Refaire » : les anciens résultats sont remplacés (supprimés définitivement).
    const anciens = [...manifeste.sorties.map((s) => fichierDe(element, s.nom)), fichierDe(element, MANIFESTE)].filter((f): f is SongFile => !!f);
    if (anciens.length) element = await storage.deleteFiles(element.id, anciens);
    for (const f of resultat.fichiers) await storage.addFile(element.id, { name: f.nom, kind: typeDe(f.nom), blob: f.blob });
    manifeste = { ...manifeste, sorties: resultat.fichiers.map((f) => ({ nom: f.nom, libelle: f.libelle })), infos: resultat.infos };
    await storage.addFile(element.id, { name: MANIFESTE, kind: 'analyse', blob: json(manifeste) });
    element = await storage.updateSong(element.id, { statut: 'termine', etape: '', erreur: '' });
    onProgress({ fraction: 1, message: 'Terminé' });
    return { element, manifeste };
  } catch (e) {
    const texte = texteErreurDetaille(e, etape);
    await storage.updateSong(element.id, { statut: 'erreur', etape: '', erreur: texte }).catch(() => {});
    throw new Error(texte);
  } finally {
    noterTravail(element.id, false);
  }
}
