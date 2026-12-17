// Les IA du socle, réglées dans « Mon compte » et communes à toutes les applications :
// – la liste des IA (trois prêtes à l'emploi, plus celles que l'utilisateur ajoute) ;
// – la clé de chacune, gardée sur cet appareil seulement (jamais dans le tableur Google ni le dépôt) ;
// – l'IA utilisée par chaque application.
// Deux façons de parler à une IA : celle d'Anthropic (Claude) et celle d'OpenAI, que suivent la plupart
// des autres (DeepSeek, Gemini, Mistral, OpenRouter…) : ajouter une IA = un nom, une adresse, un modèle, une clé.

export type Genre = 'anthropic' | 'openai';

export interface IA {
  id: string;
  nom: string;
  genre: Genre;
  /** Adresse du service (sans « /chat/completions ») ; vide pour Claude. */
  adresse: string;
  modele: string;
  /** Phrase courte montrée dans Mon compte. */
  detail: string;
  /** Lit les photos elle-même (sinon le téléphone lit d'abord le texte). */
  photos: boolean;
  /** Peut lire une page web ou chercher sur le web elle-même. */
  web: boolean;
  /** Ajoutée par l'utilisateur (on peut la retirer). */
  ajoutee?: boolean;
}

export const IAS_DE_BASE: IA[] = [
  { id: 'claude', nom: 'Claude', genre: 'anthropic', adresse: '', modele: 'claude-opus-5-5', detail: 'Payant · le plus fiable, lit les photos, les PDF et le web', photos: true, web: true },
  { id: 'deepseek', nom: 'DeepSeek', genre: 'openai', adresse: 'https://api.deepseek.com', modele: 'deepseek-chat', detail: 'Très bon marché · texte seulement (les photos sont lues par le téléphone)', photos: false, web: false },
  { id: 'gemini', nom: 'Gemini', genre: 'openai', adresse: 'https://generativelanguage.googleapis.com/v1beta/openai', modele: 'gemini-2.5-flash', detail: 'Google · formule gratuite limitée par jour, lit les photos', photos: true, web: false },
];

const CLE_AJOUTEES = 'socle.ia.ajoutees';
const cleDe = (id: string) => `socle.ia.cle.${id}`;
const choixDe = (app: string) => `socle.ia.choix.${app}`;
/** Ancienne place de la clé Claude (Recherche de travail, avant Mon compte) : encore lue si besoin. */
const ANCIENNE_CLE_CLAUDE = 'recherche.cleClaude';

const lire = (cle: string) => { try { return localStorage.getItem(cle) ?? ''; } catch { return ''; } };
const ecrire = (cle: string, v: string) => { try { if (v) localStorage.setItem(cle, v); else localStorage.removeItem(cle); } catch { /* stockage indisponible */ } };

const ecouteurs = new Set<() => void>();
/** Prévient quand un réglage d'IA change (Mon compte ouvert pendant qu'un écran l'affiche). */
export function surChangementIA(f: () => void): () => void { ecouteurs.add(f); return () => { ecouteurs.delete(f); }; }
const prevenir = () => ecouteurs.forEach((f) => f());

export function iasAjoutees(): IA[] {
  try { const l = JSON.parse(lire(CLE_AJOUTEES) || '[]') as IA[]; return Array.isArray(l) ? l : []; } catch { return []; }
}

export function toutesLesIA(): IA[] { return [...IAS_DE_BASE, ...iasAjoutees()]; }

export function iaParId(id: string): IA | undefined { return toutesLesIA().find((i) => i.id === id); }

export function cleIA(id: string): string {
  return lire(cleDe(id)) || (id === 'claude' ? lire(ANCIENNE_CLE_CLAUDE) : '');
}

export function changerCleIA(id: string, cle: string): void {
  ecrire(cleDe(id), cle.trim());
  if (id === 'claude') ecrire(ANCIENNE_CLE_CLAUDE, '');
  prevenir();
}

/** Nom court et sans accents tiré du nom donné (« Mistral AI » → « mistral-ai »). */
const identifiant = (nom: string) => nom.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'ia';

/** Ajoute une IA (façon OpenAI) et sa clé ; renvoie l'IA créée. */
export function ajouterIA(champs: { nom: string; adresse: string; modele: string; photos: boolean }, cle: string): IA {
  const base = identifiant(champs.nom);
  const pris = new Set(toutesLesIA().map((i) => i.id));
  let id = base; for (let n = 2; pris.has(id); n++) id = `${base}-${n}`;
  const ia: IA = { id, nom: champs.nom.trim(), genre: 'openai', adresse: champs.adresse.trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, ''), modele: champs.modele.trim(), detail: 'Ajoutée par vous', photos: champs.photos, web: false, ajoutee: true };
  ecrire(CLE_AJOUTEES, JSON.stringify([...iasAjoutees(), ia]));
  ecrire(cleDe(id), cle.trim());
  prevenir();
  return ia;
}

export function retirerIA(id: string): void {
  ecrire(CLE_AJOUTEES, JSON.stringify(iasAjoutees().filter((i) => i.id !== id)));
  ecrire(cleDe(id), '');
  prevenir();
}

/** L'IA choisie pour une application ; sans choix : la première qui a une clé, sinon Claude. */
export function iaDeApplication(app: string): IA {
  const choisie = iaParId(lire(choixDe(app)));
  if (choisie) return choisie;
  return toutesLesIA().find((i) => cleIA(i.id)) ?? IAS_DE_BASE[0];
}

export function choisirIA(app: string, id: string): void { ecrire(choixDe(app), id); prevenir(); }
