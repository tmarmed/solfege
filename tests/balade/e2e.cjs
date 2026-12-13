// Balade, de bout en bout dans Chromium (serveur lancé avant : npx vite --port 5199).
// Photo → lieu en 3D → visite (joystick, clavier) → Historique. Captures dans tests/out/balade/.
// Usage : node tests/balade/e2e.cjs [photo] [largeur]   (ADRESSE=… : un autre site, ex. dist-artefact servi en local)
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const photo = process.argv[2] || path.join(__dirname, 'building.jpg');
  const largeur = Number(process.argv[3] || 390);
  const out = path.join(__dirname, '..', 'out', 'balade');
  require('fs').mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  const page = await browser.newPage({ viewport: { width: largeur, height: 844 }, deviceScaleFactor: 1 });
  const erreurs = [];
  page.on('console', (m) => { if (m.type() === 'error') { erreurs.push(m.text()); console.log('console:', m.text().slice(0, 300)); } });
  page.on('pageerror', (e) => { erreurs.push(e.message); console.log('pageerror:', e.message); });
  await page.goto(process.env.ADRESSE || 'http://localhost:5199/?app=balade&demo');
  await page.waitForSelector('text=Nouveau lieu');
  await page.screenshot({ path: path.join(out, `1-choix-${largeur}.png`) });
  await page.setInputFiles('.depot input[type=file]', photo);
  await page.screenshot({ path: path.join(out, `2-nom-${largeur}.png`) });
  await page.getByRole('button', { name: 'Garder ce nom' }).click();
  await page.screenshot({ path: path.join(out, `3-pret-${largeur}.png`), fullPage: true });
  const t0 = Date.now();
  await page.getByRole('button', { name: 'Créer le lieu en 3D' }).click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(out, `4-creation-${largeur}.png`) });
  await page.waitForSelector('.bouton-explorer, .message-erreur', { timeout: 600000 });
  console.log('création :', ((Date.now() - t0) / 1000).toFixed(1), 's');
  const err = await page.locator('.message-erreur').allInnerTexts();
  if (err.length) console.log('ERREUR', err);
  await page.screenshot({ path: path.join(out, `5-fiche-${largeur}.png`), fullPage: true });
  console.log(await page.locator('.infos-texte').first().innerText().catch(() => ''));

  // Visite
  await page.click('.bouton-explorer');
  await page.waitForSelector('.visite-toile', { timeout: 120000 });
  await page.waitForTimeout(4000);
  await page.screenshot({ path: path.join(out, `6-visite-${largeur}.png`) });
  await page.getByRole('button', { name: 'Compris' }).click().catch(() => {});
  // Joystick : vers la droite pendant 0,8 s
  const j = await page.locator('.visite-joystick').boundingBox();
  await page.mouse.move(j.x + j.width / 2, j.y + j.height / 2);
  await page.mouse.down();
  await page.mouse.move(j.x + j.width, j.y + j.height / 2, { steps: 4 });
  await page.waitForTimeout(800);
  await page.mouse.up();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(out, `7-visite-droite-${largeur}.png`) });
  // Avancer au clavier
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(1500);
  await page.keyboard.up('ArrowUp');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(out, `8-visite-avant-${largeur}.png`) });
  // Regarder à gauche en glissant
  const t = await page.locator('.visite-toile').boundingBox();
  await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2);
  await page.mouse.down();
  await page.mouse.move(t.x + t.width / 2 + 120, t.y + t.height / 2 + 30, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(out, `9-visite-regard-${largeur}.png`) });
  await page.getByRole('button', { name: 'Fermer' }).click();

  await page.getByRole('tab', { name: 'Historique' }).click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(out, `10-historique-${largeur}.png`), fullPage: true });
  // Rouvrir depuis l'Historique (lecture du fichier .spz enregistré)
  await page.locator('#panneau-historique .lieu-apercu-bouton').first().click();
  await page.waitForSelector('.visite-toile', { timeout: 120000 });
  await page.waitForTimeout(4000);
  await page.screenshot({ path: path.join(out, `11-visite-historique-${largeur}.png`) });
  console.log(erreurs.length ? `${erreurs.length} erreur(s) dans la console` : 'aucune erreur dans la console');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
