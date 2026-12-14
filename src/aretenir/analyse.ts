// À retenir — comprendre le texte lu sur une photo, sans serveur ni grand modèle :
// 1. reconnaître s'il s'agit d'un cours ou d'exercices, et la matière ;
// 2. tirer d'un cours ses points à retenir (théorèmes, définitions, formules, repères…) ;
// 3. tirer d'un exercice son énoncé et ses questions ;
// 4. relier chaque question aux points du cours les plus proches (mots communs + sens des mots).
// Tout est fait par des règles et un vocabulaire français (vocabulaire.ts) : aucune réponse n'est rédigée.

export interface Point {
  /** « R1 », « R2 »… dans l'ordre du cours. */
  id: string;
  /** Théorème, Définition, Formule, Repère, Chiffre, À retenir… */
  type: string;
  nom: string;
  texte: string;
  /** « On l'utilise pour… », quand le cours le dit. */
  usage?: string;
}

export interface Question {
  n: number;
  texte: string;
  /** Points du cours à utiliser, du plus probable au moins probable. */
  points: string[];
  /** Pourquoi ces points (phrase courte). */
  pourquoi?: string;
  /** Réponse rédigée : seulement dans les exemples faits à la main, pour l'instant. */
  reponse?: string;
  /** Vrai quand l'utilisateur a choisi lui-même les points. */
  corrige?: boolean;
}

export interface Exercice { id: string; titre: string; enonce: string; questions: Question[] }

export interface Fiche {
  matiere: string;
  niveau?: string;
  pages: number;
  points: Point[];
  /** Acquis des années précédentes, non détaillés. */
  acquis?: string[];
  exercices: Exercice[];
}

export type Genre = 'cours' | 'exercices';

/** Proximité de sens entre deux mots (0 à 1), ou null si l'un des deux est inconnu. */
export type Proximite = (a: string, b: string) => number | null;

// ---------- Nettoyage du texte lu ----------

const MARQUEURS = [
  'théorème', 'réciproque', 'définition', 'définitions', 'propriété', 'propriétés', 'règle', 'formule', 'formules',
  'à retenir', 'je retiens', 'retenir', 'repère', 'repères', 'vocabulaire', 'date', 'dates', 'chiffre', 'chiffres',
  'méthode', 'loi', 'principe', 'conjugaison', 'personnage', 'notion',
];
const RE_MARQUEUR = new RegExp(`^(${MARQUEURS.join('|')})\\b([^:]{0,60}?)\\s*:\\s*(.+)$`, 'i');
const RE_TITRE = /^((chapitre|leçon|séquence|thème|partie)\b.*|[IVXTl]{1,4}[.)]\s+[A-ZÀÉ].+|[A-Z][.)]\s+.+|\d+[.)]\s+[A-ZÀÉ][^.?!]{0,60})$/;
const RE_QUESTION = /^(?:question\s*)?(\d{1,2})\s*[.)°-]\s+(.+)$/i;
const RE_USAGE = /^(on l['’]utilise|on s['’]en sert|elle sert|il sert|sert à|permet de|elle permet|il permet|utile pour)\b/i;

/** Lignes utiles du texte lu : sans les traits et les miettes de lecture. */
export function lignes(texte: string): string[] {
  return corrigerLecture(texte)
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => {
      const lettres = (l.match(/[A-Za-zÀ-ÿ]/g) ?? []).length;
      // Une ligne très courte est gardée si c'est une fin de formule (« AC² », « = 12 cm »).
      if (/^[A-Za-z]{1,2}$/.test(l)) return false; // miette (« LI » lu sur un trait)
      if (l.length <= 12) return lettres >= 1 && /^[A-Za-zÀ-ÿ0-9²=+×/ .,()-]+$/.test(l) && /[A-Z0-9]/.test(l);
      return lettres >= 3 && lettres / l.length > 0.45;
    });
}

/** Erreurs de lecture fréquentes : le carré lu « ? », le signe × lu « x », les tirets. */
export function corrigerLecture(texte: string): string {
  return texte
    .replace(/\b([A-Z]{1,2}|[a-z])[?](?=\s|$|[=+,.;)-])/g, '$1²')
    .replace(/\b([A-Z]{2})[23](?=\s|$|[=+,.;)-])/g, '$1²')
    .replace(/(\w) x (\w)/g, '$1 × $2')
    .replace(/\s*[—–]\s*/g, ' — ')
    .replace(/\s*\/\s*/g, ' / ')
    .replace(/[“”]/g, '"')
    .replace(/’/g, "'");
}

type Bloc = { genre: 'titre' | 'point' | 'question' | 'texte'; texte: string; marqueur?: string; nom?: string; n?: number };

/** Regroupe les lignes en blocs : titres, points annoncés par un mot-clé, questions numérotées, texte. */
export function blocs(texte: string): Bloc[] {
  const liste: Bloc[] = [];
  for (const l of lignes(texte)) {
    const m = l.match(RE_MARQUEUR);
    const q = l.match(RE_QUESTION);
    const dernier = liste[liste.length - 1];
    if (m) {
      liste.push({ genre: 'point', marqueur: m[1].toLowerCase(), nom: m[2].replace(/^[\s—-]+|[\s—-]+$/g, '').trim(), texte: m[3].trim() });
    } else if (q && /[a-zà-ÿ]{3}/i.test(q[2]) && !RE_TITRE.test(l) && (/[?]$/.test(q[2]) || VERBES.test(q[2]) || dernier?.genre === 'question')) {
      liste.push({ genre: 'question', n: Number(q[1]), texte: q[2].trim() });
    } else if (RE_TITRE.test(l) || (liste.length === 0 && l.length < 90)) {
      liste.push({ genre: 'titre', texte: l.replace(/^([IVXTl]{1,4}|[A-Z]|\d+)[.)]\s+/, '').trim() });
    } else if (dernier && dernier.genre !== 'titre' && suite(dernier.texte, l)) {
      dernier.texte += ' ' + l;
    } else {
      liste.push({ genre: 'texte', texte: l });
    }
  }
  return liste;
}

/** Vrai si la ligne continue la phrase précédente (retour à la ligne de la page). */
function suite(avant: string, ligne: string): boolean {
  if (RE_USAGE.test(ligne)) return false;
  return !/[.!?:]$/.test(avant) || /^[a-zà-ÿ(]/.test(ligne);
}

const VERBES = /^(calcule[rz]?|démontre[rz]?|montre[rz]?|détermine[rz]?|explique[rz]?|justifie[rz]?|cite[rz]?|donne[rz]?|trace[rz]?|construi(re|s|sez)|complète[rz]?|compléte[rz]|résou(dre|s)|résolvez|indique[rz]?|décri(re|s|vez)|rédige[rz]?|relève[rz]?|releve[rz]|nomme[rz]?|situe[rz]?|compare[rz]?|conjugue[rz]?|tradui(re|s|sez)|vérifie[rz]?|exprime[rz]?|dédui(re|s|sez)|présente[rz]?|identifie[rz]?|localise[rz]?|définis(sez)?|définir|quel(le)?s?|pourquoi|comment|combien|où|qui|que|dans quel(le)?)\b/i;

// ---------- Cours ou exercices ? Quelle matière ? ----------

const MATIERES: [string, RegExp][] = [
  ['Mathématiques', /\b(triangle|angle|théorème|équation|fraction|calculer|longueur|aire|périmètre|droite|parallèle|nombre|fonction|proportionnalité|pourcentage|cosinus|volume|probabilité)s?\b/gi],
  ['Géographie', /\b(urbain|urbaine|ville|métropole|territoire|population|habitant|région|littoral|mondialisation|aménagement|espace|périurbain|campagne|densité|carte)s?\b/gi],
  ['Histoire', /\b(guerre|siècle|roi|révolution|empire|république|traité|bataille|régime|colonisation|résistance|monarchie|antiquité|moyen âge|armistice)s?\b/gi],
  ['Physique-chimie', /\b(atome|molécule|tension|intensité|énergie|vitesse|masse|circuit|électrique|réaction|solution|force|lumière|signal)s?\b/gi],
  ['SVT', /\b(cellule|organisme|espèce|gène|chromosome|digestion|respiration|écosystème|séisme|volcan|microbe|nutriment|sang|évolution)s?\b/gi],
  ['Français', /\b(verbe|sujet|complément|adjectif|proposition|conjugaison|narrateur|poème|récit|figure de style|subordonnée|accord|participe)s?\b/gi],
];

export function reconnaitre(texte: string): { genre: Genre; matiere: string } {
  const b = blocs(texte);
  const questions = b.filter((x) => x.genre === 'question').length;
  const points = b.filter((x) => x.genre === 'point').length;
  const titre = /\b(exercice|devoir|contrôle|évaluation|examen|brevet|sujet|interrogation)\b/i.test(b[0]?.texte ?? '');
  const genre: Genre = questions + (titre ? 2 : 0) > points ? 'exercices' : 'cours';
  let matiere = 'Autre matière';
  let meilleur = 1;
  for (const [nom, re] of MATIERES) {
    const n = (texte.match(re) ?? []).length;
    if (n > meilleur) { meilleur = n; matiere = nom; }
  }
  return { genre, matiere };
}

// ---------- Points à retenir d'un cours ----------

const TYPES: Record<string, string> = {
  'théorème': 'Théorème', 'réciproque': 'Règle', 'définition': 'Définition', 'définitions': 'Définition', 'propriété': 'Propriété',
  'propriétés': 'Propriété', 'règle': 'Règle', 'formule': 'Formule', 'formules': 'Formule', 'à retenir': 'À retenir', 'je retiens': 'À retenir',
  'retenir': 'À retenir', 'repère': 'Repère', 'repères': 'Repère', 'vocabulaire': 'Définition', 'date': 'Date', 'dates': 'Date',
  'chiffre': 'Chiffre', 'chiffres': 'Chiffre', 'méthode': 'Méthode', 'loi': 'Règle', 'principe': 'Règle', 'conjugaison': 'Règle',
  'personnage': 'Personnage', 'notion': 'Définition',
};

const majuscule = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** Les points à retenir d'un cours : chaque passage annoncé par « Théorème », « Définition », « À retenir »… */
export function extrairePoints(texte: string, depart = 0): Point[] {
  const points: Point[] = [];
  let section = '';
  const b = blocs(texte);
  b.forEach((bloc, i) => {
    if (bloc.genre === 'titre') { if (i > 0) section = bloc.texte; return; }
    if (bloc.genre === 'texte' && RE_USAGE.test(bloc.texte) && points.length && b[i - 1]?.genre === 'point') {
      points[points.length - 1].usage = bloc.texte;
      return;
    }
    if (bloc.genre !== 'point') return;
    let type = TYPES[bloc.marqueur!] ?? majuscule(bloc.marqueur!);
    let nom = bloc.nom ?? '';
    // « Théorème de Pythagore » : le mot-clé fait partie du nom.
    if (/^(de|du|des|d')\b/i.test(nom)) nom = `${majuscule(bloc.marqueur!)} ${nom}`;
    if (type === 'À retenir' && /\d/.test(bloc.texte) && /(%|\bsur \d|\bmillions?\b|\bmilliards?\b)/.test(bloc.texte)) type = 'Chiffre';
    if (type === 'À retenir' && /\b(1[0-9]{3}|20[0-9]{2})\b/.test(bloc.texte)) type = 'Date';
    // Sans nom : une définition, un théorème ou une formule porte le nom de sa partie du cours ;
    // un repère ou un chiffre est nommé par ses premiers mots.
    const debut = bloc.texte.split(/[,.;:]| (?:sont|est|vivent|ont)\b/)[0].split(' ').slice(0, 6).join(' ');
    if (!nom) nom = (/^(Définition|Théorème|Formule|Propriété|Règle|Méthode)$/.test(type) && section) || debut;
    points.push({ id: `R${depart + points.length + 1}`, type, nom: majuscule(nom.replace(/^(les|le|la)\s+|^l'/i, '')), texte: majuscule(bloc.texte) });
  });
  return points;
}

// ---------- Énoncé et questions d'un exercice ----------

export function extraireExercice(texte: string, id: string, titreParDefaut: string): Exercice {
  const b = blocs(texte);
  // Un vrai titre commence par « Exercice », « Problème »… ; sinon la première ligne fait partie de l'énoncé.
  const titre0 = b[0] && b[0].genre !== 'question' && /^(exercice|problème|probleme|sujet|activité|partie)\b/i.test(b[0].texte);
  const titre = titre0 ? b[0].texte : titreParDefaut;
  const enonce: string[] = [];
  const questions: Question[] = [];
  for (const bloc of b.slice(titre0 ? 1 : 0)) {
    if (bloc.genre === 'question') questions.push({ n: questions.length + 1, texte: bloc.texte, points: [] });
    else if (questions.length === 0) enonce.push(bloc.texte);
    else questions[questions.length - 1].texte += ' ' + bloc.texte;
  }
  return { id, titre, enonce: enonce.join(' '), questions };
}

// ---------- Relier une question aux points du cours ----------

const VIDES = new Set((
  'les des une que qui est sont dans pour par sur avec son ses leur leurs elle ils elles nous vous cette ces cet aux ' +
  'pas plus tout tous toute toutes mais donc car quand alors puis entre vers chez sans sous comme aussi tel telle ' +
  'être avoir fait faire peut doit dont ainsi très bien chaque quel quelle quels quelles pourquoi comment combien ' +
  'utilise utiliser utilisé point points calculer calcul calcule donner donne indiquer question exercice document ' +
  'expliquer expliquez déterminer justifier citer mesure arrondie arrondi près'
).split(' '));

const sansAccent = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Mots porteurs de sens d'un texte, en minuscules (les noms de points comme « AC » ou « (MN) » sont écartés). */
export function motsUtiles(texte: string): string[] {
  return (texte.match(/[A-Za-zÀ-ÿœŒ]+/g) ?? [])
    .filter((m) => !(m.length <= 3 && m === m.toUpperCase()))
    .map((m) => m.toLowerCase())
    .filter((m) => m.length >= 4 && !VIDES.has(m));
}

/** Racine grossière d'un mot : « rectangles » et « rectangle », « parallèle » et « parallèles ». */
const racine = (m: string) => sansAccent(m).replace(/(es|s|x)$/, '').slice(0, 7);

interface Lien { id: string; score: number; communs: string[] }

/**
 * Note chaque point du cours pour une question : mots communs (comptés davantage quand ils sont rares
 * dans le cours ou dans le nom du point) et mots de sens proche (vocabulaire).
 */
export function noter(question: string, enonce: string, points: Point[], proximite?: Proximite): Lien[] {
  const docs = points.map((p) => ({
    id: p.id,
    nom: motsUtiles(p.nom),
    usage: motsUtiles(p.usage ?? ''),
    reste: motsUtiles(p.texte),
  }));
  // Rareté d'une racine parmi les points du cours.
  const presence = new Map<string, number>();
  for (const d of docs) for (const r of new Set([...d.nom, ...d.usage, ...d.reste].map(racine))) presence.set(r, (presence.get(r) ?? 0) + 1);
  const rarete = (r: string) => Math.log(1 + points.length / (presence.get(r) ?? 0.5));
  const q = [...new Set(motsUtiles(question))].map((m) => ({ m, poids: 1 }));
  const dejaVus = new Set(q.map((x) => racine(x.m)));
  // L'énoncé compte aussi, mais moins que la question elle-même.
  for (const m of new Set(motsUtiles(enonce))) if (!dejaVus.has(racine(m))) { dejaVus.add(racine(m)); q.push({ m, poids: 0.3 }); }

  return docs.map((d) => {
    let score = 0;
    const communs: string[] = [];
    const racinesNom = new Set(d.nom.map(racine));
    const racinesUsage = new Set(d.usage.map(racine));
    const racinesReste = new Set(d.reste.map(racine));
    const motsPoint = [...new Set([...d.nom, ...d.usage, ...d.reste])];
    for (const { m, poids } of q) {
      const r = racine(m);
      if (racinesNom.has(r)) { score += 2 * poids * rarete(r); if (poids === 1) communs.push(m); }
      // « On l'utilise pour… » dit quand le point sert : ses mots comptent presque autant que le nom.
      else if (racinesUsage.has(r)) { score += 1.6 * poids * rarete(r); if (poids === 1) communs.push(m); }
      else if (racinesReste.has(r)) { score += poids * rarete(r); if (poids === 1) communs.push(m); }
      else if (proximite) {
        // Pas de mot commun : le mot du point le plus proche par le sens.
        let mieux = 0;
        for (const autre of motsPoint) mieux = Math.max(mieux, proximite(m, autre) ?? 0);
        if (mieux > SEUIL_SENS) score += poids * (mieux - SEUIL_SENS) / (1 - SEUIL_SENS) * POIDS_SENS;
      }
    }
    return { id: d.id, score, communs };
  }).sort((a, b) => b.score - a.score);
}

const SEUIL = 0.9;
/** En dessous de cette proximité, deux mots ne sont pas considérés comme proches. */
const SEUIL_SENS = 0.5;
/** Poids d'un mot proche par le sens, face à un mot identique. */
const POIDS_SENS = 2.5;

/** Remplit, pour chaque question, les points du cours les plus probables (deux au plus, trois s'ils sont à égalité). */
export function relier(exercice: Exercice, points: Point[], proximite?: Proximite): Exercice {
  return {
    ...exercice,
    questions: exercice.questions.map((q) => {
      if (q.corrige) return q;
      const notes = noter(q.texte, exercice.enonce, points, proximite);
      const premier = notes[0];
      if (!premier || premier.score < SEUIL) return { ...q, points: [], pourquoi: 'Aucun point du cours ne ressemble assez à cette question.' };
      const gardes = notes.filter((n, i) => n.score >= SEUIL && (i < 2 ? n.score >= 0.7 * premier.score : i < 3 && n.score >= 0.98 * premier.score));
      const communs = [...new Set(gardes.flatMap((g) => g.communs))];
      return {
        ...q,
        points: gardes.map((g) => g.id),
        pourquoi: communs.length ? `Mots en commun avec le cours : ${communs.join(', ')}.` : 'Rapprochement par le sens des mots de la question.',
      };
    }),
  };
}

/** Texte des informations d'un cours : « Mathématiques, 4 pages, 5 points à retenir, 1 exercice ». */
export function elementsFiche(f: Fiche): string[] {
  const pluriel = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`;
  return [
    f.matiere,
    f.niveau ?? '',
    pluriel(f.pages, 'page', 'pages'),
    pluriel(f.points.length, 'point à retenir', 'points à retenir'),
    f.exercices.length ? pluriel(f.exercices.length, 'exercice', 'exercices') : '',
  ].filter(Boolean);
}
