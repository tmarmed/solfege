// Photo + carte de profondeur → lieu en 3D (« Gaussian splats » : des millions de petites taches
// de couleur placées dans l'espace). Calcul pur, sans navigateur : il tourne dans le Web Worker et
// dans les tests (Node).
//
// 1. La profondeur relative donnée par l'IA devient une distance en mètres (de `procheM` à `loinM`).
// 2. Les bords des objets sont rendus nets : un point à cheval entre un objet et le fond est rattaché
//    à l'un ou à l'autre (sinon des « traînées » apparaissent quand on se déplace).
// 3. Derrière chaque objet, le fond est prolongé sur une bande (couleurs et distance reprises du fond
//    voisin) : en se décalant, on voit le fond au lieu d'un trou noir.
// 4. Autour de la photo, une marge prolonge les bords de l'image, pour pouvoir tourner un peu la tête.

export interface ImageRgba {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

export interface CarteProfondeur {
  /** Profondeur inverse relative (« disparité ») : grand = proche. */
  data: Float32Array;
  width: number;
  height: number;
}

export interface OptionsScene {
  /** Distance du point le plus proche, en mètres, quand le sol ne permet pas de mesurer l'échelle. */
  procheM?: number;
  /** Distance maximale (le ciel), en mètres. */
  loinM?: number;
  /** Hauteur du téléphone au-dessus du sol (m) : sert à mesurer l'échelle sur le sol de la photo. */
  hauteurM?: number;
  /** Focale en fraction du plus grand côté (0,75 ≈ appareil photo d'un téléphone). */
  focale?: number;
  /** Largeur de la bande de fond prolongée derrière les objets, en fraction du plus grand côté. */
  bandeFond?: number;
  /** Largeur de la marge autour de la photo, en fraction du plus grand côté. */
  marge?: number;
}

export interface InfosScene {
  largeur: number;
  hauteur: number;
  /** Focale en pixels. */
  focalePx: number;
  /** Distance des objets les plus proches (5 % des points), en mètres. */
  procheM: number;
  /** Distance médiane, en mètres. */
  medianeM: number;
  /** Distance des obstacles droit devant (hors sol), en mètres : règle jusqu'où l'on peut avancer. */
  obstacleM?: number;
  /** Comment l'échelle a été trouvée : « sol » (mesurée sur le sol) ou « defaut ». */
  echelle?: 'sol' | 'defaut';
  /** Nombre de taches : la photo, le fond prolongé, la marge, le décor de secours tout autour. */
  nombre: { photo: number; fond: number; marge: number; secours?: number };
}

export interface SceneSplats {
  nombre: number;
  /** x, y, z par tache (repère de three.js : x à droite, y en haut, on regarde vers −z). */
  centres: Float32Array;
  /** Écarts-types le long des trois axes propres de la tache (en mètres). */
  echelles: Float32Array;
  /** Orientation de chaque tache (quaternion x, y, z, w) : les taches suivent la surface (sol, murs). */
  rotations: Float32Array;
  /** r, g, b par tache (0-255). */
  couleurs: Uint8Array;
  /** Opacité (0-1). */
  opacites: Float32Array;
  infos: InfosScene;
}

const DEFAUTS: Required<OptionsScene> = { procheM: 1.2, loinM: 300, hauteurM: 1.6, focale: 0.75, bandeFond: 0.07, marge: 0.2 };

/** Échantillonnage bilinéaire de la carte de profondeur à la taille de la photo. */
export function reechantillonner(c: CarteProfondeur, largeur: number, hauteur: number): Float32Array {
  const out = new Float32Array(largeur * hauteur);
  const sx = c.width / largeur, sy = c.height / hauteur;
  for (let v = 0; v < hauteur; v++) {
    const y = Math.min(c.height - 1, Math.max(0, (v + 0.5) * sy - 0.5));
    const y0 = Math.floor(y), y1 = Math.min(c.height - 1, y0 + 1), fy = y - y0;
    for (let u = 0; u < largeur; u++) {
      const x = Math.min(c.width - 1, Math.max(0, (u + 0.5) * sx - 0.5));
      const x0 = Math.floor(x), x1 = Math.min(c.width - 1, x0 + 1), fx = x - x0;
      const a = c.data[y0 * c.width + x0], b = c.data[y0 * c.width + x1];
      const d = c.data[y1 * c.width + x0], e = c.data[y1 * c.width + x1];
      out[v * largeur + u] = (a * (1 - fx) + b * fx) * (1 - fy) + (d * (1 - fx) + e * fx) * fy;
    }
  }
  return out;
}

function centile(valeurs: Float32Array, p: number): number {
  const pas = Math.max(1, Math.floor(valeurs.length / 20000));
  const ech: number[] = [];
  for (let i = 0; i < valeurs.length; i += pas) ech.push(valeurs[i]);
  ech.sort((a, b) => a - b);
  return ech[Math.min(ech.length - 1, Math.max(0, Math.round(p * (ech.length - 1))))];
}

/**
 * Échelle mesurée sur le sol : en bas d'une photo prise debout, le sol est un plan ; sa disparité
 * croît alors en ligne droite vers le bas de l'image, et s'annule à l'horizon. Avec la hauteur du
 * téléphone, on en tire l'échelle en mètres. Renvoie null si le bas de la photo n'est pas un sol.
 */
export function echelleSol(disparite: Float32Array, largeur: number, hauteur: number, focalePx: number, hauteurM: number): number | null {
  const debut = Math.floor(hauteur * 0.86);
  const xs: number[] = [], ys: number[] = [];
  for (let v = debut; v < hauteur; v++) {
    const ligne: number[] = [];
    for (let u = Math.floor(largeur * 0.1); u < largeur * 0.9; u++) ligne.push(disparite[v * largeur + u]);
    ligne.sort((a, b) => a - b);
    xs.push(v + 0.5 - hauteur / 2); ys.push(ligne[ligne.length >> 1]);
  }
  const n = xs.length;
  if (n < 4) return null;
  const mx = xs.reduce((a, b) => a + b) / n, my = ys.reduce((a, b) => a + b) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
  const pente = sxy / sxx;
  if (!(pente > 0) || syy <= 0) return null;
  const r2 = (sxy * sxy) / (sxx * syy);
  // Horizon : là où la disparité du sol s'annule. Il doit être au-dessus de la bande mesurée, et pas
  // loin au-dessus de l'image (photo prise debout, téléphone à peu près droit).
  const horizon = mx - my / pente;
  if (r2 < 0.9 || horizon > xs[0] || horizon < -0.6 * hauteur) return null;
  // Le sol, juste devant les pieds, est ce qu'il y a de plus proche sur la photo.
  let max = 0;
  for (let i = 0; i < disparite.length; i += 7) if (disparite[i] > max) max = disparite[i];
  if (ys[n - 1] < 0.85 * max) return null;
  // Sol : d = s·(v − horizon)/(h·f)  ⇒  s = pente·h·f, et z = s/d.
  return pente * hauteurM * focalePx;
}

/**
 * Disparité relative → distance en mètres. L'IA donne une disparité nulle au ciel : la distance est
 * son inverse, à une échelle près (`echelle` : z = echelle / disparité), bornée à `loinM`.
 */
export function distances(disparite: Float32Array, echelle: number, loinM: number): Float32Array {
  const plancher = echelle / loinM;
  const z = new Float32Array(disparite.length);
  for (let i = 0; i < z.length; i++) z[i] = echelle / Math.max(plancher, disparite[i]);
  return z;
}

/**
 * Bords nets : un point dont le voisinage mêle proche et lointain est rattaché au plus ressemblant.
 * Seul un vrai bord compte (un saut brusque) : une pente régulière, comme le sol qui s'éloigne vers
 * l'horizon, n'est pas coupée en marches.
 */
export function bordsNets(z: Float32Array, largeur: number, hauteur: number, rayon = 2, seuil = 1.06): Float32Array {
  const out = new Float32Array(z);
  // Saut de disparité (1/z) vers le voisin de droite et vers celui du dessous.
  const gx = new Float32Array(z.length), gy = new Float32Array(z.length);
  for (let v = 0; v < hauteur; v++) for (let u = 0; u < largeur; u++) {
    const i = v * largeur + u;
    if (u + 1 < largeur) gx[i] = Math.abs(1 / z[i + 1] - 1 / z[i]);
    if (v + 1 < hauteur) gy[i] = Math.abs(1 / z[i + largeur] - 1 / z[i]);
  }
  for (let v = 0; v < hauteur; v++) {
    for (let u = 0; u < largeur; u++) {
      let min = Infinity, max = 0, gmax = 0, gsom = 0, gn = 0;
      for (let dv = -rayon; dv <= rayon; dv++) {
        const vv = v + dv;
        if (vv < 0 || vv >= hauteur) continue;
        for (let du = -rayon; du <= rayon; du++) {
          const uu = u + du;
          if (uu < 0 || uu >= largeur) continue;
          const j = vv * largeur + uu;
          const w = z[j];
          if (w < min) min = w;
          if (w > max) max = w;
          const g = gx[j] > gy[j] ? gx[j] : gy[j];
          if (g > gmax) gmax = g;
          gsom += gx[j] + gy[j]; gn += 2;
        }
      }
      if (max / min > seuil && gmax > 3 * (gsom / gn)) {
        const i = v * largeur + u;
        out[i] = z[i] - min < max - z[i] ? min : max;
      }
    }
  }
  return out;
}

/** Maximum glissant (séparable) : la distance la plus lointaine dans un carré de côté 2·rayon+1. */
function maxGlissant(z: Float32Array, largeur: number, hauteur: number, rayon: number): Float32Array {
  const tmp = new Float32Array(z.length), out = new Float32Array(z.length);
  for (let v = 0; v < hauteur; v++) {
    const l = v * largeur;
    for (let u = 0; u < largeur; u++) {
      let m = 0;
      for (let k = Math.max(0, u - rayon); k <= Math.min(largeur - 1, u + rayon); k++) if (z[l + k] > m) m = z[l + k];
      tmp[l + u] = m;
    }
  }
  for (let u = 0; u < largeur; u++) {
    for (let v = 0; v < hauteur; v++) {
      let m = 0;
      for (let k = Math.max(0, v - rayon); k <= Math.min(hauteur - 1, v + rayon); k++) if (tmp[k * largeur + u] > m) m = tmp[k * largeur + u];
      out[v * largeur + u] = m;
    }
  }
  return out;
}

/**
 * Fond prolongé derrière les objets proches : pour chaque point qui cache un fond plus lointain
 * (à moins de `rayon` pixels), couleur et distance du fond, propagées pas à pas depuis le fond visible.
 * Renvoie la distance du fond (0 = pas de fond à ajouter) et sa couleur.
 */
export function fondCache(z: Float32Array, rgba: ImageRgba, rayon: number, ecart = 1.1, rayonBande = rayon): { zFond: Float32Array; couleur: Uint8Array; bande: Uint8Array } {
  const { width: largeur, height: hauteur } = rgba;
  const n = largeur * hauteur;
  // Seuls les vrais bords cachent quelque chose : un point dont un voisin direct est nettement plus
  // lointain (un saut, pas une pente douce). La distance de ce fond est ensuite étendue sur `rayon`.
  const sautVers = new Float32Array(n);
  for (let v = 0; v < hauteur; v++) for (let u = 0; u < largeur; u++) {
    const i = v * largeur + u;
    let m = 0;
    // Un sol qui s'éloigne vers l'horizon grandit vite lui aussi, mais régulièrement : ce n'est un
    // saut que si l'écart vers ce voisin dépasse nettement la pente déjà suivie depuis le voisin opposé.
    const voir = (j: number, k: number) => {
      if (z[j] <= z[i] * ecart || z[j] <= m) return;
      const chute = 1 / z[i] - 1 / z[j], pente = k < 0 ? 0 : Math.abs(1 / z[k] - 1 / z[i]);
      if (chute > 2.5 * pente) m = z[j];
    };
    if (u > 0) voir(i - 1, u + 1 < largeur ? i + 1 : -1);
    if (u + 1 < largeur) voir(i + 1, u > 0 ? i - 1 : -1);
    if (v > 0) voir(i - largeur, v + 1 < hauteur ? i + largeur : -1);
    if (v + 1 < hauteur) voir(i + largeur, v > 0 ? i - largeur : -1);
    if (m > z[i] * ecart) sautVers[i] = m;
  }
  const lointain = maxGlissant(sautVers, largeur, hauteur, rayon);
  const aRemplir = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (lointain[i] > z[i] * ecart) aRemplir[i] = 1;
  // La bande toute proche du bord de l'objet (celle qu'on voit le plus souvent en bougeant).
  const bande = new Uint8Array(n);
  if (rayonBande >= rayon) bande.set(aRemplir);
  else { const pres = maxGlissant(sautVers, largeur, hauteur, rayonBande); for (let i = 0; i < n; i++) if (pres[i] > z[i] * ecart) bande[i] = 1; }
  // Les points du fond collés à l'objet ont une couleur mêlée (moitié objet, moitié fond) : ils ne
  // servent pas de modèle, sinon ils s'étirent en traînées. On part de 2 pixels plus loin.
  const BORD = 2;
  const exclu = new Uint8Array(aRemplir);
  for (let v = 0; v < hauteur; v++) for (let u = 0; u < largeur; u++) {
    if (!aRemplir[v * largeur + u]) continue;
    for (let dv = -BORD; dv <= BORD; dv++) for (let du = -BORD; du <= BORD; du++) {
      const uu = u + du, vv = v + dv;
      if (uu >= 0 && uu < largeur && vv >= 0 && vv < hauteur) exclu[vv * largeur + uu] = 1;
    }
  }
  let restants: number[] = [];
  for (let i = 0; i < n; i++) if (exclu[i]) restants.push(i);
  // Valeurs connues : chaque point garde sa couleur et sa distance ; ceux qui cachent un fond attendent.
  const fz = new Float32Array(z);
  const fc = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { fc[3 * i] = rgba.data[4 * i]; fc[3 * i + 1] = rgba.data[4 * i + 1]; fc[3 * i + 2] = rgba.data[4 * i + 2]; }
  const connu = new Uint8Array(n);
  for (let i = 0; i < n; i++) connu[i] = exclu[i] ? 0 : 1;
  const rempli = new Uint8Array(n);
  const vu = new Int32Array(n);
  for (let pas = 0; pas < rayon * 6 + BORD && restants.length; pas++) {
    const nouveaux: { i: number; z: number; r: number; g: number; b: number }[] = [];
    for (const i of restants) {
      const u = i % largeur, v = (i - u) / largeur;
      // Un point d'objet ne prend qu'un fond plus lointain que lui ; un point du bord exclu, un voisin
      // à peu près aussi lointain que lui (pas l'objet devant).
      const propre = aRemplir[i] ? z[i] * ecart : z[i] / ecart;
      let s = 0, sz = 0, sr = 0, sg = 0, sb = 0;
      for (let dv = -1; dv <= 1; dv++) {
        const vv = v + dv;
        if (vv < 0 || vv >= hauteur) continue;
        for (let du = -1; du <= 1; du++) {
          const uu = u + du;
          if ((!du && !dv) || uu < 0 || uu >= largeur) continue;
          const j = vv * largeur + uu;
          if (!connu[j] || fz[j] <= propre) continue;
          const w = du && dv ? 0.7 : 1;
          s += w; sz += w * fz[j]; sr += w * fc[3 * j]; sg += w * fc[3 * j + 1]; sb += w * fc[3 * j + 2];
        }
      }
      if (s > 0) nouveaux.push({ i, z: sz / s, r: sr / s, g: sg / s, b: sb / s });
    }
    for (const x of nouveaux) {
      connu[x.i] = 1; rempli[x.i] = 1; fz[x.i] = x.z; fc[3 * x.i] = x.r; fc[3 * x.i + 1] = x.g; fc[3 * x.i + 2] = x.b;
    }
    // Au tour suivant, seuls les voisins des points qui viennent d'être remplis peuvent l'être à leur
    // tour : inutile de repasser sur tous les autres.
    const prochains: number[] = [];
    for (const x of nouveaux) {
      const u = x.i % largeur, v = (x.i - u) / largeur;
      for (let dv = -1; dv <= 1; dv++) for (let du = -1; du <= 1; du++) {
        const uu = u + du, vv = v + dv;
        if (uu < 0 || uu >= largeur || vv < 0 || vv >= hauteur) continue;
        const j = vv * largeur + uu;
        if (exclu[j] && !connu[j] && vu[j] !== pas + 1) { vu[j] = pas + 1; prochains.push(j); }
      }
    }
    restants = prochains;
  }
  // Lissage du fond inventé (sinon la propagation dessine des chevrons) : moyenne sur 7 × 7 entre points
  // inventés de distance proche, deux fois.
  for (let passe = 0; passe < 2; passe++) {
    const nc = new Float32Array(fc);
    for (let v = 0; v < hauteur; v++) for (let u = 0; u < largeur; u++) {
      const i = v * largeur + u;
      if (!rempli[i]) continue;
      let s = 0, r = 0, g = 0, b = 0;
      for (let dv = -3; dv <= 3; dv++) for (let du = -3; du <= 3; du++) {
        const uu = u + du, vv = v + dv;
        if (uu < 0 || uu >= largeur || vv < 0 || vv >= hauteur) continue;
        const j = vv * largeur + uu;
        if (!rempli[j] || fz[j] > fz[i] * 1.3 || fz[j] * 1.3 < fz[i]) continue;
        s++; r += fc[3 * j]; g += fc[3 * j + 1]; b += fc[3 * j + 2];
      }
      nc[3 * i] = r / s; nc[3 * i + 1] = g / s; nc[3 * i + 2] = b / s;
    }
    fc.set(nc);
  }
  const zFond = new Float32Array(n);
  const couleur = new Uint8Array(n * 3);
  for (let i = 0; i < n; i++) {
    if (!aRemplir[i] || !rempli[i]) continue;
    zFond[i] = fz[i]; couleur[3 * i] = fc[3 * i]; couleur[3 * i + 1] = fc[3 * i + 1]; couleur[3 * i + 2] = fc[3 * i + 2];
  }
  return { zFond, couleur, bande };
}

/**
 * Élargit les objets de deux points de chaque côté : la carte de profondeur dessine leur contour à un ou
 * deux points près, et le bord d'un objet sur la photo est toujours un peu mêlé au fond. Un point de
 * ce bord rangé « fond » resterait en arrière quand on bouge (un pointillé à la forme de l'objet).
 * Rattaché à l'objet, il le suit ; la vue de départ, elle, ne change pas.
 */
export function objetsElargis(z: Float32Array, largeur: number, hauteur: number, ecart = 1.1, passes = 2): Float32Array {
  let cur = z;
  for (let passe = 0; passe < passes; passe++) {
    const out = new Float32Array(cur);
    for (let v = 0; v < hauteur; v++) for (let u = 0; u < largeur; u++) {
      const i = v * largeur + u;
      // voisin nettement plus proche, par un vrai saut (pas la pente régulière d'un sol)
      const voir = (j: number, k: number) => {
        if (cur[i] <= cur[j] * ecart || cur[j] >= out[i]) return;
        const chute = 1 / cur[j] - 1 / cur[i], pente = k < 0 ? 0 : Math.abs(1 / cur[k] - 1 / cur[j]);
        if (chute > 2.5 * pente) out[i] = cur[j];
      };
      if (u > 0) voir(i - 1, u > 1 ? i - 2 : -1);
      if (u + 1 < largeur) voir(i + 1, u + 2 < largeur ? i + 2 : -1);
      if (v > 0) voir(i - largeur, v > 1 ? i - 2 * largeur : -1);
      if (v + 1 < hauteur) voir(i + largeur, v + 2 < hauteur ? i + 2 * largeur : -1);
    }
    cur = out;
  }
  return cur;
}

/** Distance à laquelle est posé le décor de secours (derrière tout, ciel compris), en multiple de `loinM`. */
export const RECUL_SECOURS = 1.3;

/**
 * Décor de secours : directions (tout autour de l'appareil) et couleurs. La couleur vient de la photo
 * débarrassée de ses objets proches (le fond inventé derrière eux), très floutée ; hors de la photo,
 * c'est le bord le plus proche qui continue (le ciel en haut, le sol en bas), et derrière soi les
 * bords gauche et droit se fondent l'un dans l'autre.
 */
function decorSecours(photo: ImageRgba, zFond: Float32Array, couleurFond: Uint8Array, f: number, cx: number, cy: number): { directions: Float32Array; couleurs: Uint8Array; pas: number } {
  const { width: L, height: H } = photo;
  // Fond de la photo en petit (cases de 1/48 du grand côté), puis flouté.
  const cote = Math.max(4, Math.round(Math.max(L, H) / 48));
  const gl = Math.ceil(L / cote), gh = Math.ceil(H / cote);
  let grille = new Float32Array(gl * gh * 3);
  const compte = new Float32Array(gl * gh);
  for (let v = 0; v < H; v++) for (let u = 0; u < L; u++) {
    const i = v * L + u, g = Math.floor(v / cote) * gl + Math.floor(u / cote);
    const fond = zFond[i] > 0;
    grille[3 * g] += fond ? couleurFond[3 * i] : photo.data[4 * i];
    grille[3 * g + 1] += fond ? couleurFond[3 * i + 1] : photo.data[4 * i + 1];
    grille[3 * g + 2] += fond ? couleurFond[3 * i + 2] : photo.data[4 * i + 2];
    compte[g]++;
  }
  for (let g = 0; g < gl * gh; g++) for (let c = 0; c < 3; c++) grille[3 * g + c] /= compte[g];
  for (let passe = 0; passe < 2; passe++) {
    const n = new Float32Array(grille.length);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gl; x++) {
      let s = 0, r = 0, g = 0, b = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = Math.min(gl - 1, Math.max(0, x + dx)), yy = Math.min(gh - 1, Math.max(0, y + dy)), j = 3 * (yy * gl + xx);
        s++; r += grille[j]; g += grille[j + 1]; b += grille[j + 2];
      }
      const j = 3 * (y * gl + x);
      n[j] = r / s; n[j + 1] = g / s; n[j + 2] = b / s;
    }
    grille = n;
  }
  /** Couleur du fond flouté au point (u, v) de la photo (ramené dans la photo), entre les 4 cases voisines. */
  const lire = (u: number, v: number): [number, number, number] => {
    const x = Math.min(gl - 1, Math.max(0, u / cote - 0.5)), y = Math.min(gh - 1, Math.max(0, v / cote - 0.5));
    const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(gl - 1, x0 + 1), y1 = Math.min(gh - 1, y0 + 1), fx = x - x0, fy = y - y0;
    const out: [number, number, number] = [0, 0, 0];
    for (let c = 0; c < 3; c++) out[c] = (grille[3 * (y0 * gl + x0) + c] * (1 - fx) + grille[3 * (y0 * gl + x1) + c] * fx) * (1 - fy) + (grille[3 * (y1 * gl + x0) + c] * (1 - fx) + grille[3 * (y1 * gl + x1) + c] * fx) * fy;
    return out;
  };
  const PAS = (1.25 * Math.PI) / 180;
  const nLat = Math.round(Math.PI / PAS), limite = (80 * Math.PI) / 180;
  const dirs: number[] = [], cols: number[] = [];
  for (let a = 0; a < nLat; a++) {
    const phi = -Math.PI / 2 + (a + 0.5) * PAS; // hauteur du regard
    const nLon = Math.max(1, Math.round((2 * Math.PI * Math.cos(phi)) / PAS));
    for (let b = 0; b < nLon; b++) {
      const theta = -Math.PI + ((b + 0.5) * 2 * Math.PI) / nLon; // 0 = droit devant, positif vers la droite
      dirs.push(Math.cos(phi) * Math.sin(theta), Math.sin(phi), -Math.cos(phi) * Math.cos(theta));
      const t = Math.min(limite, Math.max(-limite, theta));
      const v = cy - (f * Math.tan(Math.min(limite, Math.max(-limite, phi)))) / Math.cos(t);
      let c = lire(cx + f * Math.tan(t), v);
      // Derrière soi : la gauche et la droite se rejoignent en douceur.
      const w = Math.min(1, Math.max(0, (Math.abs(theta) - (110 * Math.PI) / 180) / ((70 * Math.PI) / 180)));
      if (w > 0) {
        const g = lire(0, v), d = lire(L, v);
        c = [c[0] * (1 - w) + ((g[0] + d[0]) / 2) * w, c[1] * (1 - w) + ((g[1] + d[1]) / 2) * w, c[2] * (1 - w) + ((g[2] + d[2]) / 2) * w];
      }
      cols.push(c[0], c[1], c[2]);
    }
  }
  return { directions: new Float32Array(dirs), couleurs: new Uint8Array(cols.map((x) => Math.round(x))), pas: PAS };
}

/** Construit le lieu en 3D à partir de la photo (déjà réduite) et de la carte de profondeur. */
export function construireScene(photo: ImageRgba, carte: CarteProfondeur, options: OptionsScene = {}): SceneSplats {
  const o = { ...DEFAUTS, ...options };
  const { width: L, height: H } = photo;
  const grand = Math.max(L, H);
  const f = o.focale * grand;
  const cx = L / 2, cy = H / 2;
  const disparite = reechantillonner(carte, L, H);
  // Échelle : mesurée sur le sol si possible ; sinon les objets les plus proches sont à `procheM`.
  // Dans tous les cas, le plus proche reste entre 0,5 et 4 m (une photo se prend rarement plus près ou plus loin).
  const dHaut = centile(disparite, 0.995);
  const parSol = echelleSol(disparite, L, H, f, o.hauteurM);
  let echelle = parSol ?? o.procheM * dHaut;
  echelle = Math.min(4 * dHaut, Math.max(0.5 * dHaut, echelle));
  const z = objetsElargis(bordsNets(distances(disparite, echelle, o.loinM), L, H), L, H, 1.1, 2);
  const rayonFond = Math.max(2, Math.round(o.bandeFond * grand));
  // Le fond est inventé sur une bande trois fois plus large que ce qu'on voit d'ordinaire : près du
  // bord de l'objet à pleine finesse, plus loin une tache sur quatre (on ne le voit qu'aux limites).
  const { zFond, couleur: couleurFond, bande } = fondCache(z, photo, 3 * rayonFond, 1.1, rayonFond);
  const PAS_LOIN = 2;
  const fondGarde = (i: number) => {
    if (zFond[i] <= 0) return 0;
    if (bande[i]) return 1;
    const u = i % L, v = (i - u) / L;
    return u % PAS_LOIN === 0 && v % PAS_LOIN === 0 ? PAS_LOIN : 0;
  };
  const secours = decorSecours(photo, zFond, couleurFond, f, cx, cy);
  const B = Math.round(o.marge * grand);

  let nbFond = 0;
  for (let i = 0; i < zFond.length; i++) if (fondGarde(i)) nbFond++;
  const nbPhoto = L * H;
  // La marge est faite de taches deux fois plus grosses, une sur deux : elle reste légère.
  const PAS_MARGE = 2;
  const enMarge = (u: number, v: number) => u < 0 || u >= L || v < 0 || v >= H;
  let nbMarge = 0;
  for (let v = -B; v < H + B; v += PAS_MARGE) for (let u = -B; u < L + B; u += PAS_MARGE) if (enMarge(u, v)) nbMarge++;
  const nbSecours = secours.directions.length / 3;
  const total = nbPhoto + nbFond + nbMarge + nbSecours;
  const centres = new Float32Array(total * 3), echelles = new Float32Array(total * 3), rotations = new Float32Array(total * 4);
  const couleurs = new Uint8Array(total * 3), opacites = new Float32Array(total);

  let k = 0;
  const ajouter = (u: number, v: number, d: number, r: number, g: number, b: number, a: number, taille = 0.62) => {
    const s = (taille * d) / f;
    centres[3 * k] = ((u + 0.5 - cx) / f) * d;
    centres[3 * k + 1] = -((v + 0.5 - cy) / f) * d;
    centres[3 * k + 2] = -d;
    // Taches aplaties face à l'appareil : elles se recouvrent sans faire de « grains » en profondeur.
    echelles[3 * k] = s; echelles[3 * k + 1] = s; echelles[3 * k + 2] = s * 0.3;
    rotations[4 * k + 3] = 1;
    couleurs[3 * k] = r; couleurs[3 * k + 1] = g; couleurs[3 * k + 2] = b;
    opacites[k] = a;
    k++;
  };

  /** Écart 3D vers le voisin (de droite ou du dessous) : du côté où la profondeur varie le moins (pas à travers un bord). */
  const voisin = (u: number, v: number, du: number, dv: number): [number, number, number] => {
    const i = v * L + u;
    const avant = u - du >= 0 && v - dv >= 0 ? z[i - du - dv * L] : NaN;
    const apres = u + du < L && v + dv < H ? z[i + du + dv * L] : NaN;
    const d = z[i];
    const prendreApres = Number.isNaN(avant) || (!Number.isNaN(apres) && Math.abs(apres - d) <= Math.abs(d - avant));
    const a = P(u, v, d);
    const b = prendreApres ? P(u + du, v + dv, apres) : P(u - du, v - dv, avant);
    return prendreApres ? [b[0] - a[0], b[1] - a[1], b[2] - a[2]] : [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  };
  /** Tache n° j : axes le long de la surface (pu, pv), épaisseur faible. Repli face à l'appareil aux bords des objets. */
  const orienter = (j: number, c: [number, number, number], pu: [number, number, number], pv: [number, number, number], pas: number) => {
    const lu = Math.hypot(pu[0], pu[1], pu[2]);
    if (lu < 1e-9) return;
    const e1 = [pu[0] / lu, pu[1] / lu, pu[2] / lu];
    let n = [pu[1] * pv[2] - pu[2] * pv[1], pu[2] * pv[0] - pu[0] * pv[2], pu[0] * pv[1] - pu[1] * pv[0]];
    const ln = Math.hypot(n[0], n[1], n[2]);
    if (ln < 1e-12) return;
    n = [n[0] / ln, n[1] / ln, n[2] / ln];
    // Normale tournée vers l'appareil (qui est à l'origine).
    if (n[0] * c[0] + n[1] * c[1] + n[2] * c[2] > 0) n = [-n[0], -n[1], -n[2]];
    const e2 = [n[1] * e1[2] - n[2] * e1[1], n[2] * e1[0] - n[0] * e1[2], n[0] * e1[1] - n[1] * e1[0]];
    const lv = Math.abs(pv[0] * e2[0] + pv[1] * e2[1] + pv[2] * e2[2]);
    // Surface trop de biais (bord d'objet) : on garde la tache face à l'appareil.
    if (lu > 30 * pas || lv > 30 * pas || lv < 0.2 * pas) return;
    echelles[3 * j] = 0.62 * lu; echelles[3 * j + 1] = 0.62 * lv; echelles[3 * j + 2] = 0.1 * pas;
    // Quaternion de la rotation dont les colonnes sont e1, e2, n.
    const m00 = e1[0], m10 = e1[1], m20 = e1[2], m01 = e2[0], m11 = e2[1], m21 = e2[2], m02 = n[0], m12 = n[1], m22 = n[2];
    const tr = m00 + m11 + m22;
    let qx, qy, qz, qw;
    if (tr > 0) { const t = Math.sqrt(tr + 1) * 2; qw = 0.25 * t; qx = (m21 - m12) / t; qy = (m02 - m20) / t; qz = (m10 - m01) / t; }
    else if (m00 > m11 && m00 > m22) { const t = Math.sqrt(1 + m00 - m11 - m22) * 2; qw = (m21 - m12) / t; qx = 0.25 * t; qy = (m01 + m10) / t; qz = (m02 + m20) / t; }
    else if (m11 > m22) { const t = Math.sqrt(1 + m11 - m00 - m22) * 2; qw = (m02 - m20) / t; qx = (m01 + m10) / t; qy = 0.25 * t; qz = (m12 + m21) / t; }
    else { const t = Math.sqrt(1 + m22 - m00 - m11) * 2; qw = (m10 - m01) / t; qx = (m02 + m20) / t; qy = (m12 + m21) / t; qz = 0.25 * t; }
    rotations[4 * j] = qx; rotations[4 * j + 1] = qy; rotations[4 * j + 2] = qz; rotations[4 * j + 3] = qw;
  };

  // 1. La photo, point par point. Chaque tache est posée à plat sur sa surface (sol, mur…) : vue de
  // biais en avançant, elle couvre toujours la surface (sinon le sol se déchire en lignes).
  const P = (u: number, v: number, d: number): [number, number, number] => [((u + 0.5 - cx) / f) * d, -((v + 0.5 - cy) / f) * d, -d];
  for (let v = 0; v < H; v++) {
    for (let u = 0; u < L; u++) {
      const i = v * L + u;
      const d = z[i];
      ajouter(u, v, d, photo.data[4 * i], photo.data[4 * i + 1], photo.data[4 * i + 2], 1);
      orienter(k - 1, P(u, v, d), voisin(u, v, 1, 0), voisin(u, v, 0, 1), d / f);
    }
  }
  // 2. Le fond prolongé derrière les objets (un peu plus large : il se voit de biais)
  for (let i = 0; i < zFond.length; i++) {
    const pas = fondGarde(i);
    if (!pas) continue;
    const u = i % L, v = (i - u) / L, m = (pas - 1) / 2;
    ajouter(u + m, v + m, zFond[i], couleurFond[3 * i], couleurFond[3 * i + 1], couleurFond[3 * i + 2], 1, 0.8 * pas);
  }
  // 3. La marge autour de la photo : la surface du bord (sol, mur…) est prolongée dans sa propre
  // direction (en disparité, un plan reste un plan), avec les couleurs du bord en miroir, de plus en
  // plus transparentes.
  const disp = (u: number, v: number) => 1 / z[v * L + u];
  const RECUL = 6;
  const zMarge = (u: number, v: number): number => {
    const uc = Math.min(L - 1, Math.max(0, u)), vc = Math.min(H - 1, Math.max(0, v));
    let d = disp(uc, vc);
    if (u !== uc && L > RECUL) {
      const dedans = u < 0 ? uc + RECUL : uc - RECUL;
      d += ((d - disp(dedans, vc)) / RECUL) * Math.abs(u - uc);
    }
    if (v !== vc && H > RECUL) {
      const dedans = v < 0 ? vc + RECUL : vc - RECUL;
      d += ((d - disp(uc, dedans)) / RECUL) * Math.abs(v - vc);
    }
    const zb = z[vc * L + uc];
    return Math.min(o.loinM, Math.max(0.5 * zb, Math.min(2 * zb, 1 / Math.max(d, 1 / o.loinM))));
  };
  const miroir = (x: number, n: number) => (x < 0 ? Math.min(n - 1, -x - 1) : x >= n ? Math.max(0, 2 * n - x - 1) : x);
  for (let v = -B; v < H + B; v += PAS_MARGE) {
    for (let u = -B; u < L + B; u += PAS_MARGE) {
      if (!enMarge(u, v)) continue;
      const uc = Math.min(L - 1, Math.max(0, u)), vc = Math.min(H - 1, Math.max(0, v));
      const im = miroir(v, H) * L + miroir(u, L);
      const ecart = Math.max(uc - u, u - uc, vc - v, v - vc);
      const um = u + (PAS_MARGE - 1) / 2, vm = v + (PAS_MARGE - 1) / 2;
      const d = zMarge(u, v);
      ajouter(um, vm, d, photo.data[4 * im], photo.data[4 * im + 1], photo.data[4 * im + 2], 1 - 0.7 * (ecart / B), 0.75 * PAS_MARGE);
      const c = P(um, vm, d), a = P(um + PAS_MARGE, vm, zMarge(u + PAS_MARGE, v)), b = P(um, vm + PAS_MARGE, zMarge(u, v + PAS_MARGE));
      orienter(k - 1, c, [a[0] - c[0], a[1] - c[1], a[2] - c[2]], [b[0] - c[0], b[1] - c[1], b[2] - c[2]], (d / f) * PAS_MARGE);
    }
  }

  // 4. Le décor de secours : une sphère très lointaine, tout autour, aux couleurs floues du fond de
  // la photo. Où que l'on regarde et où que l'on aille, il n'y a jamais de trou noir.
  const D = o.loinM * RECUL_SECOURS;
  for (let j = 0; j < nbSecours; j++) {
    centres[3 * k] = secours.directions[3 * j] * D; centres[3 * k + 1] = secours.directions[3 * j + 1] * D; centres[3 * k + 2] = secours.directions[3 * j + 2] * D;
    const s = 0.9 * D * secours.pas;
    echelles[3 * k] = s; echelles[3 * k + 1] = s; echelles[3 * k + 2] = s;
    rotations[4 * k + 3] = 1;
    couleurs[3 * k] = secours.couleurs[3 * j]; couleurs[3 * k + 1] = secours.couleurs[3 * j + 1]; couleurs[3 * k + 2] = secours.couleurs[3 * j + 2];
    opacites[k] = 1;
    k++;
  }

  return {
    nombre: total,
    centres, echelles, rotations, couleurs, opacites,
    infos: {
      largeur: L, hauteur: H, focalePx: f,
      procheM: centile(z, 0.05), medianeM: centile(z, 0.5),
      obstacleM: obstacleDevant(z, L, H, !!parSol),
      echelle: parSol ? 'sol' : 'defaut',
      nombre: { photo: nbPhoto, fond: nbFond, marge: nbMarge, secours: nbSecours },
    },
  };
}

/**
 * Obstacles devant : les points les plus proches de la photo. Quand le bas de la photo est un sol
 * (on peut marcher dessus), il ne compte pas ; sinon toute la photo compte.
 */
function obstacleDevant(z: Float32Array, L: number, H: number, sol: boolean): number {
  const vals: number[] = [];
  const bas = sol ? H * 0.8 : H;
  for (let v = 0; v < bas; v += 2) for (let u = Math.floor(L * 0.1); u < L * 0.9; u += 2) vals.push(z[v * L + u]);
  vals.sort((a, b) => a - b);
  return vals[Math.floor(vals.length * 0.05)] ?? 1;
}

/** Taille de travail de la photo : le plus grand côté ramené à `cote` pixels (jamais agrandi). */
export function tailleDeTravail(largeur: number, hauteur: number, cote: number): { largeur: number; hauteur: number } {
  const r = Math.min(1, cote / Math.max(largeur, hauteur));
  return { largeur: Math.max(1, Math.round(largeur * r)), hauteur: Math.max(1, Math.round(hauteur * r)) };
}
