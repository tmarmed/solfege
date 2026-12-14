// Profondeur fine : l'IA de profondeur ne voit qu'une image de 518 points de côté. On la refait donc
// passer sur des morceaux de la photo (qu'elle voit alors de plus près), et on recolle le tout :
// l'allure générale vient de la vue d'ensemble, la finesse des contours vient des morceaux.

import { reechantillonner } from './scene';
import type { CarteProfondeur, ImageRgba } from './scene';

/** Morceau de la photo ramené au carré attendu par l'IA (interpolation entre les 4 points voisins). */
export function extraire(photo: ImageRgba, x0: number, y0: number, l: number, h: number, cote: number): ImageRgba {
  const out = new Uint8ClampedArray(cote * cote * 4);
  for (let v = 0; v < cote; v++) {
    const y = Math.min(photo.height - 1, Math.max(0, y0 + ((v + 0.5) * h) / cote - 0.5));
    const ya = Math.floor(y), yb = Math.min(photo.height - 1, ya + 1), fy = y - ya;
    for (let u = 0; u < cote; u++) {
      const x = Math.min(photo.width - 1, Math.max(0, x0 + ((u + 0.5) * l) / cote - 0.5));
      const xa = Math.floor(x), xb = Math.min(photo.width - 1, xa + 1), fx = x - xa;
      const a = 4 * (ya * photo.width + xa), b = 4 * (ya * photo.width + xb), c = 4 * (yb * photo.width + xa), d = 4 * (yb * photo.width + xb);
      const o = 4 * (v * cote + u);
      for (let k = 0; k < 3; k++) out[o + k] = (photo.data[a + k] * (1 - fx) + photo.data[b + k] * fx) * (1 - fy) + (photo.data[c + k] * (1 - fx) + photo.data[d + k] * fx) * fy;
      out[o + 3] = 255;
    }
  }
  return { data: out, width: cote, height: cote };
}

/** Flou régulier (moyenne sur un carré de côté 2r + 1, appliquée deux fois). */
function flou(src: Float32Array, l: number, h: number, r: number): Float32Array {
  let a = src;
  for (let passe = 0; passe < 2; passe++) {
    const t = new Float32Array(l * h), b = new Float32Array(l * h);
    for (let v = 0; v < h; v++) {
      let s = 0, n = 0;
      for (let u = -r; u < l; u++) {
        if (u + r < l) { s += a[v * l + u + r]; n++; }
        if (u - r - 1 >= 0) { s -= a[v * l + u - r - 1]; n--; }
        if (u >= 0) t[v * l + u] = s / n;
      }
    }
    for (let u = 0; u < l; u++) {
      let s = 0, n = 0;
      for (let v = -r; v < h; v++) {
        if (v + r < h) { s += t[(v + r) * l + u]; n++; }
        if (v - r - 1 >= 0) { s -= t[(v - r - 1) * l + u]; n--; }
        if (v >= 0) b[v * l + u] = s / n;
      }
    }
    a = b;
  }
  return a;
}

/**
 * Flou qui ne traverse pas les contours : `valeurs` est lissé entre points de profondeur `guide`
 * voisine seulement (8 tranches de profondeur, floutées séparément puis relues entre deux tranches).
 * Sans cela, l'écart entre un objet et le ciel derrière lui bave en halo autour de l'objet.
 */
function flouParTranches(valeurs: Float32Array, guide: Float32Array, l: number, h: number, r: number): Float32Array {
  const K = 8, n = l * h;
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < n; i++) { if (guide[i] < mn) mn = guide[i]; if (guide[i] > mx) mx = guide[i]; }
  const pas = (mx - mn) / (K - 1) || 1;
  const sv: Float32Array[] = [], sp: Float32Array[] = [];
  for (let k = 0; k < K; k++) {
    const a = new Float32Array(n), b = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const w = 1 - Math.abs((guide[i] - mn) / pas - k);
      if (w > 0) { a[i] = w * valeurs[i]; b[i] = w; }
    }
    sv.push(flou(a, l, h, r)); sp.push(flou(b, l, h, r));
  }
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (guide[i] - mn) / pas, k0 = Math.min(K - 2, Math.floor(x)), f = x - k0;
    const v = sv[k0][i] * (1 - f) + sv[k0 + 1][i] * f, p = sp[k0][i] * (1 - f) + sp[k0 + 1][i] * f;
    out[i] = p > 1e-6 ? v / p : valeurs[i];
  }
  return out;
}

/** Places des morceaux : une grille de `n` × `n` morceaux qui se recouvrent d'un tiers environ. */
export function morceaux(largeur: number, hauteur: number, n: number): { x: number; y: number; l: number; h: number }[] {
  const part = 1 / (n - (n - 1) * 0.3);
  const l = Math.round(largeur * part), h = Math.round(hauteur * part);
  const out: { x: number; y: number; l: number; h: number }[] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    out.push({ x: n > 1 ? Math.round(((largeur - l) * i) / (n - 1)) : 0, y: n > 1 ? Math.round(((hauteur - h) * j) / (n - 1)) : 0, l, h });
  }
  return out;
}

/**
 * Carte de profondeur à la taille de la photo, affinée morceau par morceau.
 * `globale` : la carte d'ensemble (carrée, `cote` points de côté) ; `inferer` : l'IA de profondeur.
 */
export async function profondeurFine(
  photo: ImageRgba, globale: Float32Array, cote: number, n: number,
  inferer: (carre: ImageRgba) => Promise<Float32Array>, avancement?: (fait: number, total: number) => void,
): Promise<CarteProfondeur> {
  const { width: L, height: H } = photo;
  const G = reechantillonner({ data: globale, width: cote, height: cote }, L, H);
  const somme = new Float32Array(L * H), poids = new Float32Array(L * H);
  const liste = morceaux(L, H, n);
  let fait = 0;
  for (const m of liste) {
    const brut = await inferer(extraire(photo, m.x, m.y, m.l, m.h, cote));
    avancement?.(++fait, liste.length);
    const T = reechantillonner({ data: brut, width: cote, height: cote }, m.l, m.h);
    // Chaque passage a sa propre échelle : on cale le morceau sur la vue d'ensemble (a × T + b).
    let st = 0, sg = 0, stt = 0, stg = 0;
    const N = m.l * m.h;
    for (let v = 0; v < m.h; v++) for (let u = 0; u < m.l; u++) {
      const t = T[v * m.l + u], g = G[(m.y + v) * L + m.x + u];
      st += t; sg += g; stt += t * t; stg += t * g;
    }
    const det = N * stt - st * st;
    if (det <= 1e-9) continue;
    const a = (N * stg - st * sg) / det, b = (sg - a * st) / N;
    if (!(a > 0)) continue; // morceau incohérent avec l'ensemble : on s'en passe
    // Finesse du morceau + allure de l'ensemble : T' + flou(G − T').
    const ecart = new Float32Array(N);
    for (let v = 0; v < m.h; v++) for (let u = 0; u < m.l; u++) ecart[v * m.l + u] = G[(m.y + v) * L + m.x + u] - (a * T[v * m.l + u] + b);
    const cale = new Float32Array(N);
    for (let k = 0; k < N; k++) cale[k] = a * T[k] + b;
    const lisse = flouParTranches(ecart, cale, m.l, m.h, Math.max(2, Math.round(Math.min(m.l, m.h) / 16)));
    for (let v = 0; v < m.h; v++) {
      const wy = Math.sin((Math.PI * (v + 0.5)) / m.h) ** 2 + 0.002;
      for (let u = 0; u < m.l; u++) {
        const w = wy * (Math.sin((Math.PI * (u + 0.5)) / m.l) ** 2 + 0.002);
        const i = (m.y + v) * L + m.x + u, k = v * m.l + u;
        somme[i] += w * (a * T[k] + b + lisse[k]); poids[i] += w;
      }
    }
  }
  const out = new Float32Array(L * H);
  for (let i = 0; i < L * H; i++) out[i] = G[i] <= 0 ? 0 : poids[i] > 0 ? Math.max(0, somme[i] / poids[i]) : G[i]; // ciel de la vue d'ensemble : il reste ciel
  return { data: out, width: L, height: H };
}
