// École — mode démo : réponses de l'IA préparées à l'avance (aucune clé, aucun envoi), et les cours
// d'exemple du Suivi (public/exemples-ecole/, refaits par « npx tsx tests/ecole/exemples.ts »).

import type { Contenu, DecoupageIA, ExercicesIA, PointCours } from './modele';
import type { Source } from './ia';

export const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Mécanique du point : trois niveaux de blocs, des formules et des définitions. */
export const MECANIQUE: DecoupageIA = {
  titre: 'Mécanique du point',
  specialite: 'Physique',
  blocs: [
    { id: '1', titre: 'Cinématique' },
    { id: '1.1', titre: 'Vitesse et accélération' },
    { id: '1.2', titre: 'Mouvement circulaire' },
    { id: '1.2.1', titre: 'Mouvement circulaire uniforme' },
    { id: '2', titre: 'Lois de Newton' },
    { id: '3', titre: 'Énergie' },
    { id: '3.1', titre: 'Énergie cinétique et potentielle' },
    { id: '3.2', titre: 'Conservation de l’énergie mécanique' },
    { id: '4', titre: 'Oscillateurs' },
  ],
  elements: [
    { bloc: '1.1', type: 'Formule', titre: 'Vitesse instantanée', retenir: 'v = dx / dt (v en m/s, x en m, t en s)', origine: 'La vitesse instantanée est la dérivée de la position par rapport au temps : v = dx/dt.', page: 2 },
    { bloc: '1.1', type: 'Définition', titre: 'Accélération', retenir: 'Variation de la vitesse par unité de temps : a = dv / dt (m/s²).', origine: 'On appelle accélération la grandeur qui mesure la variation de la vitesse au cours du temps.', page: 3 },
    { bloc: '1.2.1', type: 'Formule', titre: 'Accélération centripète', retenir: 'a = v² / R (R : rayon de la trajectoire, en m)', origine: 'Pour un mouvement circulaire uniforme, l’accélération est dirigée vers le centre et vaut a = v²/R.', page: 5 },
    { bloc: '1.2.1', type: 'Formule', titre: 'Vitesse angulaire', retenir: 'v = ω × R (ω en rad/s)', origine: 'La vitesse linéaire est liée à la vitesse angulaire ω par v = ωR.', page: 5 },
    { bloc: '2', type: 'Théorème', titre: 'Principe d’inertie (1re loi)', retenir: 'Si la somme des forces est nulle, le mouvement est rectiligne uniforme (ou le corps est immobile).', origine: 'Tout corps persévère dans son état de repos ou de mouvement rectiligne uniforme si les forces qui s’exercent sur lui se compensent.', page: 7 },
    { bloc: '2', type: 'Formule', titre: 'Deuxième loi de Newton', retenir: 'ΣF = m · a (F en N, m en kg, a en m/s²)', origine: 'Dans un référentiel galiléen, la somme des forces extérieures est égale au produit de la masse par l’accélération.', page: 8 },
    { bloc: '2', type: 'Propriété', titre: 'Action et réaction (3e loi)', retenir: 'F(A sur B) = − F(B sur A)', origine: 'Lorsqu’un corps A exerce une force sur un corps B, B exerce sur A une force opposée.', page: 9 },
    { bloc: '3.1', type: 'Formule', titre: 'Énergie cinétique', retenir: 'Ec = ½ m v² (en joules)', origine: 'L’énergie cinétique d’un corps de masse m animé d’une vitesse v vaut Ec = ½mv².', page: 11 },
    { bloc: '3.1', type: 'Formule', titre: 'Énergie potentielle de pesanteur', retenir: 'Ep = m g z (g ≈ 9,81 m/s², z : altitude)', origine: 'Près de la surface de la Terre, l’énergie potentielle de pesanteur s’écrit Ep = mgz.', page: 11 },
    { bloc: '3.2', type: 'Théorème', titre: 'Conservation de l’énergie mécanique', retenir: 'Sans frottement : Em = Ec + Ep reste constante.', origine: 'En l’absence de frottements, l’énergie mécanique Em = Ec + Ep d’un système se conserve.', page: 12 },
    { bloc: '4', type: 'Formule', titre: 'Période d’un pendule simple', retenir: 'T = 2π √(L / g)', origine: 'Pour de petites oscillations, la période du pendule simple est T = 2π√(L/g).', page: 14 },
  ],
};

export const SUITES: DecoupageIA = {
  titre: 'Suites numériques',
  specialite: 'Mathématiques',
  blocs: [
    { id: '1', titre: 'Suites arithmétiques' },
    { id: '2', titre: 'Suites géométriques' },
    { id: '3', titre: 'Limites de suites' },
  ],
  elements: [
    { bloc: '1', type: 'Définition', titre: 'Suite arithmétique', retenir: 'uₙ₊₁ = uₙ + r (r : raison)', origine: 'Une suite est arithmétique si l’on passe d’un terme au suivant en ajoutant toujours le même nombre r.', page: 1 },
    { bloc: '1', type: 'Formule', titre: 'Terme général', retenir: 'uₙ = u₀ + n r', origine: 'Pour tout entier n, uₙ = u₀ + nr.', page: 1 },
    { bloc: '1', type: 'Formule', titre: 'Somme des termes', retenir: 'S = (nombre de termes) × (premier + dernier) / 2', origine: 'La somme de termes consécutifs vaut le nombre de termes multiplié par la moyenne du premier et du dernier.', page: 2 },
    { bloc: '2', type: 'Définition', titre: 'Suite géométrique', retenir: 'uₙ₊₁ = q × uₙ (q : raison)', origine: 'Une suite est géométrique si l’on passe d’un terme au suivant en multipliant toujours par le même nombre q.', page: 3 },
    { bloc: '2', type: 'Formule', titre: 'Terme général', retenir: 'uₙ = u₀ × qⁿ', origine: 'Pour tout entier n, uₙ = u₀qⁿ.', page: 3 },
    { bloc: '2', type: 'Formule', titre: 'Somme des termes', retenir: '1 + q + … + qⁿ = (1 − qⁿ⁺¹) / (1 − q), q ≠ 1', origine: 'Pour q différent de 1, 1 + q + q² + … + qⁿ = (1 − qⁿ⁺¹)/(1 − q).', page: 4 },
    { bloc: '3', type: 'Propriété', titre: 'Limite de qⁿ', retenir: 'Si −1 < q < 1, qⁿ → 0 ; si q > 1, qⁿ → +∞', origine: 'Si −1 < q < 1, la suite (qⁿ) converge vers 0 ; si q > 1, elle tend vers +∞.', page: 5 },
  ],
};

export const REVOLUTION: DecoupageIA = {
  titre: 'La Révolution française',
  specialite: 'Histoire',
  blocs: [
    { id: '1', titre: 'La fin de l’Ancien Régime' },
    { id: '2', titre: '1789, l’année des ruptures' },
    { id: '2.1', titre: 'Les États généraux' },
    { id: '2.2', titre: 'La prise de la Bastille et la Déclaration' },
    { id: '3', titre: 'La République' },
  ],
  elements: [
    { bloc: '1', type: 'Définition', titre: 'Ancien Régime', retenir: 'Monarchie absolue de droit divin et société d’ordres (clergé, noblesse, tiers état).', origine: 'Sous l’Ancien Régime, le roi tient son pouvoir de Dieu et la société est divisée en trois ordres.', page: 1 },
    { bloc: '2.1', type: 'Date', titre: 'Ouverture des États généraux', retenir: '5 mai 1789', origine: 'Le 5 mai 1789, Louis XVI ouvre les États généraux à Versailles.', page: 2 },
    { bloc: '2.2', type: 'Date', titre: 'Prise de la Bastille', retenir: '14 juillet 1789', origine: 'Le 14 juillet 1789, le peuple de Paris prend la Bastille.', page: 3 },
    { bloc: '2.2', type: 'Date', titre: 'Déclaration des droits de l’homme et du citoyen', retenir: '26 août 1789', origine: 'Le 26 août 1789, l’Assemblée adopte la Déclaration des droits de l’homme et du citoyen.', page: 3 },
    { bloc: '3', type: 'Date', titre: 'Proclamation de la République', retenir: '21-22 septembre 1792', origine: 'La République est proclamée en septembre 1792.', page: 4 },
  ],
};

/** Découpage préparé pour la démo, selon la source. */
export function decoupageDemo(source: Source): DecoupageIA {
  if (source.genre === 'saisie') {
    const t = source.texte.trim();
    const base = /suite|math|alg[eè]bre|d[ée]riv/i.test(t) ? SUITES : /histoire|r[ée]volution|guerre|roi/i.test(t) ? REVOLUTION : MECANIQUE;
    return { ...base, titre: t.length <= 60 ? t.charAt(0).toUpperCase() + t.slice(1) : base.titre };
  }
  return MECANIQUE;
}

/** Reconnaissance préparée : « exercice » dans le nom du fichier ou dans la saisie → des exercices. */
export function reconnaissanceDemo(source: Source): { sorte: 'cours' | 'exercices'; specialite: string; titre: string } {
  const texte = source.genre === 'fichiers' ? source.fichiers.map((f) => f.name).join(' ') : source.genre === 'lien' ? source.lien : source.texte;
  if (/exercice|exo|série|serie|devoir/i.test(texte)) return { sorte: 'exercices', specialite: 'Physique', titre: 'Mouvements' };
  const d = decoupageDemo(source);
  return { sorte: 'cours', specialite: d.specialite, titre: d.titre };
}

/** Série d'exercices préparée, reliée aux points de « Mécanique du point » s'il est dans le Suivi. */
export const MOUVEMENTS: Omit<ExercicesIA, 'questions'> & { questions: (Omit<ExercicesIA['questions'][number], 'points'> & { points: string[] })[] } = {
  titre: 'Mouvements',
  specialite: 'Physique',
  exercices: [
    { id: '1', titre: 'Le manège', enonce: 'Un enfant assis sur un manège tourne à 3 m du centre, à vitesse constante : un tour en 6 s.' },
    { id: '2', titre: 'La chute d’une bille', enonce: 'Une bille de 20 g tombe sans vitesse initiale d’une hauteur de 5 m. On néglige les frottements (g ≈ 9,81 m/s²).' },
  ],
  questions: [
    { exercice: '1', texte: 'Calculer la vitesse de l’enfant.', points: ['Vitesse angulaire'], reponse: 'ω = 2π / 6 ≈ 1,05 rad/s, donc v = ω × R ≈ 1,05 × 3 ≈ 3,1 m/s.' },
    { exercice: '1', texte: 'Calculer son accélération. Vers où est-elle dirigée ?', points: ['Accélération centripète', 'Deuxième loi de Newton'], reponse: 'a = v² / R ≈ 3,1² / 3 ≈ 3,3 m/s², dirigée vers le centre du manège.' },
    { exercice: '2', texte: 'Calculer l’énergie potentielle de la bille au départ.', points: ['Énergie potentielle de pesanteur'], reponse: 'Ep = m g z = 0,020 × 9,81 × 5 ≈ 0,98 J.' },
    { exercice: '2', texte: 'En déduire sa vitesse en arrivant au sol.', points: ['Conservation de l’énergie mécanique', 'Énergie cinétique'], reponse: 'L’énergie mécanique se conserve : ½ m v² = m g z, donc v = √(2 g z) = √(2 × 9,81 × 5) ≈ 9,9 m/s.' },
  ],
};

/** Les identifiants (« P3 ») des points dont le titre est cité dans la série préparée. */
export function exercicesDemo(points: Map<string, PointCours>): ExercicesIA {
  const parTitre = new Map([...points].map(([id, p]) => [p.titre, id]));
  return { ...MOUVEMENTS, questions: MOUVEMENTS.questions.map((q) => ({ ...q, points: q.points.map((t) => parTitre.get(t)).filter((x): x is string => !!x) })) };
}

let compteur = 0;
/** Régénération préparée : le bloc est repris, avec un élément qui montre la demande. */
export function regenerationDemo(c: Contenu, demande: string): Contenu {
  if (c.question) return { ...c, question: { ...c.question, reponse: `${c.question.reponse}\n(Version régénérée en démo — demande : ${demande || 'aucune'}.)` } };
  if (c.enonce !== undefined) return { ...c, enonce: `${c.enonce} (Version régénérée en démo — demande : ${demande || 'aucune'}.)` };
  return {
    ...c,
    elements: [...c.elements, {
      id: `demo${Date.now()}${++compteur}`,
      type: 'À retenir',
      titre: 'Version régénérée (démo)',
      retenir: demande || 'Bloc refait sans consigne particulière.',
      origine: 'Réponse préparée du mode démo : avec une clé dans « Mon compte », l’IA refait vraiment ce bloc.',
    }],
  };
}
