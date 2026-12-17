// École — ce que fait l'IA (celle choisie dans « Mon compte », module commun du socle) :
// – reconnaître un document : un cours ou des exercices, et sa matière ;
// – découper un cours (PDF, photos, page web, saisie libre) en blocs, jusqu'aux éléments à retenir ;
// – découper une série d'exercices en exercices et questions, chaque question reliée aux points des
//   cours de la matière (d'abord les points, puis la réponse) ;
// – régénérer un seul bloc, ou le cours entier, selon une demande libre (nouvelle version).
// En mode démo : réponses préparées (demo.ts), aucune clé utilisée.

import { isDemoMode } from '../socle/auth';
import { demanderJSON, lirePageWeb } from '../socle/ia/appel';
import type { Partie } from '../socle/ia/appel';
import { cleIA, iaDeApplication } from '../socle/ia/reglages';
import type { Progression } from '../socle/ui/Travail';
import { decoupageDemo, exercicesDemo, pause, reconnaissanceDemo, regenerationDemo } from './demo';
import { lirePhoto, preparerPhoto } from './lecture';
import { SCHEMA_DECOUPAGE, SCHEMA_EXERCICES, construireArbre, contenuDe, exercicesDepuisIA, renumeroterParties } from './modele';
import type { Contenu, Cours, DecoupageIA, ExercicesIA, Noeud, PointCours, Sorte } from './modele';

export type Source =
  | { genre: 'fichiers'; fichiers: File[] }
  | { genre: 'lien'; lien: string }
  | { genre: 'saisie'; texte: string };

const SYSTEME = `Tu aides un élève ou un étudiant à étudier. Tu découpes un cours en blocs : parties, sous-parties, sous-sous-parties… aussi loin que le cours l'exige (aucune limite de profondeur), en suivant ses propres titres quand il en a. Dans chaque bloc, tu relèves ce qu'il faut retenir.
Règles :
- blocs : identifiant hiérarchique « 1 », « 1.1 », « 1.1.2 »…, dans l'ordre du cours ; titre court.
- elements : « bloc » = identifiant du bloc le plus précis qui le contient. « type » parmi Formule, Définition, Théorème, Propriété, Méthode, Date, Chiffre, Exemple, À retenir. « titre » : court. « retenir » : ce qu'il faut retenir, en une ligne si possible ; pour une formule, la formule elle-même en écriture lisible (², √, ≤, →, Σ…), puis ce que désigne chaque lettre. « origine » : le passage du texte d'origine, recopié mot pour mot (une à trois phrases). « page » : numéro de page s'il est connu, sinon 0.
- N'invente rien qui ne soit pas dans le cours.
- « specialite » : la matière, en un ou deux mots (Mathématiques, Physique, Histoire, Droit, Informatique…). « titre » : le titre du cours.
- Écris dans la langue du cours.`;

/** Le texte d'une page web : lu par Claude (outil web fetch) s'il y a une clé Claude, sinon directement (si le site le permet). */
async function texteDeLien(lien: string): Promise<string> {
  if (iaDeApplication('ecole').web || cleIA('claude')) {
    return lirePageWeb(lien, 'Recopie tout le texte du cours ou de l’article (titres compris, formules comprises), sans menus, publicités ni commentaire.', 'Cette page n’a pas pu être lue (site fermé aux robots ?). Copiez son texte dans « Saisie libre ».');
  }
  try {
    const r = await fetch(lien);
    if (!r.ok) throw new Error(String(r.status));
    const doc = new DOMParser().parseFromString(await r.text(), 'text/html');
    doc.querySelectorAll('script, style, nav, header, footer, aside, noscript').forEach((n) => n.remove());
    const t = (doc.body?.innerText || doc.body?.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
    if (t.length < 200) throw new Error('page presque vide');
    return t;
  } catch {
    throw new Error('Ce site ne se laisse pas lire directement depuis le téléphone. Ajoutez une clé Claude dans « Mon compte » (il sait lire les pages web), ou copiez le texte de la page dans « Saisie libre ».');
  }
}

const estPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

/** La source prête à être envoyée à l'IA (photos préparées, page lue) : gardée entre la reconnaissance et le découpage. */
export interface SourcePrete { parties: Partie[]; texteSource?: string }

export async function preparer(source: Source, avance: (p: Progression) => void): Promise<SourcePrete> {
  if (isDemoMode()) {
    return { parties: [], texteSource: source.genre === 'saisie' ? source.texte : source.genre === 'lien' ? `Page : ${source.lien}` : undefined };
  }
  const parties: Partie[] = [];
  if (source.genre === 'fichiers') {
    for (let i = 0; i < source.fichiers.length; i++) {
      const f = source.fichiers[i];
      avance({ fraction: 0.05 + 0.3 * (i / source.fichiers.length), message: `Préparation de ${f.name}` });
      parties.push(estPdf(f) ? { type: 'pdf', donnees: f, titre: f.name } : { type: 'image', donnees: await preparerPhoto(f), titre: `Page ${i + 1}` });
    }
    return { parties };
  }
  if (source.genre === 'lien') {
    avance({ fraction: 0.15, message: 'Lecture de la page' });
    const texteSource = await texteDeLien(source.lien);
    return { parties: [{ type: 'texte', texte: `Document lu sur ${source.lien} :\n\n${texteSource}` }], texteSource };
  }
  return { parties: [{ type: 'texte', texte: `Saisie libre de l'utilisateur :\n« ${source.texte} »` }], texteSource: source.texte };
}

export interface Reconnu { sorte: Sorte; specialite: string; titre: string }
const SCHEMA_RECONNU = {
  type: 'object',
  properties: { sorte: { type: 'string', enum: ['cours', 'exercices'] }, specialite: { type: 'string' }, titre: { type: 'string' } },
  required: ['sorte', 'specialite', 'titre'],
  additionalProperties: false,
} as const;

/** Reconnaît ce qu'est le document : un cours ou des exercices, sa matière, un titre. */
export async function reconnaitre(source: Source, prete: SourcePrete, matieres: string[]): Promise<Reconnu> {
  if (isDemoMode()) { await pause(700); return reconnaissanceDemo(source); }
  const r = await demanderJSON<Reconnu>({
    systeme: 'Tu regardes un document envoyé par un élève ou un étudiant, et tu dis ce que c’est.',
    parties: [...prete.parties, { type: 'texte', texte: `Est-ce un cours (ou un sujet à apprendre), ou des exercices (des questions à résoudre) ? Une saisie libre qui donne seulement un sujet est un cours. « specialite » : la matière, en un ou deux mots${matieres.length ? ` ; reprends exactement l’une de celles-ci si elle convient : ${matieres.join(', ')}` : ''}. « titre » : un titre court.` }],
    schema: SCHEMA_RECONNU,
    maxTokens: 1000,
  }, (photo) => lirePhoto(photo));
  return { sorte: r.sorte === 'exercices' ? 'exercices' : 'cours', specialite: r.specialite.trim(), titre: r.titre.trim() };
}

/** Découpe un cours ; renvoie aussi le nom de l'IA. */
export async function decouper(source: Source, prete: SourcePrete, avance: (p: Progression) => void): Promise<{ decoupage: DecoupageIA; ia: string }> {
  if (isDemoMode()) {
    avance({ fraction: 0.4, message: 'L’IA lit le cours (démo)' });
    await pause(1200);
    avance({ fraction: 0.9, message: 'Découpage en parties (démo)' });
    return { decoupage: decoupageDemo(source), ia: 'l’IA (démo)' };
  }
  const ia = iaDeApplication('ecole');
  const consigne = source.genre === 'saisie'
    ? 'Si c’est un sujet, une matière ou une question : rédige d’abord toi-même un vrai cours, complet et bien structuré, sur ce sujet (au niveau indiqué, sinon fin de lycée), puis découpe-le ; « origine » cite alors ton propre cours, et tu peux y mettre ce qui est juste et reconnu. Si c’est le texte d’un cours : découpe-le tel quel, sans rien inventer.'
    : 'Découpe ce cours.';
  avance({ fraction: 0.4, message: `${ia.nom} lit et découpe le cours` });
  const decoupage = await demanderJSON<DecoupageIA>({ systeme: SYSTEME, parties: [...prete.parties, { type: 'texte', texte: consigne }], schema: SCHEMA_DECOUPAGE, effort: 'medium', maxTokens: 32000 }, (photo) => lirePhoto(photo));
  avance({ fraction: 0.95, message: 'Rangement du cours' });
  return { decoupage, ia: ia.nom };
}

const SYSTEME_EXERCICES = `Tu aides un élève ou un étudiant à faire ses exercices. Tu découpes une série en exercices, puis chaque exercice en ses questions, dans l'ordre.
Pour chaque question, tu donnes D'ABORD les points du cours qui servent à y répondre : leurs identifiants (« P3 », « P12 »…) pris dans la liste des points des cours de la matière ; aucun point si rien ne convient (n'invente pas d'identifiant). Puis la réponse attendue, rédigée, juste, avec les étapes et les unités ; courte quand la question l'est.
« exercices » : « id » = « 1 », « 2 »… ; « titre » court ; « enonce » = le texte commun de l'exercice, recopié (vide s'il n'y en a pas). « questions » : « exercice » = l'id de son exercice ; « texte » = la question recopiée.
Écris dans la langue du document.`;

/** La liste des points envoyée à l'IA : « P3 — Formule « Vitesse angulaire » : v = ω × R (Mécanique du point › Cinématique) ». */
const listePoints = (points: Map<string, PointCours>) =>
  points.size ? [...points].map(([id, p]) => `${id} — ${p.type} « ${p.titre} » : ${p.retenir} (${p.coursTitre} › ${p.chemin})`).join('\n') : '(aucun cours de cette matière dans le Suivi pour l’instant)';

/** Découpe une série d'exercices et relie chaque question aux points des cours de la matière. */
export async function decouperExercices(prete: SourcePrete, points: Map<string, PointCours>, avance: (p: Progression) => void): Promise<{ exercices: ExercicesIA; ia: string }> {
  if (isDemoMode()) {
    avance({ fraction: 0.4, message: 'L’IA lit les exercices (démo)' });
    await pause(1200);
    avance({ fraction: 0.9, message: 'Points du cours pour chaque question (démo)' });
    return { exercices: exercicesDemo(points), ia: 'l’IA (démo)' };
  }
  const ia = iaDeApplication('ecole');
  avance({ fraction: 0.4, message: `${ia.nom} lit les exercices et cherche les points du cours` });
  const exercices = await demanderJSON<ExercicesIA>({
    systeme: SYSTEME_EXERCICES,
    parties: [...prete.parties, { type: 'texte', texte: `Points des cours de la matière :\n${listePoints(points)}\n\nDécoupe cette série d’exercices.` }],
    schema: SCHEMA_EXERCICES,
    effort: 'medium',
    maxTokens: 32000,
  }, (photo) => lirePhoto(photo));
  avance({ fraction: 0.95, message: 'Rangement des exercices' });
  return { exercices, ia: ia.nom };
}

/** Un bloc à plat, avec des identifiants relatifs (« 1 », « 1.2 »…) : ce qu'on envoie à l'IA pour le refaire. */
function aPlat(c: Contenu): Pick<DecoupageIA, 'blocs' | 'elements'> {
  const blocs: DecoupageIA['blocs'] = [];
  const elements: DecoupageIA['elements'] = c.elements.map((e) => ({ bloc: '', type: e.type, titre: e.titre, retenir: e.retenir, origine: e.origine, page: e.page ?? 0 }));
  const descendre = (liste: Noeud[], base: string) => liste.forEach((n, i) => {
    const id = base ? `${base}.${i + 1}` : String(i + 1);
    blocs.push({ id, titre: n.titre });
    for (const e of n.elements) elements.push({ bloc: id, type: e.type, titre: e.titre, retenir: e.retenir, origine: e.origine, page: e.page ?? 0 });
    descendre(n.enfants, id);
  });
  descendre(c.enfants, '');
  return { blocs, elements };
}

const consigneRegeneration = (quoi: string, demande: string) =>
  `${demande ? `Demande de l'utilisateur pour ${quoi} : « ${demande} ».` : `Refais ${quoi} au mieux (découpage plus clair, éléments à retenir plus justes).`}
Réponds avec ${quoi} en entier, refait : « titre » = son titre, « blocs » = ses sous-blocs (identifiants relatifs « 1 », « 1.1 »… sous ce bloc), « elements » = tous ses éléments (« bloc » vide pour ceux qui sont directement dans ce bloc). Garde ce qui est juste et que la demande ne change pas. « specialite » : laisse la même.`;

/** Régénère un bloc (et ses sous-blocs) selon la demande ; renvoie son nouveau contenu. `points` : ceux des cours de la matière (exercices). */
export async function regenererBloc(cours: Cours, bloc: Noeud, demande: string, points: Map<string, PointCours> = new Map()): Promise<Contenu> {
  if (isDemoMode()) { await pause(900); return regenerationDemo(contenuDe(bloc), demande); }
  if (cours.sorte === 'exercices') {
    const actuel = bloc.question
      ? { exercices: [{ id: '1', titre: 'Exercice', enonce: '' }], questions: [{ exercice: '1', texte: bloc.question.texte, points: [], reponse: bloc.question.reponse }] }
      : { exercices: [{ id: '1', titre: bloc.titre, enonce: bloc.enonce ?? '' }], questions: bloc.enfants.filter((q) => q.question).map((q) => ({ exercice: '1', texte: q.question!.texte, points: [], reponse: q.question!.reponse })) };
    const d = await demanderJSON<ExercicesIA>({
      systeme: SYSTEME_EXERCICES,
      parties: [{ type: 'texte', texte: `Points des cours de la matière :\n${listePoints(points)}\n\n${bloc.question ? 'Une question' : 'Un exercice'} de la série « ${cours.titre} » (${cours.specialite}), actuellement (JSON) :\n${JSON.stringify(actuel)}\n\n${demande ? `Demande de l'utilisateur : « ${demande} ».` : 'Refais-le au mieux.'} Réponds avec ${bloc.question ? 'cette seule question' : 'cet exercice et toutes ses questions'}, refait, en gardant ce qui est juste ; « specialite » : la même.` }],
      schema: SCHEMA_EXERCICES,
      effort: 'medium',
      maxTokens: 16000,
    });
    const [ex] = exercicesDepuisIA(d, points);
    if (!ex) throw new Error('L’IA n’a rien renvoyé pour ce bloc. Réessayez, ou précisez la demande.');
    if (bloc.question) {
      const q = ex.enfants[0]?.question;
      if (!q) throw new Error('L’IA n’a pas renvoyé la question. Réessayez.');
      return { titre: bloc.titre, elements: [], enfants: [], question: q };
    }
    const renum = (liste: Noeud[]) => liste.map((q, i) => ({ ...q, id: `${bloc.id}.${i + 1}` }));
    return { titre: ex.titre || bloc.titre, elements: [], enfants: renum(ex.enfants), enonce: ex.enonce ?? '' };
  }
  const d = await demanderJSON<DecoupageIA>({
    systeme: SYSTEME,
    parties: [{ type: 'texte', texte: `Cours « ${cours.titre} » (${cours.specialite}). Bloc « ${bloc.titre} », contenu actuel (JSON) :\n${JSON.stringify({ titre: bloc.titre, specialite: cours.specialite, ...aPlat(bloc) })}\n\n${consigneRegeneration('ce bloc', demande)}` }],
    schema: SCHEMA_DECOUPAGE,
    effort: 'medium',
    maxTokens: 16000,
  });
  const { elementsRacine, parties } = construireArbre(d, bloc.id);
  return { titre: d.titre.trim() || bloc.titre, elements: elementsRacine, enfants: parties };
}

/** Régénère le cours entier selon la demande ; renvoie son nouveau titre et ses parties. */
export async function regenererCours(cours: Cours, demande: string, points: Map<string, PointCours> = new Map()): Promise<{ titre: string; parties: Noeud[] }> {
  if (isDemoMode()) {
    await pause(900);
    const c = regenerationDemo({ titre: cours.titre, elements: [], enfants: cours.parties }, demande);
    return { titre: c.titre, parties: c.enfants };
  }
  if (cours.sorte === 'exercices') {
    const actuel = {
      exercices: cours.parties.map((e) => ({ id: e.id, titre: e.titre, enonce: e.enonce ?? '' })),
      questions: cours.parties.flatMap((e) => e.enfants.filter((q) => q.question).map((q) => ({ exercice: e.id, texte: q.question!.texte, points: [], reponse: q.question!.reponse }))),
    };
    const d = await demanderJSON<ExercicesIA>({
      systeme: SYSTEME_EXERCICES,
      parties: [{ type: 'texte', texte: `Points des cours de la matière :\n${listePoints(points)}\n\nSérie « ${cours.titre} » (${cours.specialite}), actuellement (JSON) :\n${JSON.stringify(actuel)}\n\n${demande ? `Demande de l'utilisateur : « ${demande} ».` : 'Refais-la au mieux.'} Réponds avec toute la série, refaite, en gardant ce qui est juste ; « specialite » : la même.` }],
      schema: SCHEMA_EXERCICES,
      effort: 'medium',
      maxTokens: 32000,
    });
    const parties = exercicesDepuisIA(d, points);
    if (!parties.length) throw new Error('L’IA n’a renvoyé aucun exercice. Réessayez, ou précisez la demande.');
    return { titre: d.titre.trim() || cours.titre, parties };
  }
  const d = await demanderJSON<DecoupageIA>({
    systeme: SYSTEME,
    parties: [{ type: 'texte', texte: `Cours « ${cours.titre} » (${cours.specialite}), découpage actuel (JSON) :\n${JSON.stringify({ titre: cours.titre, specialite: cours.specialite, ...aPlat({ titre: cours.titre, elements: [], enfants: cours.parties }) })}\n\n${consigneRegeneration('ce cours', demande)}` }],
    schema: SCHEMA_DECOUPAGE,
    effort: 'medium',
    maxTokens: 32000,
  });
  const { elementsRacine, parties } = construireArbre(d);
  if (elementsRacine.length) parties.unshift({ id: '0', titre: 'À retenir', statut: 'a_lire', elements: elementsRacine, enfants: [] });
  renumeroterParties(parties);
  return { titre: d.titre.trim() || cours.titre, parties };
}
