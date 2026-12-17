// École — ce que fait l'IA (celle choisie dans « Mon compte », module commun du socle) :
// – découper un cours (PDF, photos, page web, saisie libre) en blocs, jusqu'aux éléments à retenir ;
// – régénérer un seul bloc, ou le cours entier, selon une demande libre (nouvelle version).
// En mode démo : réponses préparées (demo.ts), aucune clé utilisée.

import { isDemoMode } from '../socle/auth';
import { demanderJSON, lirePageWeb } from '../socle/ia/appel';
import type { Partie } from '../socle/ia/appel';
import { cleIA, iaDeApplication } from '../socle/ia/reglages';
import type { Progression } from '../socle/ui/Travail';
import { decoupageDemo, pause, regenerationDemo } from './demo';
import { lirePhoto, preparerPhoto } from './lecture';
import { SCHEMA_DECOUPAGE, construireArbre, contenuDe, renumeroterParties } from './modele';
import type { Contenu, Cours, DecoupageIA, Noeud } from './modele';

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

/** Découpe le cours ; renvoie aussi le texte de la source quand il n'y a pas de fichier à ranger (lien, saisie). */
export async function decouper(source: Source, avance: (p: Progression) => void): Promise<{ decoupage: DecoupageIA; texteSource?: string; ia: string }> {
  if (isDemoMode()) {
    avance({ fraction: 0.3, message: 'L’IA lit le cours (démo)' });
    await pause(1200);
    avance({ fraction: 0.9, message: 'Découpage en parties (démo)' });
    return { decoupage: decoupageDemo(source), texteSource: source.genre === 'saisie' ? source.texte : source.genre === 'lien' ? `Page : ${source.lien}` : undefined, ia: 'l’IA (démo)' };
  }
  const ia = iaDeApplication('ecole');
  const parties: Partie[] = [];
  let texteSource: string | undefined;
  if (source.genre === 'fichiers') {
    for (let i = 0; i < source.fichiers.length; i++) {
      const f = source.fichiers[i];
      avance({ fraction: 0.05 + 0.2 * (i / source.fichiers.length), message: `Préparation de ${f.name}` });
      parties.push(estPdf(f) ? { type: 'pdf', donnees: f, titre: f.name } : { type: 'image', donnees: await preparerPhoto(f), titre: `Page ${i + 1}` });
    }
    parties.push({ type: 'texte', texte: 'Découpe ce cours.' });
  } else if (source.genre === 'lien') {
    avance({ fraction: 0.1, message: 'Lecture de la page' });
    texteSource = await texteDeLien(source.lien);
    parties.push({ type: 'texte', texte: `Cours lu sur ${source.lien} :\n\n${texteSource}\n\nDécoupe ce cours.` });
  } else {
    texteSource = source.texte;
    parties.push({
      type: 'texte',
      texte: `Saisie libre de l'utilisateur :\n« ${source.texte} »\n\nSi c'est un sujet, une matière ou une question : rédige d'abord toi-même un vrai cours, complet et bien structuré, sur ce sujet (au niveau indiqué, sinon fin de lycée), puis découpe-le ; « origine » cite alors ton propre cours, et tu peux y mettre ce qui est juste et reconnu. Si c'est le texte d'un cours : découpe-le tel quel, sans rien inventer.`,
    });
  }
  avance({ fraction: 0.3, message: `${ia.nom} lit et découpe le cours` });
  const decoupage = await demanderJSON<DecoupageIA>({ systeme: SYSTEME, parties, schema: SCHEMA_DECOUPAGE, effort: 'medium', maxTokens: 32000 }, (photo) => lirePhoto(photo));
  avance({ fraction: 0.95, message: 'Rangement du cours' });
  return { decoupage, texteSource, ia: ia.nom };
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

/** Régénère un bloc (et ses sous-blocs) selon la demande ; renvoie son nouveau contenu. */
export async function regenererBloc(cours: Cours, bloc: Noeud, demande: string): Promise<Contenu> {
  if (isDemoMode()) { await pause(900); return regenerationDemo(contenuDe(bloc), demande); }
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
export async function regenererCours(cours: Cours, demande: string): Promise<{ titre: string; parties: Noeud[] }> {
  if (isDemoMode()) {
    await pause(900);
    const c = regenerationDemo({ titre: cours.titre, elements: [], enfants: cours.parties }, demande);
    return { titre: c.titre, parties: c.enfants };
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
