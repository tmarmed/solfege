// Essai de bout en bout dans Chromium : node tests/e2e.cjs <nom du corpus> [mode] [largeur]
// GPU=1 : force WebGPU (rendu logiciel, très lent) ; FICHIER=chemin : un autre fichier audio.
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const name = process.argv[2] || '02_piano_deux_mains';
  const mode = process.argv[3] || 'solo';
  const width = Number(process.argv[4] || 1280);
  const out = process.env.OUT || path.join(__dirname, 'out');
  const browser = await chromium.launch(process.env.GPU ? { args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--enable-unsafe-swiftshader'] } : {});
  const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
  page.on('console', (m) => { if (m.type() === 'error' || m.text().includes('Solfège')) console.log('console:', m.text().slice(0, 300)); });
  page.on('pageerror', (e) => console.log('pageerror:', e.message));
  await page.goto('http://localhost:5199/?app=solfege&demo');
  await page.setInputFiles('input[type=file]', process.env.FICHIER || path.join(__dirname, 'corpus', `${name}.ogg`));
  // Fenêtre « Nom du morceau » : on garde le nom proposé.
  await page.getByRole('button', { name: 'Garder ce nom' }).click();
  await page.selectOption('label:has-text("Type de morceau") select', mode);
  const t0 = Date.now();
  await page.click('text=Analyser et écrire les partitions');
  const suivi = setInterval(async () => { try { console.log(((Date.now() - t0) / 1000).toFixed(0) + ' s', (await page.locator('.etape').first().innerText()).trim()); } catch { /* fini */ } }, 30000);
  await page.waitForSelector('.partition svg, .message-erreur', { timeout: 1500000 }).finally(() => clearInterval(suivi));
  await page.waitForSelector('text=Partitions enregistrées', { timeout: 300000 }).catch(() => console.log('pas de confirmation d’enregistrement'));
  console.log('durée', ((Date.now() - t0) / 1000).toFixed(1), 's');
  console.log(await page.locator('.infos-texte').first().innerText());
  const err = await page.locator('.message-erreur').allInnerTexts();
  if (err.length) console.log('ERREUR', err);
  await page.screenshot({ path: path.join(out, `e2e-${name}-${width}.png`), fullPage: true });
  await page.click('text=Historique');
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(out, `e2e-${name}-${width}-hist.png`), fullPage: true });
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
