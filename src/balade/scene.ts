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
  /** Distance du point le plus proche, en mètres. */
  procheM?: number;
  /** Distance du point le plus lointain, en mètres. */
  loinM?: number;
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
  /** Nombre de taches : la photo, le fond prolongé, la marge. */
  nombre: { photo: number; fond: number; marge: number };
}

export interface SceneSplats {
  nombre: number;
  /** x, y, z par tache (repère de three.js : x à droite, y en haut, on regarde vers −z). */
  centres: Float32Array;
  /** Écarts-types sur x, y, z (en mètres). */
  echelles: Float32Array;
  /** r, g, b par tache (0-255). */
  couleurs: Uint8Array;
  /** Opacité (0-1). */
  opacites: Float32Array;
  infos: InfosScene;
}

const DEFAUTS: Required<OptionsScene> = { procheM: 1.2, loinM: 14, focale: 0.75, bandeFond: 0.07, marge: 0.16 };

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

/** Disparité relative → distance en mètres (la disparité est l'inverse de la distance, à une échelle près). */
export function distances(disparite: Float32Array, procheM: number, loinM: number): Float32Array {
  const bas = centile(disparite, 0.01), haut = centile(disparite, 0.995);
  const etendue = Math.max(1e-6, haut - bas);
  const a = 1 / procheM - 1 / loinM, b = 1 / loinM;
  const z = new Float32Array(disparite.length);
  for (let i = 0; i < z.length; i++) {
    const d = Math.min(1, Math.max(0, (disparite[i] - bas) / etendue));
    z[i] = 1 / (d * a + b);
  }
  return z;
}

/** Bords nets : un point dont le voisinage mêle proche et lointain est rattaché au plus ressemblant. */
export function bordsNets(z: Float32Array, largeur: number, hauteur: number, rayon = 2, seuil = 1.06): Float32Array {
  const out = new Float32Array(z);
  for (let v = 0; v < hauteur; v++) {
    for (let u = 0; u < largeur; u++) {
      let min = Infinity, max = 0;
      for (let dv = -rayon; dv <= rayon; dv++) {
        const vv = v + dv;
        if (vv < 0 || vv >= hauteur) continue;
        for (let du = -rayon; du <= rayon; du++) {
          const uu = u + du;
          if (uu < 0 || uu >= largeur) continue;
          const w = z[vv * largeur + uu];
          if (w < min) min = w;
          if (w > max) max = w;
        }
      }
      if (max / min > seuil) {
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
export function fondCache(z: Float32Array, rgba: ImageRgba, rayon: number, ecart = 1.1): { zFond: Float32Array; couleur: Uint8Array } {
  const { width: largeur, height: hauteur } = rgba;
  const n = largeur * hauteur;
  const lointain = maxGlissant(z, largeur, hauteur, rayon);
  const aRemplir = new Uint8Array(n);
  let restants: number[] = [];
  for (let i = 0; i < n; i++) if (lointain[i] > z[i] * ecart) { aRemplir[i] = 1; restants.push(i); }
  // Valeurs connues : chaque point garde sa couleur et sa distance ; ceux qui cachent un fond attendent.
  const fz = new Float32Array(z);
  const fc = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { fc[3 * i] = rgba.data[4 * i]; fc[3 * i + 1] = rgba.data[4 * i + 1]; fc[3 * i + 2] = rgba.data[4 * i + 2]; }
  const connu = new Uint8Array(n);
  for (let i = 0; i < n; i++) connu[i] = aRemplir[i] ? 0 : 1;
  const zFond = new Float32Array(n);
  const couleur = new Uint8Array(n * 3);
  for (let pas = 0; pas < rayon * 2 && restants.length; pas++) {
    const nouveaux: { i: number; z: number; r: number; g: number; b: number }[] = [];
    const suivants: number[] = [];
    for (const i of restants) {
      const u = i % largeur, v = (i - u) / largeur;
      const propre = z[i] * ecart;
      let s = 0, sz = 0, sr = 0, sg = 0, sb = 0;
      for (let dv = -1; dv <= 1; dv++) {
        const vv = v + dv;
        if (vv < 0 || vv >= hauteur) continue;
        for (let du = -1; du <= 1; du++) {
          const uu = u + du;
          if ((!du && !dv) || uu < 0 || uu >= largeur) continue;
          const j = vv * largeur + uu;
          // Seul un fond plus lointain que l'objet peut se prolonger derrière lui.
          if (!connu[j] || fz[j] <= propre) continue;
          const w = du && dv ? 0.7 : 1;
          s += w; sz += w * fz[j]; sr += w * fc[3 * j]; sg += w * fc[3 * j + 1]; sb += w * fc[3 * j + 2];
        }
      }
      if (s > 0) nouveaux.push({ i, z: sz / s, r: sr / s, g: sg / s, b: sb / s });
      else suivants.push(i);
    }
    for (const x of nouveaux) {
      connu[x.i] = 1; fz[x.i] = x.z; fc[3 * x.i] = x.r; fc[3 * x.i + 1] = x.g; fc[3 * x.i + 2] = x.b;
      zFond[x.i] = x.z; couleur[3 * x.i] = x.r; couleur[3 * x.i + 1] = x.g; couleur[3 * x.i + 2] = x.b;
    }
    restants = suivants;
  }
  return { zFond, couleur };
}

/** Construit le lieu en 3D à partir de la photo (déjà réduite) et de la carte de profondeur. */
export function construireScene(photo: ImageRgba, carte: CarteProfondeur, options: OptionsScene = {}): SceneSplats {
  const o = { ...DEFAUTS, ...options };
  const { width: L, height: H } = photo;
  const grand = Math.max(L, H);
  const f = o.focale * grand;
  const cx = L / 2, cy = H / 2;
  const z = bordsNets(distances(reechantillonner(carte, L, H), o.procheM, o.loinM), L, H);
  const rayonFond = Math.max(2, Math.round(o.bandeFond * grand));
  const { zFond, couleur: couleurFond } = fondCache(z, photo, rayonFond);
  const B = Math.round(o.marge * grand);

  let nbFond = 0;
  for (let i = 0; i < zFond.length; i++) if (zFond[i] > 0) nbFond++;
  const nbPhoto = L * H;
  // La marge est faite de taches deux fois plus grosses, une sur deux : elle reste légère.
  const PAS_MARGE = 2;
  const enMarge = (u: number, v: number) => u < 0 || u >= L || v < 0 || v >= H;
  let nbMarge = 0;
  for (let v = -B; v < H + B; v += PAS_MARGE) for (let u = -B; u < L + B; u += PAS_MARGE) if (enMarge(u, v)) nbMarge++;
  const total = nbPhoto + nbFond + nbMarge;
  const centres = new Float32Array(total * 3), echelles = new Float32Array(total * 3);
  const couleurs = new Uint8Array(total * 3), opacites = new Float32Array(total);

  let k = 0;
  const ajouter = (u: number, v: number, d: number, r: number, g: number, b: number, a: number, taille = 0.62) => {
    const s = (taille * d) / f;
    centres[3 * k] = ((u + 0.5 - cx) / f) * d;
    centres[3 * k + 1] = -((v + 0.5 - cy) / f) * d;
    centres[3 * k + 2] = -d;
    // Taches aplaties face à l'appareil : elles se recouvrent sans faire de « grains » en profondeur.
    echelles[3 * k] = s; echelles[3 * k + 1] = s; echelles[3 * k + 2] = s * 0.3;
    couleurs[3 * k] = r; couleurs[3 * k + 1] = g; couleurs[3 * k + 2] = b;
    opacites[k] = a;
    k++;
  };

  // 1. La photo, point par point
  for (let v = 0; v < H; v++) {
    for (let u = 0; u < L; u++) {
      const i = v * L + u;
      ajouter(u, v, z[i], photo.data[4 * i], photo.data[4 * i + 1], photo.data[4 * i + 2], 1);
    }
  }
  // 2. Le fond prolongé derrière les objets (un peu plus large : il se voit de biais)
  for (let i = 0; i < zFond.length; i++) {
    if (zFond[i] <= 0) continue;
    const u = i % L, v = (i - u) / L;
    ajouter(u, v, zFond[i], couleurFond[3 * i], couleurFond[3 * i + 1], couleurFond[3 * i + 2], 1, 0.8);
  }
  // 3. La marge autour de la photo : les bords prolongés, de plus en plus transparents
  for (let v = -B; v < H + B; v += PAS_MARGE) {
    for (let u = -B; u < L + B; u += PAS_MARGE) {
      if (!enMarge(u, v)) continue;
      const uc = Math.min(L - 1, Math.max(0, u)), vc = Math.min(H - 1, Math.max(0, v));
      const i = vc * L + uc;
      const ecart = Math.max(uc - u, u - uc, vc - v, v - vc);
      ajouter(u + (PAS_MARGE - 1) / 2, v + (PAS_MARGE - 1) / 2, z[i], photo.data[4 * i], photo.data[4 * i + 1], photo.data[4 * i + 2], 1 - 0.7 * (ecart / B), 0.75 * PAS_MARGE);
    }
  }

  return {
    nombre: total,
    centres, echelles, couleurs, opacites,
    infos: {
      largeur: L, hauteur: H, focalePx: f,
      procheM: centile(z, 0.05), medianeM: centile(z, 0.5),
      nombre: { photo: nbPhoto, fond: nbFond, marge: nbMarge },
    },
  };
}

/** Taille de travail de la photo : le plus grand côté ramené à `cote` pixels (jamais agrandi). */
export function tailleDeTravail(largeur: number, hauteur: number, cote: number): { largeur: number; hauteur: number } {
  const r = Math.min(1, cote / Math.max(largeur, hauteur));
  return { largeur: Math.max(1, Math.round(largeur * r)), hauteur: Math.max(1, Math.round(hauteur * r)) };
}
