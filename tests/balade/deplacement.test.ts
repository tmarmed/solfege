// Balade : détection des pas et déplacement (sans navigateur).
// Usage : npx tsx tests/balade/deplacement.test.ts

import { Deplacement, DetecteurPas, limitesPour, lireJoystick } from '../../src/balade/deplacement';

let echecs = 0;
const verifier = (ok: boolean, texte: string) => { console.log(`${ok ? 'ok ' : 'ÉCHEC'} — ${texte}`); if (!ok) echecs++; };

// Marche simulée : 1,8 pas par seconde pendant 10 s, avec du bruit ; puis 5 s immobile (téléphone tenu).
function marche(cadence: number, duree: number, amplitude: number, bruit: number): number {
  const d = new DetecteurPas();
  let pas = 0;
  let graine = 7;
  const alea = () => ((graine = (graine * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  for (let t = 0; t < duree; t += 1 / 60) {
    const phase = (t * cadence) % 1;
    const pic = Math.exp(-((phase - 0.15) ** 2) / 0.004) * amplitude;
    if (d.mesure(9.81 + pic + bruit * alea(), t)) pas++;
  }
  return pas;
}
const p1 = marche(1.8, 10, 3.5, 0.4);
verifier(Math.abs(p1 - 18) <= 1, `marche normale : ${p1} pas comptés pour 18`);
const p2 = marche(2.6, 10, 4, 0.5);
verifier(Math.abs(p2 - 26) <= 2, `marche rapide : ${p2} pas comptés pour 26`);
const p3 = marche(1.8, 10, 0, 0.35);
verifier(p3 === 0, `téléphone tenu sans marcher : ${p3} pas`);

// Limites : un lieu dégagé (obstacles à 18 m, comme la tour Eiffel) laisse marcher ~10 pas ; un gros plan, très peu.
const degage = limitesPour(5.5, 18), grosPlan = limitesPour(1.3, 1.3), ancien = limitesPour(1.3);
verifier(degage.avant === 3.5 && degage.cote === 1 && degage.arriere === 0.6, `lieu dégagé : ${JSON.stringify(degage)}`);
verifier(grosPlan.avant < 0.7 && grosPlan.cote <= 0.3, `gros plan : ${JSON.stringify(grosPlan)}`);
verifier(Math.abs(ancien.avant - 0.975) < 1e-9, 'lieu fait avant cette version : mêmes limites qu’avant');

// Déplacement : 4 pas vers la photo → environ 4 × 35 cm vers l'avant (z négatif), sans dépasser la limite.
const dep = new Deplacement(degage);
for (let i = 0; i < 4; i++) { dep.pas(0); for (let k = 0; k < 33; k++) dep.avancer(1 / 60, 0, { x: 0, y: 0 }); }
for (let k = 0; k < 120; k++) dep.avancer(1 / 60, 0, { x: 0, y: 0 });
verifier(Math.abs(dep.z + 1.4) < 0.03 && Math.abs(dep.x) < 1e-6, `4 pas en avant : z = ${dep.z.toFixed(2)} m`);
for (let i = 0; i < 10; i++) { dep.pas(0); for (let k = 0; k < 40; k++) dep.avancer(1 / 60, 0, { x: 0, y: 0 }); }
verifier(Math.abs(dep.z + 3.5) < 1e-6 && dep.auBord, `on s'arrête au bord (z = ${dep.z.toFixed(3)} m)`);

// Joystick : à droite en regardant vers la photo → x augmente ; en regardant à droite (cap −90°), « avant » → x augmente.
const j = new Deplacement(limitesPour(1.3));
for (let k = 0; k < 30; k++) j.avancer(1 / 60, 0, { x: 1, y: 0 });
verifier(j.x > 0.2 && Math.abs(j.z) < 1e-6, `joystick à droite : x = ${j.x.toFixed(2)} m`);
j.recentrer();
for (let k = 0; k < 30; k++) j.avancer(1 / 60, -Math.PI / 2, { x: 0, y: 1 });
verifier(j.x > 0.2 && Math.abs(j.z) < 1e-6, `regard à droite + joystick avant : x = ${j.x.toFixed(2)} m`);
const r = lireJoystick(30, -40, 50);
verifier(Math.abs(r.x - 0.6) < 1e-6 && Math.abs(r.y - 0.8) < 1e-6, 'joystick : doigt en haut à droite');
verifier(lireJoystick(2, 2, 50).x === 0, 'joystick : petite zone morte au centre');

if (echecs) { console.error(`${echecs} échec(s)`); process.exit(1); }
console.log('Déplacement : tout est bon');
