// À retenir : boutons dont le texte sort, rangées collées (même vérification que Solfège, tests/debords.cjs),
// sur les écrans Nouveau (choix, prêt, fiche, exercice, point) et Historique, de 320 px à l'ordinateur.
// Usage : serveur « npx vite --port 5199 » lancé, puis « node tests/aretenir/debords.cjs » (ZOOM=1.15 possible).
const { chromium } = require('playwright');
const path = require('path');
const { verifier } = require('../debords.cjs');
const ZOOM = Number(process.env.ZOOM || 1);
const LARGEURS = [320, 360, 375, 390, 430, 768, 1200];
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
  await page.goto('http://localhost:5199/?app=aretenir&demo');
  if (ZOOM !== 1) await page.addStyleTag({ content: `:root{font-size:${16 * ZOOM}px !important}` });
  const passe = async (ecran) => {
    const res = {};
    for (const l of LARGEURS) { await page.setViewportSize({ width: l, height: 900 }); await page.waitForTimeout(150); res[l] = await page.evaluate(verifier); }
    return [ecran, res];
  };
  await page.waitForSelector('text=Nouveau document');
  const resultats = [await passe('Nouveau (choix)')];
  await page.setInputFiles('.depot input[type=file]', path.join(__dirname, 'geo-cours.jpg'));
  await page.getByRole('button', { name: 'Garder ce nom' }).click({ timeout: 180000 });
  resultats.push(await passe('Document prêt'));
  await page.getByRole('button', { name: 'Extraire les points à retenir' }).click();
  await page.waitForSelector('.fiche .point', { timeout: 180000 });
  resultats.push(await passe('Fiche du cours'));
  await page.getByRole('button', { name: 'Ajouter un exercice' }).click();
  resultats.push(await passe('Ajouter un exercice'));
  await page.setInputFiles('.depot input[type=file]', path.join(__dirname, 'geo-exercice.jpg'));
  await page.waitForSelector('.question', { timeout: 180000 });
  resultats.push(await passe('Exercice'));
  await page.getByRole('button', { name: 'Corriger les points' }).first().click();
  resultats.push(await passe('Exercice (correction)'));
  await page.getByRole('button', { name: 'Annuler' }).click();
  await page.locator('.question .point-bouton').first().click();
  resultats.push(await passe('Un point'));
  await page.getByRole('tab', { name: 'Historique' }).click();
  await page.waitForSelector('article.chanson');
  resultats.push(await passe('Historique'));
  await page.locator('article.chanson').nth(1).getByRole('button', { name: /^Voir Fiche du cours/ }).click();
  await page.waitForSelector('.fenetre .point');
  await page.locator('.fenetre button.point', { hasText: 'Exercice 1' }).click();
  await page.getByRole('button', { name: 'Voir la réponse' }).last().click();
  resultats.push(await passe('Exercice d’exemple (fenêtre)'));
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
