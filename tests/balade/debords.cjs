// Balade : boutons dont le texte sort, rangées collées (même vérification que Solfège, tests/debords.cjs),
// sur les écrans Nouveau (choix, prêt, fiche) et Historique, de 320 px à l'ordinateur.
// Usage : serveur « npx vite --port 5199 » lancé, puis « node tests/balade/debords.cjs » (ZOOM=1.15 possible).
const { chromium } = require('playwright');
const path = require('path');
const { verifier } = require('../debords.cjs');
const ZOOM = Number(process.env.ZOOM || 1);
const LARGEURS = [320, 360, 375, 390, 430, 768, 1200];
(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
  await page.goto('http://localhost:5199/?app=balade&demo');
  if (ZOOM !== 1) await page.addStyleTag({ content: `:root{font-size:${16 * ZOOM}px !important}` });
  const passe = async (ecran) => {
    const res = {};
    for (const l of LARGEURS) { await page.setViewportSize({ width: l, height: 900 }); await page.waitForTimeout(150); res[l] = await page.evaluate(verifier); }
    return [ecran, res];
  };
  const resultats = [await passe('Nouveau (choix)')];
  await page.setInputFiles('.depot input[type=file]', path.join(__dirname, 'coffee.jpg'));
  await page.getByRole('button', { name: 'Garder ce nom' }).click();
  resultats.push(await passe('Photo prête'));
  await page.getByRole('button', { name: 'Créer le lieu en 3D' }).click();
  await page.waitForSelector('.bouton-explorer', { timeout: 300000 });
  resultats.push(await passe('Fiche du lieu'));
  await page.getByRole('tab', { name: 'Historique' }).click();
  await page.waitForSelector('article.chanson');
  resultats.push(await passe('Historique'));
  let probleme = 0;
  for (const [ecran, res] of resultats) {
    for (const [l, liste] of Object.entries(res)) {
      if (liste.length) { probleme++; console.log(`${ecran} — ${l} px :`, liste.join(' ; ')); }
    }
  }
  console.log(probleme ? `${probleme} problème(s)` : 'rien');
  await browser.close();
  process.exit(probleme ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
