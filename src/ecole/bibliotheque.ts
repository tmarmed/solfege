// À l'école — version connectée à Google : les cours préparés (public/exemples-ecole/bibliotheque.json,
// refaits par tests/ecole/exemples.ts) sont déposés une fois dans le compte de l'utilisateur. Ils deviennent
// des documents comme les autres : l'avancement, les « Retenus » et les modifications sont gardés dans son
// tableur. Un cours ajouté plus tard à la liste est déposé à la connexion suivante ; un cours supprimé par
// l'utilisateur ne revient pas sur cet appareil.
// Ce fichier ne dépend que du modèle et des types du socle : il est testé seul (tests/ecole/bibliotheque.test.ts).

import type { SongRecord, SongStorage } from '../socle/types';
import { NOM_COURS, NOM_EXERCICES, resume } from './modele';
import type { Cours, Sorte } from './modele';

export interface CoursPrepare { cle: string; fichier: string; titre: string; specialite: string; sorte: Sorte }

/** Ce dont le dépôt a besoin autour de lui (remplacé dans les tests). */
export interface OutilsDepot {
  /** Lit un fichier JSON du dossier des cours préparés. */
  lire: (nom: string) => Promise<unknown>;
  attendre: (ms: number) => Promise<void>;
  /** Les clés déjà déposées sur cet appareil pour ce compte, et de quoi les noter. */
  deja: () => string[];
  noter: (cles: string[]) => void;
  /** Temps minimal par document : le tableur Google n'accepte qu'environ 60 écritures par minute. */
  pasMs: number;
  /** Attente avant un nouvel essai quand Google refuse (trop d'écritures). */
  repriseMs: number;
}

const pareil = (a: string | undefined, b: string) => (a ?? '').trim().toLocaleLowerCase('fr') === b.trim().toLocaleLowerCase('fr');
const sorteDe = (c: SongRecord): Sorte => (c.fichiers.some((f) => f.kind === 'analyse' && f.name === NOM_EXERCICES) ? 'exercices' : 'cours');
const nettoyer = (nom: string) => nom.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);

/** Trois essais, avec une attente entre deux : Google refuse parfois quand les écritures s'enchaînent. */
async function avecReprise<T>(tache: () => Promise<T>, outils: OutilsDepot): Promise<T> {
  for (let essai = 1; ; essai++) {
    try { return await tache(); } catch (e) {
      if (essai >= 3) throw e;
      await outils.attendre(outils.repriseMs);
    }
  }
}

/** Dépose les cours préparés qui manquent. Rend le nombre de documents déposés. */
export async function deposer(storage: SongStorage, outils: OutilsDepot, onChange: () => void): Promise<number> {
  const liste = (await outils.lire('bibliotheque.json')) as CoursPrepare[];
  const faits = new Set(outils.deja());
  if (liste.every((p) => faits.has(p.cle))) return 0;
  await storage.prepare?.().catch(() => {});
  // Déjà dans le tableur (déposé depuis un autre appareil) : même titre, même matière, même sorte.
  const presents = await storage.listSongs();
  const present = (p: CoursPrepare) => presents.some((c) => pareil(c.titre, nettoyer(p.titre)) && pareil(c.tonalite, p.specialite) && sorteDe(c) === p.sorte);
  let deposes = 0;
  for (const p of liste) {
    if (faits.has(p.cle)) continue;
    if (!present(p)) {
      const debut = Date.now();
      const cours = (await outils.lire(p.fichier)) as Cours;
      const blob = new Blob([JSON.stringify(cours)], { type: 'application/json' });
      const nom = p.sorte === 'exercices' ? NOM_EXERCICES : NOM_COURS;
      const cree = await avecReprise(() => storage.createSong(nettoyer(cours.titre) || 'Cours', blob, nom, undefined, 'analyse'), outils);
      await avecReprise(() => storage.updateSong(cree.id, { statut: 'termine', etape: '', erreur: '', ...resume(cours) }), outils);
      deposes++;
      onChange();
      const reste = outils.pasMs - (Date.now() - debut);
      if (reste > 0) await outils.attendre(reste);
    }
    faits.add(p.cle);
    outils.noter([...faits]);
  }
  return deposes;
}

let enCours: Promise<void> | null = null;

/** Branché sur le socle (`premiereConnexion`) : un seul dépôt à la fois, sans bruit en cas d'échec (repris à la connexion suivante). */
export function deposerCoursPrepares(storage: SongStorage, email: string, onChange: () => void): Promise<void> {
  const base = new URL('exemples-ecole/', new URL(import.meta.env.BASE_URL, window.location.href)).href;
  const cle = `ecole.cours-prepares.${email}`;
  enCours ??= deposer(storage, {
    lire: async (nom) => {
      const r = await fetch(base + nom);
      if (!r.ok) throw new Error(`Cours préparé introuvable : ${nom}`);
      return r.json();
    },
    attendre: (ms) => new Promise((r) => setTimeout(r, ms)),
    deja: () => { try { return JSON.parse(localStorage.getItem(cle) ?? '[]') as string[]; } catch { return []; } },
    noter: (cles) => { try { localStorage.setItem(cle, JSON.stringify(cles)); } catch { /* stockage indisponible */ } },
    pasMs: 2500,
    repriseMs: 20000,
  }, onChange).then(() => undefined).finally(() => { enCours = null; });
  return enCours;
}
