// Déplacement dans le lieu : détection des pas (accéléromètre du téléphone), joystick et limites.
// Calcul pur, sans navigateur : testé dans tests/balade/deplacement.test.ts.

/**
 * Détecteur de pas : un pas est un pic d'accélération (le téléphone « rebondit » à chaque pas).
 * On lisse le signal, on suit sa moyenne, et on compte un pas quand il dépasse nettement la moyenne,
 * avec au moins 0,28 s entre deux pas (on ne marche pas plus vite que ~3,5 pas par seconde).
 */
export class DetecteurPas {
  private lisse = 9.81;
  private moyenne = 9.81;
  private auDessus = false;
  private dernier = -Infinity;
  /** Durée entre les deux derniers pas (s) : donne le rythme de la marche. */
  intervalle = 0.55;

  private readonly seuil: number;
  private readonly ecartMin: number;

  constructor(seuil = 1.1, ecartMin = 0.28) {
    this.seuil = seuil;
    this.ecartMin = ecartMin;
  }

  /** Nouvelle mesure : `norme` = longueur du vecteur d'accélération (m/s², gravité comprise). Vrai si un pas commence. */
  mesure(norme: number, t: number): boolean {
    this.lisse += 0.3 * (norme - this.lisse);
    this.moyenne += 0.03 * (norme - this.moyenne);
    const ecart = this.lisse - this.moyenne;
    if (!this.auDessus && ecart > this.seuil && t - this.dernier >= this.ecartMin) {
      this.auDessus = true;
      const dt = t - this.dernier;
      if (dt < 2) this.intervalle = 0.6 * this.intervalle + 0.4 * dt;
      this.dernier = t;
      return true;
    }
    if (this.auDessus && ecart < this.seuil * 0.3) this.auDessus = false;
    return false;
  }

  /** Vrai si l'on marche (un pas il y a moins de 1,5 s). */
  enMarche(t: number): boolean {
    return t - this.dernier < 1.5;
  }
}

export interface Limites {
  /** Distance maximale vers l'avant (m), vers l'arrière, et sur les côtés. */
  avant: number;
  arriere: number;
  cote: number;
}

const borne = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));

/**
 * Limites du lieu : une photo ne montre bien que ce qui est proche de l'endroit de la prise de vue.
 * `obstacleM` : distance des obstacles droit devant (le sol, lui, n'empêche pas d'avancer) ; plus ils
 * sont loin, plus on peut marcher. Sans elle (lieux faits avant), on se règle sur les objets les plus proches.
 */
export function limitesPour(procheM: number, obstacleM?: number): Limites {
  if (!obstacleM) return { avant: 0.75 * procheM, arriere: 0.45 * procheM, cote: 0.4 * procheM };
  return { avant: borne(0.5 * obstacleM, 0.5, 3.5), arriere: borne(0.08 * obstacleM, 0.25, 0.6), cote: borne(0.12 * obstacleM, 0.3, 1) };
}

/**
 * Position de la personne dans le lieu (x à droite, z vers l'arrière, comme three.js) :
 * avance de quelques centimètres à chaque pas, au rythme de la marche, et suit le joystick.
 * Au bord du lieu, on glisse le long de la limite (on ne la traverse pas).
 */
export class Deplacement {
  x = 0;
  z = 0;
  /** Distance qu'il reste à parcourir après les derniers pas (m). */
  private elan = 0;
  /** Direction de la marche au moment du pas (angle autour de la verticale, en radians). */
  private capPas = 0;
  /** Au bord du lieu (pour l'afficher). */
  auBord = false;

  limites: Limites;
  longueurPas: number;
  vitesseJoystick: number;

  constructor(limites: Limites, longueurPas = 0.35, vitesseJoystick = 0.7) {
    this.limites = limites;
    this.longueurPas = longueurPas;
    this.vitesseJoystick = vitesseJoystick;
  }

  /** Un pas vient d'être fait, en regardant vers `cap` (0 = vers la photo). */
  pas(cap: number): void {
    this.capPas = cap;
    this.elan = Math.min(this.elan + this.longueurPas, this.longueurPas * 2.5);
  }

  /**
   * Avance le temps de `dt` secondes.
   * `cap` : direction du regard ; `joystick` : x (droite) et y (avant) entre −1 et 1 ;
   * `rythme` : durée d'un pas (s), pour avancer au rythme de la marche.
   */
  avancer(dt: number, cap: number, joystick: { x: number; y: number }, rythme = 0.55): void {
    let dx = 0, dz = 0;
    if (this.elan > 0) {
      const d = Math.min(this.elan, (this.longueurPas / Math.max(0.3, rythme)) * dt * 1.15);
      this.elan -= d;
      dx += -Math.sin(this.capPas) * d;
      dz += -Math.cos(this.capPas) * d;
    }
    if (joystick.x || joystick.y) {
      const v = this.vitesseJoystick * dt;
      // Avant/arrière dans la direction du regard ; gauche/droite perpendiculaires.
      dx += (-Math.sin(cap) * joystick.y + Math.cos(cap) * joystick.x) * v;
      dz += (-Math.cos(cap) * joystick.y - Math.sin(cap) * joystick.x) * v;
    }
    const x = this.x + dx, z = this.z + dz;
    const L = this.limites;
    const cx = Math.max(-L.cote, Math.min(L.cote, x));
    const cz = Math.max(-L.avant, Math.min(L.arriere, z));
    if (cx !== x || cz !== z) this.elan = 0;
    this.x = cx;
    this.z = cz;
    const e = 1e-4;
    this.auBord = Math.abs(cx) >= L.cote - e || cz <= -L.avant + e || cz >= L.arriere - e;
  }

  recentrer(): void {
    this.x = 0;
    this.z = 0;
    this.elan = 0;
    this.auBord = false;
  }
}

/** Joystick : position du doigt par rapport au centre → x, y entre −1 et 1 (y positif = vers le haut). */
export function lireJoystick(dx: number, dy: number, rayon: number): { x: number; y: number } {
  const d = Math.hypot(dx, dy);
  if (d < rayon * 0.12) return { x: 0, y: 0 };
  const k = Math.min(1, d / rayon) / d;
  return { x: dx * k, y: -dy * k };
}
