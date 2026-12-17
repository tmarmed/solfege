// Un seul point d'appel aux IA pour toutes les applications du socle : l'application donne la consigne,
// le contenu (textes, photos, PDF) et la forme de la réponse (schéma JSON) ; le socle l'envoie à l'IA
// choisie pour elle dans « Mon compte » et renvoie l'objet lu. Appel direct depuis le navigateur, avec
// la clé de l'utilisateur gardée sur l'appareil (aucun serveur).
// – Claude : réponse au schéma imposé (« structured outputs »), modèle de secours en cas de refus.
// – IA façon OpenAI (DeepSeek, Gemini, ajoutées) : réponse en JSON, schéma donné dans la consigne ;
//   un PDF est d'abord lu sur l'appareil (texte), une photo aussi si l'IA ne lit pas les photos.

import Anthropic from '@anthropic-ai/sdk';
import { APPLICATION } from '../application';
import { cleIA, iaDeApplication } from './reglages';
import type { IA } from './reglages';

export type Partie =
  | { type: 'texte'; texte: string }
  | { type: 'image'; donnees: Blob; titre?: string }
  | { type: 'pdf'; donnees: Blob; titre?: string };

export interface Demande {
  systeme: string;
  parties: Partie[];
  /** Schéma JSON de la réponse (objet, `additionalProperties: false`). */
  schema: object;
  effort?: 'medium' | 'high';
  maxTokens?: number;
  /** IA à utiliser (par défaut : celle de l'application ouverte). */
  ia?: IA;
}

/** Une photo que l'IA ne sait pas lire : l'application la transforme en texte (lecture sur l'appareil). */
export type LecteurPhoto = (photo: Blob) => Promise<string>;

// --- Claude ---

let client: Anthropic | null = null;
let cleClient = '';
/** Client Claude avec la clé de Mon compte (aussi pour les outils propres à Claude : recherche web…). */
export function clientClaude(): Anthropic {
  const cle = cleIA('claude');
  if (!cle) throw new Error('Clé Claude manquante : ajoutez-la dans « Mon compte » (roue ⚙︎ en haut à droite).');
  if (!client || cle !== cleClient) {
    // La clé est celle de l'utilisateur, gardée sur son appareil : l'appel direct depuis le navigateur est voulu.
    client = new Anthropic({ apiKey: cle, dangerouslyAllowBrowser: true });
    cleClient = cle;
  }
  return client;
}

export function erreurClaude(e: unknown): Error {
  if (e instanceof Anthropic.AuthenticationError) return new Error('Clé Claude refusée : vérifiez-la dans « Mon compte ».');
  if (e instanceof Anthropic.PermissionDeniedError) return new Error(`Claude refuse l’accès avec cette clé (403) : ${e.message}`);
  if (e instanceof Anthropic.RateLimitError) return new Error('Claude est très demandé en ce moment (limite atteinte) : réessayez dans une minute.');
  if (e instanceof Anthropic.APIConnectionError) return new Error(`Claude est injoignable (connexion Internet ?) : ${e.message}`);
  if (e instanceof Anthropic.APIError) return new Error(`Erreur Claude ${e.status ?? ''} : ${e.message}`);
  return e instanceof Error ? e : new Error(String(e));
}

type MessageClaude = Anthropic.Beta.Messages.BetaMessage;
export function verifierFinClaude(m: MessageClaude): void {
  if (m.stop_reason === 'refusal') throw new Error(`Claude a refusé cette demande${m.stop_details?.explanation ? ` : ${m.stop_details.explanation}` : '.'}`);
  if (m.stop_reason === 'max_tokens') throw new Error('La réponse de Claude a été coupée (trop longue). Relancez.');
}
export const texteClaude = (m: MessageClaude) => m.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim();

export async function base64(b: Blob): Promise<string> {
  const octets = new Uint8Array(await b.arrayBuffer());
  let s = '';
  for (let i = 0; i < octets.length; i += 0x8000) s += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  return btoa(s);
}

const TYPES_IMAGE = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'] as const;
type TypeImage = (typeof TYPES_IMAGE)[number];
const typeImage = (b: Blob): TypeImage => ((TYPES_IMAGE as readonly string[]).includes(b.type) ? (b.type as TypeImage) : 'image/jpeg');

/** Parties en blocs Claude (aussi pour les outils propres à Claude : recherche web…). */
export async function contenuClaude(parties: Partie[]): Promise<Anthropic.Beta.Messages.BetaContentBlockParam[]> {
  const contenu: Anthropic.Beta.Messages.BetaContentBlockParam[] = [];
  for (const p of parties) {
    if (p.type === 'texte') contenu.push({ type: 'text', text: p.texte });
    else if (p.type === 'image') contenu.push({ type: 'image', source: { type: 'base64', media_type: typeImage(p.donnees), data: await base64(p.donnees) } });
    else contenu.push({ type: 'document', ...(p.titre ? { title: p.titre } : {}), source: { type: 'base64', media_type: 'application/pdf', data: await base64(p.donnees) } });
  }
  return contenu;
}

async function demanderClaude<T>(d: Demande, modele: string): Promise<T> {
  try {
    const flux = clientClaude().beta.messages.stream({
      model: modele,
      max_tokens: d.maxTokens ?? 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      thinking: { type: 'adaptive' },
      output_config: { effort: d.effort ?? 'medium', format: { type: 'json_schema', schema: d.schema as Record<string, unknown> } },
      system: d.systeme,
      messages: [{ role: 'user', content: await contenuClaude(d.parties) }],
    });
    const m = await flux.finalMessage();
    verifierFinClaude(m);
    return JSON.parse(texteClaude(m)) as T;
  } catch (e) {
    if (e instanceof SyntaxError) throw new Error('La réponse de Claude est illisible. Relancez.');
    throw erreurClaude(e);
  }
}

// --- IA façon OpenAI ---

/** Texte d'un PDF, lu sur l'appareil (pdf.js), page par page. */
export async function texteDuPdf(pdf: Blob): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  const travailleur = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = travailleur.default;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await pdf.arrayBuffer()) }).promise;
  const pages: string[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const t = await page.getTextContent();
    const lignes: string[] = [];
    let ligne = '';
    for (const it of t.items) {
      if (!('str' in it)) continue;
      ligne += it.str;
      if (it.hasEOL) { lignes.push(ligne); ligne = ''; }
    }
    if (ligne) lignes.push(ligne);
    pages.push(`[Page ${n}]\n${lignes.join('\n')}`);
  }
  return pages.join('\n\n');
}

async function messagesOpenAI(parties: Partie[], ia: IA, lirePhoto?: LecteurPhoto): Promise<unknown[]> {
  const contenu: unknown[] = [];
  for (const p of parties) {
    if (p.type === 'texte') contenu.push({ type: 'text', text: p.texte });
    else if (p.type === 'pdf') contenu.push({ type: 'text', text: `${p.titre ? `Document « ${p.titre} »` : 'Document PDF'} (texte lu sur l'appareil) :\n${await texteDuPdf(p.donnees)}` });
    else if (ia.photos) contenu.push({ type: 'image_url', image_url: { url: `data:${typeImage(p.donnees)};base64,${await base64(p.donnees)}` } });
    else if (lirePhoto) contenu.push({ type: 'text', text: `${p.titre ?? 'Photo'} (texte lu sur l'appareil) :\n${await lirePhoto(p.donnees)}` });
    else throw new Error(`${ia.nom} ne lit pas les photos : choisissez une autre IA dans « Mon compte ».`);
  }
  // Une demande toute en texte est envoyée en une seule chaîne : certaines IA n'acceptent que ça.
  return contenu.every((c) => (c as { type: string }).type === 'text') ? [(contenu as { text: string }[]).map((c) => c.text).join('\n\n')] : contenu;
}

async function demanderOpenAI<T>(d: Demande, ia: IA, lirePhoto?: LecteurPhoto): Promise<T> {
  const cle = cleIA(ia.id);
  if (!cle) throw new Error(`Clé ${ia.nom} manquante : ajoutez-la dans « Mon compte » (roue ⚙︎ en haut à droite).`);
  const contenu = await messagesOpenAI(d.parties, ia, lirePhoto);
  const systeme = `${d.systeme}\n\nRéponds uniquement par un objet JSON valide (sans texte autour, sans bloc de code) qui suit exactement ce schéma JSON :\n${JSON.stringify(d.schema)}`;
  let rep: Response;
  try {
    rep = await fetch(`${ia.adresse}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cle}` },
      body: JSON.stringify({
        model: ia.modele,
        max_tokens: Math.min(d.maxTokens ?? 8000, 8000),
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systeme },
          { role: 'user', content: contenu.length === 1 && typeof contenu[0] === 'string' ? contenu[0] : contenu },
        ],
      }),
    });
  } catch (e) {
    throw new Error(`${ia.nom} est injoignable (connexion Internet, ou ce service refuse les appels depuis un navigateur) : ${e instanceof Error ? e.message : String(e)}`);
  }
  if (!rep.ok) {
    const detail = (await rep.text().catch(() => '')).slice(0, 300);
    if (rep.status === 401 || rep.status === 403) throw new Error(`Clé ${ia.nom} refusée (${rep.status}) : vérifiez-la dans « Mon compte ». ${detail}`);
    if (rep.status === 429) throw new Error(`${ia.nom} : limite atteinte (429). Réessayez plus tard, ou choisissez une autre IA dans « Mon compte ».`);
    throw new Error(`Erreur ${ia.nom} ${rep.status} : ${detail}`);
  }
  const json = (await rep.json()) as { choices?: { message?: { content?: string }; finish_reason?: string }[] };
  const choix = json.choices?.[0];
  if (choix?.finish_reason === 'length') throw new Error(`La réponse de ${ia.nom} a été coupée (trop longue). Relancez, ou choisissez une IA plus puissante.`);
  const texte = (choix?.message?.content ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim();
  try {
    return JSON.parse(texte) as T;
  } catch {
    throw new Error(`La réponse de ${ia.nom} est illisible. Relancez.`);
  }
}

/** Envoie la demande à l'IA de l'application (ou `d.ia`) et renvoie l'objet lu. */
export async function demanderJSON<T>(d: Demande, lirePhoto?: LecteurPhoto): Promise<T> {
  const ia = d.ia ?? iaDeApplication(APPLICATION.id);
  if (ia.genre === 'anthropic') return demanderClaude<T>(d, ia.modele);
  return demanderOpenAI<T>(d, ia, lirePhoto);
}

/** Petit essai d'une IA et de sa clé (« Tester et ajouter ») : lève une erreur claire si ça ne marche pas. */
export async function testerIA(ia: IA): Promise<void> {
  const r = await demanderJSON<{ ok: boolean }>({
    ia,
    systeme: 'Tu réponds à un test de connexion.',
    parties: [{ type: 'texte', texte: 'Réponds {"ok": true}.' }],
    schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false },
    maxTokens: 2000,
  });
  if (!r || typeof r !== 'object') throw new Error(`${ia.nom} a répondu, mais pas comme prévu.`);
}

/**
 * Lit une page web avec l'outil « web fetch » de Claude (exécuté chez Anthropic : aucun souci de site
 * fermé aux navigateurs). `consigne` dit quoi recopier ; Claude répond « ILLISIBLE » s'il ne peut pas.
 * Demande une clé Claude, quelle que soit l'IA choisie pour l'application.
 */
export async function lirePageWeb(lien: string, consigne: string, siIllisible: string): Promise<string> {
  const messages: Anthropic.Beta.Messages.BetaMessageParam[] = [{
    role: 'user',
    content: `Récupère la page ${lien} avec l’outil web_fetch. ${consigne} Si la page est illisible, réponds seulement : ILLISIBLE`,
  }];
  try {
    for (let tour = 0; tour < 4; tour++) {
      const m = await clientClaude().beta.messages.stream({
        model: 'claude-opus-5-5',
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        thinking: { type: 'adaptive' },
        output_config: { effort: 'medium' },
        tools: [{ type: 'web_fetch_20260318', name: 'web_fetch', max_uses: 3 }],
        messages,
      }).finalMessage();
      // Travail long côté serveur : on relance pour qu'il continue.
      if (m.stop_reason === 'pause_turn') { messages.push({ role: 'assistant', content: m.content }); continue; }
      verifierFinClaude(m);
      const t = texteClaude(m);
      if (!t || /^ILLISIBLE\b/.test(t)) throw new Error(siIllisible);
      return t;
    }
  } catch (e) {
    throw erreurClaude(e);
  }
  throw new Error('La lecture de la page a pris trop de temps. Relancez.');
}
