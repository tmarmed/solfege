// Recherche de travail — ce qui demande de l'intelligence, confié à Claude (API Anthropic, appelée
// depuis le navigateur avec la clé de l'utilisateur, gardée sur cet appareil) :
//   – lire une offre (page web ou texte collé) et remplir sa ligne du tableau ;
//   – « Chercher maintenant » : chercher sur le web de nouvelles offres selon les critères de l'utilisateur ;
//   – adapter un CV modèle à une offre, expérience par expérience, puis le modifier à la demande ;
//   – préparer un entretien : points à retenir et exercices.
// Tout le reste (tableau, tunnel, fichiers, PDF) est du code simple. En mode démo : réponses préparées.
// Les réponses suivent un schéma JSON imposé (« structured outputs »). Si le modèle principal refuse
// une demande, l'API la relance d'elle-même sur un modèle de secours (« fallbacks »).

import Anthropic from '@anthropic-ai/sdk';
import { isDemoMode } from '../socle/auth';
import { cleClaude } from './reglages';
import { CV_EXEMPLE, cvAdapteDemo, offreLueDemo, offresTrouveesDemo, pause, preparationDemo } from './demo';

const MODELE = 'claude-opus-5-5';

export interface Experience { id: string; poste: string; entreprise: string; periode: string; points: string[]; ajouts: string[]; pourquoi: string }
export interface CvAdapte { nom: string; titre: string; contact: string; profil: string; experiences: Experience[]; competences: string[]; formation: string[]; langues: string[] }
export interface Preparation { aRetenir: { titre: string; points: string[] }[]; exercices: { question: string; type: string; reponse: string }[] }
/** Une offre trouvée par « Chercher maintenant » (sans le texte complet). */
export interface OffreTrouvee { entreprise: string; secteur: string; poste: string; lieu: string; teletravail: string; esn: boolean; clientFinal: string; note: number; cvRecommande: string; commentaire: string; lien: string; site: string }
export interface OffreLue { entreprise: string; secteur: string; poste: string; lieu: string; teletravail: string; esn: boolean; clientFinal: string; note: number; cvRecommande: string; commentaire: string; texte: string }

// --- Schémas des réponses ---
const texte = { type: 'string' } as const;
const textes = { type: 'array', items: texte } as const;
const objet = (props: Record<string, unknown>) => ({ type: 'object', properties: props, required: Object.keys(props), additionalProperties: false });

const SCHEMA_CV = objet({
  nom: texte, titre: texte, contact: texte, profil: texte,
  experiences: { type: 'array', items: objet({ id: texte, poste: texte, entreprise: texte, periode: texte, points: textes, ajouts: textes, pourquoi: texte }) },
  competences: textes, formation: textes, langues: textes,
});
const SCHEMA_PREPARATION = objet({
  aRetenir: { type: 'array', items: objet({ titre: texte, points: textes }) },
  exercices: { type: 'array', items: objet({ question: texte, type: { type: 'string', enum: ['technique', 'comportemental', 'entreprise'] }, reponse: texte }) },
});
const SCHEMA_OFFRE = objet({
  entreprise: texte, secteur: texte, poste: texte, lieu: texte, teletravail: texte, esn: { type: 'boolean' }, clientFinal: texte,
  note: { type: 'integer' }, cvRecommande: texte, commentaire: texte, texte: texte,
});

const SCHEMA_TROUVEES = objet({
  offres: { type: 'array', items: objet({
    entreprise: texte, secteur: texte, poste: texte, lieu: texte, teletravail: texte, esn: { type: 'boolean' }, clientFinal: texte,
    note: { type: 'integer' }, cvRecommande: texte, commentaire: texte, lien: texte, site: texte,
  }) },
});

// --- Appels ---

let client: Anthropic | null = null;
let cleClient = '';
function claude(): Anthropic {
  const cle = cleClaude();
  if (!cle) throw new Error('Clé Claude manquante : ajoutez-la dans « Réglages » (onglet Nouveau).');
  if (!client || cle !== cleClient) {
    // La clé est celle de l'utilisateur, gardée sur son appareil : l'appel direct depuis le navigateur est voulu.
    client = new Anthropic({ apiKey: cle, dangerouslyAllowBrowser: true });
    cleClient = cle;
  }
  return client;
}

function messageErreur(e: unknown): Error {
  if (e instanceof Anthropic.AuthenticationError) return new Error('Clé Claude refusée : vérifiez-la dans « Réglages ».');
  if (e instanceof Anthropic.PermissionDeniedError) return new Error(`Claude refuse l’accès avec cette clé (403) : ${e.message}`);
  if (e instanceof Anthropic.RateLimitError) return new Error('Claude est très demandé en ce moment (limite atteinte) : réessayez dans une minute.');
  if (e instanceof Anthropic.APIConnectionError) return new Error(`Claude est injoignable (connexion Internet ?) : ${e.message}`);
  if (e instanceof Anthropic.APIError) return new Error(`Erreur Claude ${e.status ?? ''} : ${e.message}`);
  return e instanceof Error ? e : new Error(String(e));
}

type Contenu = Anthropic.Beta.Messages.BetaContentBlockParam[];
type Message = Anthropic.Beta.Messages.BetaMessage;

function verifierFin(m: Message): void {
  if (m.stop_reason === 'refusal') throw new Error(`Claude a refusé cette demande${m.stop_details?.explanation ? ` : ${m.stop_details.explanation}` : '.'}`);
  if (m.stop_reason === 'max_tokens') throw new Error('La réponse de Claude a été coupée (trop longue). Relancez.');
}

const texteDe = (m: Message) => m.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim();

/** Une demande dont la réponse suit `schema` ; renvoie l'objet lu. */
async function demander<T>(system: string, contenu: Contenu, schema: object, effort: 'medium' | 'high', maxTokens = 16000): Promise<T> {
  try {
    const flux = claude().beta.messages.stream({
      model: MODELE,
      max_tokens: maxTokens,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      thinking: { type: 'adaptive' },
      output_config: { effort, format: { type: 'json_schema', schema: schema as Record<string, unknown> } },
      system,
      messages: [{ role: 'user', content: contenu }],
    });
    const m = await flux.finalMessage();
    verifierFin(m);
    return JSON.parse(texteDe(m)) as T;
  } catch (e) {
    if (e instanceof SyntaxError) throw new Error('La réponse de Claude est illisible. Relancez.');
    throw messageErreur(e);
  }
}

async function base64(b: Blob): Promise<string> {
  const octets = new Uint8Array(await b.arrayBuffer());
  let s = '';
  for (let i = 0; i < octets.length; i += 0x8000) s += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  return btoa(s);
}
const documentPdf = async (pdf: Blob, titre: string): Promise<Anthropic.Beta.Messages.BetaContentBlockParam> => ({
  type: 'document', title: titre, source: { type: 'base64', media_type: 'application/pdf', data: await base64(pdf) },
});

/** Récupère le texte d'une page d'offre (outil « web fetch » de Claude, exécuté chez Anthropic). */
async function texteDePage(lien: string): Promise<string> {
  const messages: Anthropic.Beta.Messages.BetaMessageParam[] = [{
    role: 'user',
    content: `Récupère la page ${lien} avec l’outil web_fetch et recopie le texte complet de l’offre d’emploi (entreprise, poste, lieu, missions, profil, conditions), sans commentaire. Si la page est illisible ou ne contient pas d’offre, réponds seulement : ILLISIBLE`,
  }];
  try {
    for (let tour = 0; tour < 4; tour++) {
      const m = await claude().beta.messages.stream({
        model: MODELE,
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
      verifierFin(m);
      const t = texteDe(m);
      if (!t || /^ILLISIBLE\b/.test(t)) throw new Error('La page de l’offre n’a pas pu être lue (site fermé aux robots ?). Collez le texte de l’offre à la place.');
      return t;
    }
  } catch (e) {
    throw messageErreur(e);
  }
  throw new Error('La lecture de la page a pris trop de temps. Collez le texte de l’offre à la place.');
}

/** Recherche web (outil « web search » de Claude) : renvoie le compte rendu en texte, avec les liens. */
async function rechercheWeb(consigne: string, contenu: Contenu): Promise<string> {
  const messages: Anthropic.Beta.Messages.BetaMessageParam[] = [{ role: 'user', content: [...contenu, { type: 'text', text: consigne }] }];
  try {
    for (let tour = 0; tour < 6; tour++) {
      const m = await claude().beta.messages.stream({
        model: MODELE,
        max_tokens: 32000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        thinking: { type: 'adaptive' },
        output_config: { effort: 'medium' },
        tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 8 }],
        messages,
      }).finalMessage();
      if (m.stop_reason === 'pause_turn') { messages.push({ role: 'assistant', content: m.content }); continue; }
      verifierFin(m);
      return texteDe(m);
    }
  } catch (e) {
    throw messageErreur(e);
  }
  throw new Error('La recherche a pris trop de temps. Relancez.');
}

/** Le texte d'une offre à partir de son lien (mode démo : un texte d'exemple). */
export async function texteOffre(lien: string): Promise<string> {
  if (isDemoMode()) { await pause(800); return offreLueDemo(lien, '').texte; }
  return texteDePage(lien);
}

const REGLES_CV = `Règles absolues :
- N'invente rien : ni expérience, ni entreprise, ni date, ni compétence, ni chiffre absents du CV d'origine. Tu peux reformuler, réordonner et mettre en avant ce qui y figure, et ajouter des points seulement s'ils découlent clairement de ce qui y est écrit.
- Garde toutes les expériences du CV d'origine, dans le même ordre, avec des identifiants e1, e2, e3…
- « points » : la liste complète des points de l'expérience après adaptation. « ajouts » : ceux de ces points qui sont nouveaux ou reformulés (recopiés à l'identique). « pourquoi » : une phrase qui dit pourquoi, en lien avec l'offre (vide si rien n'a changé).
- Tout en français, phrases courtes, style CV.`;

// --- Les fonctions de l'application ---

/** Lit une offre (lien et/ou texte collé) et propose les colonnes du tableau. */
export async function lireOffre(lien: string, texteColle: string, modeles: { nom: string; pdf: Blob }[]): Promise<OffreLue> {
  if (isDemoMode()) { await pause(1200); return offreLueDemo(lien, texteColle); }
  const texteOffre = texteColle.trim() || (await texteDePage(lien));
  const contenu: Contenu = [];
  if (modeles[0]) contenu.push(await documentPdf(modeles[0].pdf, `CV ${modeles[0].nom}`));
  contenu.push({
    type: 'text',
    text: `Offre d'emploi${lien ? ` (${lien})` : ''} :\n\n${texteOffre}\n\nRemplis la fiche de cette offre pour mon tableau de suivi.
- note : sur 20, l'adéquation entre l'offre et mon profil${modeles[0] ? ' (le CV joint)' : ''}.
- cvRecommande : le plus adapté parmi ${modeles.length ? modeles.map((m) => `« ${m.nom} »`).join(', ') : '(aucun modèle : laisse vide)'}.
- esn : vrai si l'employeur est une ESN ou un cabinet (clientFinal : le client final s'il est connu).
- commentaire : une ou deux phrases (points forts, points faibles, salaire s'il est donné).
- texte : le texte de l'offre, nettoyé (sans menus ni publicités).
Laisse vide ce qui n'est pas dit.`,
  });
  return demander<OffreLue>('Tu aides une personne dans sa recherche d’emploi. Tu réponds en français.', contenu, SCHEMA_OFFRE, 'medium');
}

/** Première adaptation du CV modèle (PDF) à l'offre. */
export async function adapterCv(modele: Blob, nomModele: string, offreTexte: string, offreTitre: string): Promise<CvAdapte> {
  if (isDemoMode()) { await pause(1500); return cvAdapteDemo(CV_EXEMPLE, offreTitre); }
  return demander<CvAdapte>(
    `Tu adaptes un CV à une offre d'emploi précise, pour maximiser les chances d'être retenu, en restant strictement fidèle au CV d'origine.\n${REGLES_CV}`,
    [
      await documentPdf(modele, `CV modèle ${nomModele}`),
      { type: 'text', text: `Offre : ${offreTitre}\n\n${offreTexte}\n\nAdapte ce CV à cette offre. Recopie tout le CV (nom, titre, contact, profil, expériences, compétences, formation, langues), adapté.` },
    ],
    SCHEMA_CV,
    'high',
  );
}

/** Modifie une partie du CV (« e2 » ou « profil ») selon la demande de l'utilisateur. */
export async function modifierCv(cv: CvAdapte, modele: Blob | null, offreTexte: string, offreTitre: string, section: string, demande: string): Promise<CvAdapte> {
  if (isDemoMode()) { await pause(1000); return cvAdapteDemo(cv, offreTitre, { section, texte: demande }); }
  const partie = section === 'profil' ? 'le profil (résumé en tête du CV)' : `l'expérience ${section} (${cv.experiences.find((e) => e.id === section)?.poste ?? ''})`;
  const contenu: Contenu = [];
  if (modele) contenu.push(await documentPdf(modele, 'CV modèle d’origine'));
  contenu.push({
    type: 'text',
    text: `Offre : ${offreTitre}\n\n${offreTexte}\n\nCV adapté actuel (JSON) :\n${JSON.stringify(cv)}\n\nModifie seulement ${partie}, selon cette demande : « ${demande} ».\nRecopie tout le reste du CV à l'identique (y compris les « ajouts » et « pourquoi » des autres parties).`,
  });
  return demander<CvAdapte>(`Tu modifies un CV adapté à une offre, à la demande de son auteur.\n${REGLES_CV}`, contenu, SCHEMA_CV, 'high');
}

/** Préparation d'entretien : points à retenir et exercices (questions avec réponse attendue). */
export async function preparerEntretien(cv: CvAdapte | null, offreTexte: string, offreTitre: string, entreprise: string): Promise<Preparation> {
  if (isDemoMode()) { await pause(1500); return preparationDemo({ poste: offreTitre, entreprise }); }
  return demander<Preparation>(
    'Tu prépares une personne à un entretien d’embauche. Tu réponds en français, phrases courtes. Tu n’inventes rien sur son parcours.',
    [{
      type: 'text',
      text: `Offre : ${offreTitre} chez ${entreprise}\n\n${offreTexte}\n\n${cv ? `CV envoyé (JSON) :\n${JSON.stringify(cv)}\n\n` : ''}Prépare l'entretien :
- aRetenir : 3 à 6 rubriques (l'entreprise et son secteur, le poste, mes atouts face à l'offre, mes points faibles et comment y répondre, questions à poser…), chacune avec quelques points courts.
- exercices : 8 à 12 questions probables (techniques sur les technologies de l'offre, comportementales, sur l'entreprise), chacune avec la réponse attendue, appuyée sur mon CV.`,
    }],
    SCHEMA_PREPARATION,
    'medium',
  );
}

/**
 * « Chercher maintenant » : cherche sur le web des offres récentes selon les critères, en écartant celles
 * déjà connues (`deja` : « Poste — Entreprise » et liens du tableau). Le contrôle des doublons est refait
 * ensuite par l'application : la consigne réduit le travail, elle ne suffit pas à elle seule.
 */
export async function chercherOffres(criteres: string, modeles: { nom: string; pdf: Blob }[], deja: string[]): Promise<OffreTrouvee[]> {
  if (isDemoMode()) { await pause(1500); return offresTrouveesDemo(); }
  const contenu: Contenu = [];
  if (modeles[0]) contenu.push(await documentPdf(modeles[0].pdf, `CV ${modeles[0].nom}`));
  const compteRendu = await rechercheWeb(
    `Cherche sur le web des offres d'emploi publiées ces derniers jours qui correspondent à ces critères :
${criteres.trim() || `(pas de critères : déduis-les du CV joint${modeles[0] ? '' : ' — aucun CV : cherche des postes de cadre en informatique en France'})`}

Ne propose pas ces offres, que j'ai déjà :
${deja.slice(0, 300).join('\n') || '(aucune)'}

Pour chaque offre trouvée (10 au plus, uniquement des offres encore ouvertes, avec un lien direct vers l'annonce), donne : entreprise, client final si c'est une ESN, secteur, poste, lieu, télétravail, le lien exact de l'annonce, le site, et en une phrase pourquoi elle me correspond.`,
    contenu,
  );
  const r = await demander<{ offres: OffreTrouvee[] }>(
    'Tu aides une personne dans sa recherche d’emploi. Tu réponds en français.',
    [...contenu, {
      type: 'text',
      text: `Voici le compte rendu d'une recherche d'offres :\n\n${compteRendu}\n\nRange chaque offre dans la liste, sans en inventer : seulement celles qui ont un lien vers l'annonce.
- note : sur 20, l'adéquation avec mon profil${modeles[0] ? ' (le CV joint)' : ''}.
- cvRecommande : le plus adapté parmi ${modeles.length ? modeles.map((m) => `« ${m.nom} »`).join(', ') : '(aucun modèle : laisse vide)'}.
- esn : vrai si l'employeur est une ESN ou un cabinet.
- commentaire : une phrase.
Laisse vide ce qui n'est pas dit.`,
    }],
    SCHEMA_TROUVEES,
    'medium',
  );
  return r.offres.filter((o) => /^https?:\/\//.test(o.lien) && o.poste.trim());
}
