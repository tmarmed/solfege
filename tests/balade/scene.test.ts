// Balade : photo → lieu en 3D, vérifié sans navigateur (Node + onnxruntime-node).
// 1. le modèle de profondeur tourne ; 2. le lieu redonne la photo vu de l'endroit de la prise de vue ;
// 3. jusqu'aux limites de la marche, il reste peu de trous (fond prolongé derrière les objets, bords
//    prolongés, taches posées à plat sur le sol) ; 4. un lieu dégagé laisse avancer d'au moins 3 m.
// Images de contrôle dans tests/out/balade/ (vue d'origine, pas à droite, pas en avant).
// Usage : npx tsx tests/balade/scene.test.ts

import fs from 'node:fs';
import path from 'node:path';
import jpeg from 'jpeg-js';
import * as ort from 'onnxruntime-node';
import { limitesPour } from '../../src/balade/deplacement';
import { construireScene, tailleDeTravail } from '../../src/balade/scene';
import { profondeurFine } from '../../src/balade/tuiles';
import type { ImageRgba, SceneSplats } from '../../src/balade/scene';

const ici = path.dirname(new URL(import.meta.url).pathname);
const racine = path.join(ici, '..', '..');
const sortie = path.join(racine, 'tests/out/balade');
fs.mkdirSync(sortie, { recursive: true });

/** Redimensionnement bilinéaire (comme le dessin dans un canvas). */
function redim(src: ImageRgba, largeur: number, hauteur: number): ImageRgba {
  const out = new Uint8ClampedArray(largeur * hauteur * 4);
  for (let v = 0; v < hauteur; v++) for (let u = 0; u < largeur; u++) {
    const x = Math.min(src.width - 1, Math.max(0, ((u + 0.5) * src.width) / largeur - 0.5));
    const y = Math.min(src.height - 1, Math.max(0, ((v + 0.5) * src.height) / hauteur - 0.5));
    const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(src.width - 1, x0 + 1), y1 = Math.min(src.height - 1, y0 + 1);
    const fx = x - x0, fy = y - y0;
    for (let c = 0; c < 4; c++) {
      const p = (xx: number, yy: number) => src.data[4 * (yy * src.width + xx) + c];
      out[4 * (v * largeur + u) + c] = (p(x0, y0) * (1 - fx) + p(x1, y0) * fx) * (1 - fy) + (p(x0, y1) * (1 - fx) + p(x1, y1) * fx) * fy;
    }
  }
  return { data: out, width: largeur, height: hauteur };
}

/** Rendu simplifié (ellipses orientées comme les taches, la plus proche l'emporte) depuis une position de l'appareil. */
function rendu(s: SceneSplats, pos: [number, number, number]): { image: Uint8Array; trous: number } {
  const { largeur: L, hauteur: H, focalePx: f } = s.infos;
  const zbuf = new Float32Array(L * H).fill(Infinity);
  const img = new Uint8Array(L * H * 4);
  const proj = (x: number, y: number, zz: number): [number, number, number] => { const X = x - pos[0], Y = y - pos[1], Z = -(zz - pos[2]); return [(X / Z) * f + L / 2, (-Y / Z) * f + H / 2, Z]; };
  for (let i = 0; i < s.nombre; i++) {
    if (s.opacites[i] < 0.35) continue;
    const cx = s.centres[3 * i], cy = s.centres[3 * i + 1], cz = s.centres[3 * i + 2];
    const [u, v, z] = proj(cx, cy, cz);
    if (z <= 0.05) continue;
    const qx = s.rotations[4 * i], qy = s.rotations[4 * i + 1], qz = s.rotations[4 * i + 2], qw = s.rotations[4 * i + 3];
    const e1 = [1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy + qz * qw), 2 * (qx * qz - qy * qw)];
    const e2 = [2 * (qx * qy - qz * qw), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz + qx * qw)];
    const s1 = 1.6 * s.echelles[3 * i], s2 = 1.6 * s.echelles[3 * i + 1];
    const a = proj(cx + e1[0] * s1, cy + e1[1] * s1, cz + e1[2] * s1), b = proj(cx + e2[0] * s2, cy + e2[1] * s2, cz + e2[2] * s2);
    if (a[2] <= 0.05 || b[2] <= 0.05) continue;
    let ax = a[0] - u, ay = a[1] - v, bx = b[0] - u, by = b[1] - v;
    let det = ax * by - ay * bx;
    // au moins un demi-pixel d'épaisseur (comme le filtre d'un vrai rendu)
    if (Math.abs(det) < 0.25) { const la = Math.hypot(ax, ay) || 1; bx = -0.5 * ay / la; by = 0.5 * ax / la; if (la < 0.5) { ax = 0.5; ay = 0; bx = 0; by = 0.5; } det = ax * by - ay * bx; }
    const ru = Math.abs(ax) + Math.abs(bx), rv = Math.abs(ay) + Math.abs(by);
    if (ru > 200 || rv > 200) continue;
    for (let vv = Math.floor(v - rv); vv <= Math.ceil(v + rv); vv++) {
      if (vv < 0 || vv >= H) continue;
      for (let uu = Math.floor(u - ru); uu <= Math.ceil(u + ru); uu++) {
        if (uu < 0 || uu >= L) continue;
        const px = uu + 0.5 - u, py = vv + 0.5 - v;
        const c1 = (px * by - py * bx) / det, c2 = (ax * py - ay * px) / det;
        if (c1 * c1 + c2 * c2 > 1) continue;
        const j = vv * L + uu;
        if (z >= zbuf[j]) continue;
        zbuf[j] = z;
        img[4 * j] = s.couleurs[3 * i]; img[4 * j + 1] = s.couleurs[3 * i + 1]; img[4 * j + 2] = s.couleurs[3 * i + 2]; img[4 * j + 3] = 255;
      }
    }
  }
  let trous = 0;
  for (let j = 0; j < L * H; j++) if (zbuf[j] > 350) trous++; // rien, ou seulement le décor de secours (à 390 m)
  return { image: img, trous: trous / (L * H) };
}

function psnr(a: Uint8Array | Uint8ClampedArray, b: Uint8Array | Uint8ClampedArray): number {
  let se = 0, n = 0;
  for (let i = 0; i < a.length; i += 4) for (let c = 0; c < 3; c++) { se += (a[i + c] - b[i + c]) ** 2; n++; }
  return 10 * Math.log10((255 * 255) / (se / n));
}

const session = await ort.InferenceSession.create(fs.readFileSync(path.join(racine, 'public/models/profondeur.onnx')));
let echecs = 0;
const degages: number[] = [];
const verifier = (ok: boolean, texte: string) => { console.log(`${ok ? 'ok ' : 'ÉCHEC'} — ${texte}`); if (!ok) echecs++; };

for (const nom of ['eiffel', 'home', 'building', 'coffee', 'astronaut']) {
  const brut = jpeg.decode(fs.readFileSync(path.join(ici, `${nom}.jpg`)), { useTArray: true });
  const photo0: ImageRgba = { data: brut.data, width: brut.width, height: brut.height };
  const t = tailleDeTravail(photo0.width, photo0.height, 1024);
  const photo = redim(photo0, t.largeur, t.hauteur);
  const carre = redim(photo0, 518, 518);
  const n = 518 * 518;
  const inferer = async (c: ImageRgba) => {
    const x = new Float32Array(3 * n);
    const moy = [0.485, 0.456, 0.406], et = [0.229, 0.224, 0.225];
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) x[k * n + i] = (c.data[4 * i + k] / 255 - moy[k]) / et[k];
    const res = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, 518, 518]) });
    return new Float32Array(res[session.outputNames[0]].data as Float32Array);
  };
  const debut = Date.now();
  // comme l'application : vue d'ensemble, puis contours fins sur 4 morceaux
  const carte = await profondeurFine(photo, await inferer(carre), 518, 2, inferer);
  const t1 = Date.now();
  const scene = construireScene(photo, carte);
  const t2 = Date.now();
  console.log(`${nom} : ${photo.width}×${photo.height}, ${scene.nombre} taches (photo ${scene.infos.nombre.photo}, fond ${scene.infos.nombre.fond}, marge ${scene.infos.nombre.marge}), proche ${scene.infos.procheM.toFixed(2)} m, médiane ${scene.infos.medianeM.toFixed(2)} m — IA ${t1 - debut} ms, construction ${t2 - t1} ms`);

  // Vues aux limites de la marche (ce que la personne peut réellement voir de pire).
  const lim = limitesPour(scene.infos.procheM, scene.infos.obstacleM);
  if (nom === 'eiffel' || nom === 'building') degages.push(lim.avant);
  console.log(`   limites : ${lim.avant.toFixed(1)} m en avant, ${lim.cote.toFixed(1)} m sur les côtés, ${lim.arriere.toFixed(1)} m en arrière (échelle : ${scene.infos.echelle})`);
  const vues: [string, [number, number, number]][] = [['origine', [0, 0, 0]], ['droite', [lim.cote, 0, 0]], ['avant', [0, 0, -lim.avant]], ['arriere', [0, 0, lim.arriere]], ['gauche-avant', [-lim.cote, 0.05, -lim.avant]]];
  for (const [vue, pos] of vues) {
    const r = rendu(scene, pos);
    fs.writeFileSync(path.join(sortie, `${nom}-${vue}.jpg`), jpeg.encode({ data: r.image, width: photo.width, height: photo.height }, 88).data);
    if (vue === 'origine') {
      const p = psnr(r.image, photo.data);
      verifier(p > 24, `${nom} vu de l’origine redonne la photo (PSNR ${p.toFixed(1)} dB)`);
    } else {
      verifier(r.trous < 0.05, `${nom} vu « ${vue} » : ${(100 * r.trous).toFixed(2)} % de trous`);
    }
  }
}
// Un lieu dégagé, mesuré sur son sol, laisse marcher loin.
verifier(degages.every((d) => d >= 3), `lieux degages (tour Eiffel, immeuble) : on avance de ${degages.map((d) => d.toFixed(1)).join(' et ')} m`);
if (echecs) { console.error(`${echecs} échec(s)`); process.exit(1); }
console.log('Balade : tout est bon');
