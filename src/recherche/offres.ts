// Recherche de travail — une offre = une ligne du tableau de suivi (le Google Sheet rempli chaque matin
// par la tâche planifiée). L'application lit ses colonnes par leur titre (« Décision », « Date d'envoi »…)
// et n'écrit que dans les colonnes de suivi : Décision, Date d'envoi, Réponse, Entretien.
// Les colonnes calculées (Relance S+1, S+2) ne sont jamais touchées.

import type { EtapeTunnel } from '../socle/ui/Tunnel';

export interface Offre {
  /** Identifiant stable : onglet + lien de l'offre (ou entreprise, poste et date). */
  id: string;
  /** Onglet du tableau (« Client direct », « ESN »…) et numéro de ligne (vérifié avant chaque écriture). */
  onglet: string;
  ligne: number;
  date: string;
  entreprise: string;
  clientFinal: string;
  secteur: string;
  poste: string;
  lieu: string;
  teletravail: string;
  source: string;
  lien: string;
  note: string;
  cvRecommande: string;
  decision: string;
  dateEnvoi: string;
  relance1: string;
  relance2: string;
  reponse: string;
  entretien: string;
  commentaires: string;
}

/** Les champs d'une offre et le titre de leur colonne (plusieurs titres possibles selon l'onglet). */
export const COLONNES: Record<Exclude<keyof Offre, 'id' | 'onglet' | 'ligne'>, string[]> = {
  date: ['date repérée', 'date'],
  entreprise: ['entreprise', 'esn / cabinet', 'esn'],
  clientFinal: ['client final'],
  secteur: ['secteur'],
  poste: ['poste'],
  lieu: ['lieu'],
  teletravail: ['télétravail'],
  source: ['source'],
  lien: ['lien offre', 'lien'],
  note: ['note'],
  cvRecommande: ['cv recommandé', 'cv'],
  decision: ['décision'],
  dateEnvoi: ['date d\'envoi', 'date d’envoi'],
  relance1: ['relance s+1'],
  relance2: ['relance s+2'],
  reponse: ['réponse'],
  entretien: ['entretien'],
  commentaires: ['commentaires', 'commentaire'],
};
export type Champ = keyof typeof COLONNES;
/** Les seules colonnes que l'application modifie. */
export type ChampEcrit = 'decision' | 'dateEnvoi' | 'reponse' | 'entretien';

export const normaliser = (t: string) => t.trim().toLowerCase().replace(/\s+/g, ' ').replace(/’/g, '\'');

/** Colonne (0 = A) de chaque champ d'après la ligne de titres ; null si l'onglet n'est pas un onglet d'offres. */
export function lireEntetes(titres: unknown[]): Partial<Record<Champ, number>> | null {
  const t = titres.map((x) => normaliser(String(x ?? '')));
  const cols: Partial<Record<Champ, number>> = {};
  for (const [champ, noms] of Object.entries(COLONNES) as [Champ, string[]][]) {
    const i = t.findIndex((x) => noms.some((n) => x === normaliser(n) || x.startsWith(normaliser(n))));
    if (i >= 0) cols[champ] = i;
  }
  // « Note » ne doit pas prendre « Note /20 » d'un autre champ, etc. : il faut au moins ces colonnes.
  return cols.decision !== undefined && cols.poste !== undefined && cols.entreprise !== undefined ? cols : null;
}

/** Lettre de colonne (0 → A, 26 → AA). */
export function lettre(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

export function offreDepuisLigne(onglet: string, ligne: number, cellules: unknown[], liens: unknown[], cols: Partial<Record<Champ, number>>): Offre | null {
  const lire = (c: Champ) => (cols[c] === undefined ? '' : String(cellules[cols[c]!] ?? '').trim());
  const o = { onglet, ligne } as Offre;
  for (const c of Object.keys(COLONNES) as Champ[]) o[c] = lire(c);
  if (!o.poste && !o.entreprise) return null;
  // Le lien est souvent une formule =HYPERLINK("https://…";"Voir l'offre") : on en tire l'adresse.
  const brut = cols.lien === undefined ? '' : String(liens[cols.lien] ?? '');
  const adresse = brut.match(/https?:\/\/[^"'\s;,)]+/);
  o.lien = adresse ? adresse[0] : /^https?:\/\//.test(o.lien) ? o.lien : '';
  o.id = `${onglet}|${o.lien || `${o.entreprise}|${o.poste}|${o.date}`}`;
  return o;
}

// --- Le tunnel d'une offre ---

export const ETAPES: EtapeTunnel[] = [
  { cle: 'offre', nom: 'Offre', icone: '📄' },
  { cle: 'cv', nom: 'CV', icone: '📝' },
  { cle: 'candidature', nom: 'Candidature', icone: '✉️' },
  { cle: 'reponse', nom: 'Réponse', icone: '📞' },
  { cle: 'preparation', nom: 'Préparation', icone: '🎯' },
  { cle: 'resultat', nom: 'Résultat', icone: '🏁' },
];
export const E = { offre: 0, cv: 1, candidature: 2, reponse: 3, preparation: 4, resultat: 5 } as const;

/** Les valeurs de « Décision » écrites par l'application (la tâche planifiée écrit « À décider »). */
export const DECISION = {
  aDecider: 'À décider',
  retenue: 'Retenue',
  ecartee: 'Non retenu pour l\'instant',
  cvValide: 'CV validé',
  envoye: 'Envoyé',
  relance: 'Relancé',
  entretien: 'Entretien',
  refus: 'Refus',
  offreRecue: 'Offre reçue',
  abandon: 'Abandonnée',
} as const;

const RESULTATS = ['refus', 'offre reçue', 'abandonnée', 'abandon', 'sans suite', 'acceptée', 'embauche'];

export function estEcartee(o: Offre): boolean {
  const d = normaliser(o.decision);
  return d.startsWith('non retenu') || d.startsWith('écart') || d === 'ignorée';
}

/** Où en est l'offre dans le tunnel (0 = à trier). Les valeurs inconnues suivent les dates remplies. */
export function etapeDe(o: Offre): number {
  const d = normaliser(o.decision);
  if (RESULTATS.some((r) => d.startsWith(r)) || RESULTATS.some((r) => normaliser(o.reponse).startsWith(r))) return E.resultat;
  if (d === 'entretien' || o.entretien) return E.preparation;
  if (d === 'envoyé' || d === 'relancé' || o.dateEnvoi) return E.reponse;
  if (d === 'cv validé') return E.candidature;
  if (d === 'retenue' || d === 'retenu') return E.cv;
  return E.offre;
}

/** Statut affiché sur la carte (classes de couleur du socle). */
export function statutDe(o: Offre): { classe: string; libelle: string } {
  if (estEcartee(o)) return { classe: 'erreur', libelle: 'Écartée' };
  const e = etapeDe(o);
  if (e === E.resultat) {
    const d = normaliser(o.decision || o.reponse);
    return d.startsWith('offre') || d.startsWith('accept') ? { classe: 'termine', libelle: o.decision || 'Offre reçue' } : { classe: 'erreur', libelle: o.decision || o.reponse };
  }
  if (e === E.offre) return { classe: 'en_attente', libelle: o.decision || DECISION.aDecider };
  return { classe: e === E.preparation ? 'afinaliser' : 'analyse', libelle: o.decision || ETAPES[e].nom };
}

/** Date du jour au format du tableau (jj/mm/aaaa). */
export function aujourdhui(): string {
  const d = new Date();
  const deux = (n: number) => String(n).padStart(2, '0');
  return `${deux(d.getDate())}/${deux(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/** Titre court d'une offre : « Poste — Entreprise ». */
export const titreOffre = (o: Pick<Offre, 'poste' | 'entreprise'>) => [o.poste, o.entreprise].filter(Boolean).join(' — ');

/** Ce qu'une source d'offres sait faire : le tableau Google, ou des offres d'exemple en mode démo. */
export interface SourceOffres {
  lister(): Promise<Offre[]>;
  /** Écrit des colonnes de suivi ; renvoie l'offre relue. */
  ecrire(o: Offre, champs: Partial<Record<ChampEcrit, string>>): Promise<Offre>;
  /** Ajoute une offre (« Ajouter une offre ») dans l'onglet voulu, avec « À décider ». */
  ajouter(o: Partial<Offre>, onglet: 'client' | 'esn'): Promise<void>;
}

// --- Doublons ---
// Une offre déjà dans le tableau (à trier, suivie, terminée ou écartée) n'y est jamais remise :
// même lien (sans « https:// », « www. », suivi publicitaire ni « / » final), ou même entreprise et même poste
// (sans accents, majuscules ni ponctuation).

const sansAccents = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '');
const motsDe = (t: string) => sansAccents(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function cleLien(lien: string): string {
  const t = lien.trim();
  if (!/^https?:\/\//i.test(t)) return '';
  try {
    const u = new URL(t);
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|ref|from|source|trk|tracking)/i.test(k)) u.searchParams.delete(k);
    u.searchParams.sort();
    const q = u.searchParams.toString();
    return `${u.hostname.replace(/^www\./, '').toLowerCase()}${u.pathname.replace(/\/+$/, '')}${q ? `?${q}` : ''}`;
  } catch {
    return t.toLowerCase();
  }
}

export const cleTitre = (o: Pick<Offre, 'entreprise' | 'poste'>) => (o.entreprise.trim() && o.poste.trim() ? `${motsDe(o.entreprise)}|${motsDe(o.poste)}` : '');

/** L'offre du tableau qui est la même que `o` (même lien, ou même entreprise et même poste), s'il y en a une. */
export function doublonDe(offres: Offre[], o: Pick<Offre, 'lien' | 'entreprise' | 'poste'>): Offre | undefined {
  const l = cleLien(o.lien);
  const t = cleTitre(o);
  return offres.find((x) => (l && cleLien(x.lien) === l) || (t && cleTitre(x) === t));
}

/** Où se trouve une offre, pour le dire à l'utilisateur : « dans À trier », « dans le Suivi (étape CV) »… */
export function ouEst(o: Offre): string {
  if (estEcartee(o)) return 'parmi les offres écartées';
  const e = etapeDe(o);
  if (e === E.offre) return 'dans « À trier »';
  if (e === E.resultat) return `dans le Suivi (terminée : ${o.decision || o.reponse})`;
  return `dans le Suivi (étape ${ETAPES[e].nom})`;
}
