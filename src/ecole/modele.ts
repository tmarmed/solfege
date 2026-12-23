// École — le cours découpé par l'IA : un arbre de blocs (parties, sous-parties… aussi profond que le
// document), et dans chaque bloc les éléments à retenir (formule, définition…) avec leur texte d'origine.
// Chaque bloc a son avancement (À lire / En cours / Finalisé) et ses versions (composant commun du socle).
// Deux sortes de documents, rangés par matière : un COURS (parties → éléments à retenir) et une SÉRIE
// D'EXERCICES (exercices → questions ; chaque question a les points du cours à utiliser et sa réponse).
// Les deux sont le même arbre de blocs : mêmes avancements, mêmes versions, même fiche.
// Ce fichier ne dépend que du socle : il est testé seul (tests/ecole/modele.test.ts).

import { ajouterVersion, premiereVersion } from '../socle/versionsBloc';
import type { Versionne } from '../socle/versionsBloc';

export const TYPES = ['Formule', 'Définition', 'Théorème', 'Propriété', 'Méthode', 'Date', 'Chiffre', 'Exemple', 'À retenir'] as const;
export type TypeElement = (typeof TYPES)[number];

export type Statut = 'a_lire' | 'en_cours' | 'finalise';
export const LIBELLE_STATUT: Record<Statut, string> = { a_lire: 'À lire', en_cours: 'En cours', finalise: 'Finalisé' };
export const STATUT_SUIVANT: Record<Statut, Statut> = { a_lire: 'en_cours', en_cours: 'finalise', finalise: 'a_lire' };

export interface Element {
  id: string;
  type: TypeElement;
  titre: string;
  /** Ce qu'il faut retenir (la formule, la phrase…), court. */
  retenir: string;
  /** Le passage du texte d'origine d'où il vient. */
  origine: string;
  page?: number;
}

/** Un point d'un cours de la matière, recopié dans la question qui s'en sert (affiché sans rouvrir le cours). */
export interface PointCours {
  /** Identifiant du cours dans le Suivi, et de l'élément dans ce cours. */
  cours: string;
  element: string;
  coursTitre: string;
  /** « Cinématique › Mouvement circulaire » : où il est dans le cours. */
  chemin: string;
  type: TypeElement;
  titre: string;
  retenir: string;
}

/** Une question d'exercice : son texte, les points du cours à utiliser (d'abord), et la réponse (cachée). */
export interface Question {
  texte: string;
  points: PointCours[];
  reponse: string;
}

/** Ce que contient un bloc (ce qui change d'une version à l'autre). */
export interface Contenu {
  titre: string;
  elements: Element[];
  enfants: Noeud[];
  /** Exercices : l'énoncé d'un exercice. */
  enonce?: string;
  /** Exercices : le bloc est une question. */
  question?: Question;
}

export interface Noeud extends Contenu {
  /** « 1 », « 1.2 », « 1.2.3 »… */
  id: string;
  statut: Statut;
  /** Versions de ce bloc (absent tant qu'on ne l'a ni régénéré ni modifié). */
  historique?: Versionne<Contenu>;
}

/** Nom du fichier qui garde le découpage, selon la sorte du document. */
export const NOM_COURS = 'cours.json';
export const NOM_EXERCICES = 'exercices.json';

export type GenreSource = 'fichiers' | 'lien' | 'saisie';
export type Sorte = 'cours' | 'exercices';
export const SORTES: { id: Sorte; nom: string; pluriel: string; icone: string }[] = [
  { id: 'cours', nom: 'Cours', pluriel: 'Cours', icone: '📘' },
  { id: 'exercices', nom: 'Série d’exercices', pluriel: 'Séries d’exercices', icone: '✏️' },
];

export interface Cours {
  /** Absent : un cours (fichiers d'avant les exercices). */
  sorte?: Sorte;
  titre: string;
  specialite: string;
  source: { genre: GenreSource; detail: string };
  /** Nom de l'IA qui a fait le découpage. */
  ia?: string;
  parties: Noeud[];
  /** Versions du cours entier. */
  historique?: Versionne<{ titre: string; parties: Noeud[] }>;
  /** Les points « Retenus » (sus par cœur), repérés par leur texte : ils le restent d'une version à l'autre. */
  retenus?: string[];
}

/** Réponse de l'IA, à plat (plus sûr qu'un arbre pour toutes les IA) : les blocs, puis les éléments. */
export interface DecoupageIA {
  titre: string;
  specialite: string;
  blocs: { id: string; titre: string }[];
  elements: { bloc: string; type: string; titre: string; retenir: string; origine: string; page: number }[];
}

const texte = { type: 'string' } as const;
export const SCHEMA_DECOUPAGE = {
  type: 'object',
  properties: {
    titre: texte,
    specialite: texte,
    blocs: { type: 'array', items: { type: 'object', properties: { id: texte, titre: texte }, required: ['id', 'titre'], additionalProperties: false } },
    elements: {
      type: 'array',
      items: {
        type: 'object',
        properties: { bloc: texte, type: { type: 'string', enum: [...TYPES] }, titre: texte, retenir: texte, origine: texte, page: { type: 'integer' } },
        required: ['bloc', 'type', 'titre', 'retenir', 'origine', 'page'],
        additionalProperties: false,
      },
    },
  },
  required: ['titre', 'specialite', 'blocs', 'elements'],
  additionalProperties: false,
} as const;

const numeros = (id: string) => id.split('.').map((n) => Number(n) || 0);
function comparerIds(a: string, b: string): number {
  const x = numeros(a); const y = numeros(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] ?? -1) - (y[i] ?? -1); if (d) return d; }
  return 0;
}
const nettoyerId = (id: string) => id.trim().replace(/[^0-9.]/g, '').replace(/\.+/g, '.').replace(/^\.|\.$/g, '');
const typeValide = (t: string): TypeElement => ((TYPES as readonly string[]).includes(t) ? (t as TypeElement) : 'À retenir');

/**
 * Construit l'arbre à partir de la réponse à plat. `prefixe` : identifiant du bloc régénéré (ses enfants
 * deviennent « prefixe.1 »…). Les numéros sont refaits dans l'ordre (1, 2, 3…), quels que soient ceux de l'IA.
 */
export function construireArbre(d: Pick<DecoupageIA, 'blocs' | 'elements'>, prefixe = ''): { elementsRacine: Element[]; parties: Noeud[] } {
  const blocs = new Map<string, Noeud>();
  const assurer = (id: string, titre = ''): Noeud => {
    let n = blocs.get(id);
    if (!n) { n = { id, titre, statut: 'a_lire', elements: [], enfants: [] }; blocs.set(id, n); }
    else if (titre && !n.titre) n.titre = titre;
    return n;
  };
  for (const b of d.blocs) { const id = nettoyerId(b.id); if (id) assurer(id, b.titre.trim()); }
  const racine: Element[] = [];
  let compteur = 0;
  for (const e of d.elements) {
    const el: Element = { id: `e${++compteur}`, type: typeValide(e.type), titre: e.titre.trim(), retenir: e.retenir.trim(), origine: e.origine.trim(), ...(e.page > 0 ? { page: e.page } : {}) };
    const id = nettoyerId(e.bloc);
    if (id) assurer(id).elements.push(el); else racine.push(el);
  }
  // Parents manquants (« 2.1 » sans « 2 ») créés au passage.
  for (const id of [...blocs.keys()]) {
    const parties = id.split('.');
    for (let i = 1; i < parties.length; i++) assurer(parties.slice(0, i).join('.'));
  }
  const tries = [...blocs.values()].sort((a, b) => comparerIds(a.id, b.id));
  const sommets: Noeud[] = [];
  for (const n of tries) {
    const parent = n.id.includes('.') ? blocs.get(n.id.slice(0, n.id.lastIndexOf('.'))) : undefined;
    (parent ? parent.enfants : sommets).push(n);
  }
  const renumeroter = (liste: Noeud[], base: string) => liste.forEach((n, i) => {
    n.id = base ? `${base}.${i + 1}` : String(i + 1);
    if (!n.titre) n.titre = `Partie ${n.id}`;
    renumeroter(n.enfants, n.id);
  });
  renumeroter(sommets, prefixe);
  return { elementsRacine: racine, parties: sommets };
}

/** Le cours tiré de la réponse de l'IA (les éléments hors de tout bloc vont dans un bloc « À retenir »). */
export function coursDepuisIA(d: DecoupageIA, source: Cours['source'], ia: string, specialiteImposee?: string): Cours {
  const { elementsRacine, parties } = construireArbre(d);
  if (elementsRacine.length) parties.unshift({ id: '0', titre: 'À retenir', statut: 'a_lire', elements: elementsRacine, enfants: [] });
  if (parties.length === 0) throw new Error('L’IA n’a trouvé aucune partie dans ce document. Essayez avec un document plus lisible, ou une autre IA.');
  renumeroterParties(parties);
  return { titre: d.titre.trim() || 'Cours', specialite: (specialiteImposee || d.specialite).trim() || 'Autre', source, ia, parties };
}

function renumeroterSousArbre(n: Noeud, id: string): void {
  n.id = id;
  n.enfants.forEach((e, i) => renumeroterSousArbre(e, `${id}.${i + 1}`));
}

/** Renumérote les parties d'un cours (1, 1.1, 1.2, 2…), dans l'ordre. */
export function renumeroterParties(parties: Noeud[]): Noeud[] {
  parties.forEach((p, i) => renumeroterSousArbre(p, String(i + 1)));
  return parties;
}

/** Tous les blocs, dans l'ordre de lecture, avec leur profondeur. */
export function parcourir(parties: Noeud[], profondeur = 0, chemin: string[] = []): { noeud: Noeud; profondeur: number; chemin: string[] }[] {
  return parties.flatMap((n) => [{ noeud: n, profondeur, chemin }, ...parcourir(n.enfants, profondeur + 1, [...chemin, n.titre])]);
}

export function trouver(parties: Noeud[], id: string): Noeud | undefined {
  return parcourir(parties).find((x) => x.noeud.id === id)?.noeud;
}

/** Remplace le bloc `id` par `f(bloc)` (le reste de l'arbre est recopié tel quel). */
export function remplacerBloc(parties: Noeud[], id: string, f: (n: Noeud) => Noeud): Noeud[] {
  return parties.map((n) => (n.id === id ? f(n) : { ...n, enfants: remplacerBloc(n.enfants, id, f) }));
}

export const nombreElements = (parties: Noeud[]): number => parcourir(parties).reduce((s, x) => s + x.noeud.elements.length, 0);

/** Avancement du cours, tiré de celui de ses parties. */
export function statutCours(parties: Noeud[]): Statut {
  if (parties.length && parties.every((p) => p.statut === 'finalise')) return 'finalise';
  if (parties.some((p) => p.statut !== 'a_lire')) return 'en_cours';
  return 'a_lire';
}

/** Contenu d'un bloc, sans les versions de ses sous-blocs (une version ne garde pas les versions). */
export function contenuDe(n: Contenu): Contenu {
  const extra = (x: Contenu) => ({ ...(x.enonce !== undefined ? { enonce: x.enonce } : {}), ...(x.question ? { question: x.question } : {}) });
  const sansHistorique = (x: Noeud): Noeud => ({ id: x.id, titre: x.titre, statut: x.statut, elements: x.elements, enfants: x.enfants.map(sansHistorique), ...extra(x) });
  return { titre: n.titre, elements: n.elements, enfants: n.enfants.map(sansHistorique), ...extra(n) };
}

/** Nouvelle version d'un bloc (la première version, s'il n'en avait pas, est son contenu actuel). */
export function versionnerBloc(n: Noeud, contenu: Contenu, origine: string): Noeud {
  const h = n.historique ?? premiereVersion(contenuDe(n));
  const avant = new Map(parcourir(n.enfants).map((x) => [x.noeud.titre, x.noeud.statut]));
  // Les sous-blocs gardent leur avancement quand leur titre ne change pas.
  const garderStatuts = (liste: Noeud[]): Noeud[] => liste.map((x) => ({ ...x, statut: avant.get(x.titre) ?? x.statut, enfants: garderStatuts(x.enfants) }));
  const c = { ...contenu, enfants: garderStatuts(contenu.enfants) };
  return { ...n, ...c, historique: ajouterVersion(h, contenuDe(c), origine) };
}

/** Affiche une autre version d'un bloc. */
export function appliquerVersion(n: Noeud, h: Versionne<Contenu>): Noeud {
  const c = h.versions[h.active].contenu;
  return { ...n, titre: c.titre, elements: c.elements, enfants: c.enfants, enonce: c.enonce, question: c.question, historique: h };
}

/** Les questions d'une série d'exercices (les blocs qui portent une question), dans l'ordre. */
export const questionsDe = (parties: Noeud[]): Noeud[] => parcourir(parties).map((x) => x.noeud).filter((n) => n.question);

/** Avancement d'un document : celui de ses parties (cours) ou de ses questions (exercices). */
export function avancement(c: Cours): Statut {
  return c.sorte === 'exercices' ? statutCours(questionsDe(c.parties)) : statutCours(c.parties);
}

/** Part finalisée (0 à 1) : parties d'un cours, questions d'une série. */
export function partFinalisee(c: Pick<Cours, 'sorte' | 'parties'>): number {
  const liste = c.sorte === 'exercices' ? questionsDe(c.parties) : c.parties;
  return liste.length ? liste.filter((p) => p.statut === 'finalise').length / liste.length : 0;
}

/** Repère d'un point pour « Retenu » : son titre et ce qu'il faut retenir (pas son numéro, refait par l'IA). */
export const cleRetenu = (e: Pick<Element, 'titre' | 'retenir'>): string => `${e.titre.trim()}\n${e.retenir.trim()}`;

export const estRetenu = (c: Pick<Cours, 'retenus'>, e: Element): boolean => !!c.retenus?.includes(cleRetenu(e));

/** Points retenus sur le total, pour tout le cours ou pour quelques blocs (une partie et ses sous-parties). */
export function compterRetenus(c: Pick<Cours, 'retenus'>, blocs: Noeud[]): { retenus: number; total: number } {
  const els = parcourir(blocs).flatMap((x) => x.noeud.elements);
  return { retenus: els.filter((e) => estRetenu(c, e)).length, total: els.length };
}

/** Coche ou décoche « Retenu » ; les repères des points qui n'existent plus sont oubliés au passage. */
export function basculerRetenu(c: Cours, e: Element): Cours {
  const existants = new Set(parcourir(c.parties).flatMap((x) => x.noeud.elements.map(cleRetenu)));
  const cle = cleRetenu(e);
  const avant = (c.retenus ?? []).filter((k) => existants.has(k) && k !== cle);
  return { ...c, retenus: estRetenu(c, e) ? avant : [...avant, cle] };
}

const pluriel = (n: number, mot: string, motPluriel = `${mot}s`) => `${n} ${n > 1 ? motPluriel : mot}`;

/** Résumé gardé dans la ligne du Suivi (affiché sans ouvrir chaque cours). */
export function resume(c: Cours): { tonalite: string; mesure: string; instruments: string[] } {
  if (c.sorte === 'exercices') {
    const qs = questionsDe(c.parties);
    const fin = qs.filter((q) => q.statut === 'finalise').length;
    return { tonalite: c.specialite, mesure: LIBELLE_STATUT[avancement(c)], instruments: [pluriel(c.parties.length, 'exercice'), `${fin}/${qs.length} question${qs.length > 1 ? 's' : ''} finalisée${qs.length > 1 ? 's' : ''}`] };
  }
  const n = c.parties.length;
  const { retenus, total } = compterRetenus(c, c.parties);
  const finies = c.parties.filter((p) => p.statut === 'finalise').length;
  return { tonalite: c.specialite, mesure: LIBELLE_STATUT[statutCours(c.parties)], instruments: [`${finies}/${n} partie${n > 1 ? 's' : ''} finalisée${n > 1 ? 's' : ''}`, `${retenus}/${total} retenu${total > 1 ? 's' : ''}`] };
}

/** Un élément trouvé par la recherche, avec le chemin de son bloc. */
export interface Trouve { element: Element; bloc: Noeud; chemin: string[] }

/** Recherche dans un cours : texte (sans accents ni majuscules) et types cochés (aucun coché = tous). */
export function chercher(c: Cours, texteCherche: string, types: TypeElement[]): Trouve[] {
  const simple = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const mots = simple(texteCherche).split(/\s+/).filter(Boolean);
  const out: Trouve[] = [];
  for (const { noeud, chemin } of parcourir(c.parties)) {
    for (const e of noeud.elements) {
      if (types.length && !types.includes(e.type)) continue;
      const tout = simple(`${e.titre} ${e.retenir} ${e.origine} ${noeud.titre}`);
      if (mots.every((m) => tout.includes(m))) out.push({ element: e, bloc: noeud, chemin: [...chemin, noeud.titre] });
    }
  }
  return out;
}

/** Couleur d'une spécialité (toujours la même pour un même nom), comme la couleur d'un domaine dans Président. */
const COULEURS = ['#1A73E8', '#8E24AA', '#795548', '#00897B', '#E37400', '#C2185B', '#188038', '#5E35B1'];
export function couleurSpecialite(nom: string): string {
  let h = 0;
  for (const ch of nom) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COULEURS[h % COULEURS.length];
}

/** Les points de tous les cours d'une matière, numérotés « P1 », « P2 »… pour l'IA. */
export function pointsDesCours(cours: { id: string; cours: Cours }[]): Map<string, PointCours> {
  const out = new Map<string, PointCours>();
  for (const { id, cours: c } of cours) {
    for (const { noeud, chemin } of parcourir(c.parties)) {
      for (const e of noeud.elements) {
        out.set(`P${out.size + 1}`, { cours: id, element: e.id, coursTitre: c.titre, chemin: [...chemin, noeud.titre].join(' › '), type: e.type, titre: e.titre, retenir: e.retenir });
      }
    }
  }
  return out;
}

/** Réponse de l'IA pour une série d'exercices, à plat : les exercices, puis les questions. */
export interface ExercicesIA {
  titre: string;
  specialite: string;
  exercices: { id: string; titre: string; enonce: string }[];
  questions: { exercice: string; texte: string; points: string[]; reponse: string }[];
}

export const SCHEMA_EXERCICES = {
  type: 'object',
  properties: {
    titre: texte,
    specialite: texte,
    exercices: { type: 'array', items: { type: 'object', properties: { id: texte, titre: texte, enonce: texte }, required: ['id', 'titre', 'enonce'], additionalProperties: false } },
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: { exercice: texte, texte, points: { type: 'array', items: texte }, reponse: texte },
        required: ['exercice', 'texte', 'points', 'reponse'],
        additionalProperties: false,
      },
    },
  },
  required: ['titre', 'specialite', 'exercices', 'questions'],
  additionalProperties: false,
} as const;

/** Construit les blocs d'une série : un bloc par exercice (avec son énoncé), un sous-bloc par question. */
export function exercicesDepuisIA(d: Pick<ExercicesIA, 'exercices' | 'questions'>, points: Map<string, PointCours>): Noeud[] {
  const parId = new Map<string, Noeud>();
  const liste: Noeud[] = [];
  const assurer = (id: string, titre = '', enonce = ''): Noeud => {
    const cle = id.trim() || String(liste.length + 1);
    let n = parId.get(cle);
    if (!n) { n = { id: cle, titre, statut: 'a_lire', elements: [], enfants: [], enonce }; parId.set(cle, n); liste.push(n); }
    return n;
  };
  for (const e of d.exercices) assurer(e.id, e.titre.trim(), e.enonce.trim());
  for (const q of d.questions) {
    const ex = assurer(q.exercice);
    const pts = [...new Set(q.points.map((p) => p.trim().toUpperCase()))].map((p) => points.get(p)).filter((p): p is PointCours => !!p);
    ex.enfants.push({ id: '', titre: `Question ${ex.enfants.length + 1}`, statut: 'a_lire', elements: [], enfants: [], question: { texte: q.texte.trim(), points: pts, reponse: q.reponse.trim() } });
  }
  liste.forEach((n, i) => { if (!n.titre) n.titre = `Exercice ${i + 1}`; });
  return renumeroterParties(liste);
}

/** Les points d'une série reliés à un cours : pour chaque élément du cours, les questions qui s'en servent (« Où il sert »). */
export function usagesDansSerie(coursId: string, serie: Cours, serieId: string): Map<string, { serie: string; serieTitre: string; chemin: string }[]> {
  const out = new Map<string, { serie: string; serieTitre: string; chemin: string }[]>();
  for (const { noeud, chemin } of parcourir(serie.parties)) {
    for (const p of noeud.question?.points ?? []) {
      if (p.cours !== coursId) continue;
      const l = out.get(p.element) ?? [];
      l.push({ serie: serieId, serieTitre: serie.titre, chemin: [...chemin, noeud.titre].join(' › ') });
      out.set(p.element, l);
    }
  }
  return out;
}
