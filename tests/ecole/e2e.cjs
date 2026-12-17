// École, de bout en bout dans Chromium, en mode démo (serveur lancé avant : npx vite --port 5199).
// Suivi (exemples, filtres, spécialités, recherche par type) → résultat → modifier une seule partie
// (demande à l'IA, « Version 2 sur 2 ») → saisie libre → cours créé. Débordements vérifiés à chaque écran.
// Captures dans tests/out/ecole/. Usage : node tests/ecole/e2e.cjs [largeur]   (ZOOM=1.15 : texte agrandi)
const { chromium } = require('playwright');
const path = require('path');
const { verifier: debords } = require('../debords.cjs');
(async () => {
  const largeur = Number(process.argv[2] || 390);
  const out = path.join(__dirname, '..', 'out', 'ecole');
  require('fs').mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: largeur, height: 844 }, deviceScaleFactor: 1 });
  if (process.env.ZOOM) await page.addInitScript((z) => { document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${16 * z}px`; }); }, Number(process.env.ZOOM));
  const erreurs = [];
  page.on('console', (m) => { if (m.type() === 'error') erreurs.push(m.text()); });
  page.on('pageerror', (e) => erreurs.push(e.message));
  const verifier = (ok, texte) => { console.log(ok ? 'ok  —' : 'ÉCHEC —', texte); if (!ok) erreurs.push(texte); };
  const ecran = async (nom) => {
    await page.screenshot({ path: path.join(out, `${nom}-${largeur}.png`), fullPage: true });
    const d = await page.evaluate(debords);
    const large = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    verifier(d.length === 0 && !large, `${nom} : rien ne déborde${d.length ? ' — ' + d.join(' ; ') : ''}${large ? ' — la page est plus large que l’écran' : ''}`);
  };

  await page.goto(process.env.ADRESSE || 'http://localhost:5199/?app=ecole&demo');
  await page.waitForSelector('text=Nouveau cours');
  verifier(await page.locator('#source-lien').count() === 1 && await page.locator('#source-saisie').count() === 1, 'zone commune : importer | photo, lien, saisie libre');
  await ecran('1-nouveau');

  // Suivi : exemples, filtres, spécialités
  await page.getByRole('tab', { name: 'Suivi' }).click();
  await page.waitForSelector('.carte-suivi');
  verifier(await page.locator('.carte-suivi').count() === 3, 'trois cours d’exemple');
  await ecran('2-suivi');
  await page.getByRole('button', { name: 'Finalisé', exact: true }).click();
  verifier(await page.locator('.carte-suivi').count() === 1, 'filtre « Finalisé » : un cours');
  await page.getByRole('button', { name: 'Tous', exact: true }).click();
  await page.getByRole('button', { name: 'Mathématiques', exact: true }).click();
  verifier(await page.locator('.carte-suivi').count() === 1, 'puce « Mathématiques » : un cours');
  await page.getByRole('button', { name: 'Toutes spécialités' }).click();

  // Recherche : cocher « Formule »
  await page.getByRole('button', { name: '🔍 Chercher' }).click();
  await page.getByLabel('Formule').check();
  await page.waitForSelector('text=/\\d+ résultats/');
  const n = Number((await page.getByRole('status').filter({ hasText: 'résultat' }).innerText()).match(/\d+/)[0]);
  verifier(n === 11, `recherche « Formule » dans tous les cours : ${n} résultats`);
  verifier(await page.locator('.resultat-ecole .type-ecole').evaluateAll((l) => l.every((x) => x.textContent === 'Formule')), 'seulement des formules');
  await ecran('3-recherche');
  await page.getByRole('button', { name: '🔍 Chercher' }).click();

  // Le rond ouvre le résultat (lecture)
  await page.getByRole('button', { name: 'Voir le résultat de « Exemple 1 — Mécanique du point »' }).click();
  await page.waitForSelector('.fenetre .bloc-ecole');
  verifier(await page.locator('.fenetre [role=tab][aria-selected=true], .fenetre [aria-pressed=true]').first().innerText().then((t) => t.includes('Résultat')), 'ouvert sur « Résultat »');
  const statut = page.locator('.fenetre .statut-ecole').nth(1);
  const avant = await statut.innerText();
  await statut.click();
  verifier((await statut.innerText()) !== avant, `avancement d’une sous-partie : ${avant} → ${await statut.innerText()}`);
  await ecran('4-resultat');
  await page.getByRole('button', { name: 'Fermer' }).click();

  // « Modifier » ouvre directement la modification ; une seule partie, avec sa demande à l'IA
  await page.getByRole('button', { name: 'Modifier « Exemple 1 — Mécanique du point »' }).click();
  await page.waitForSelector('.fenetre .bloc-ecole-edition');
  await ecran('5-modifier');
  await page.getByRole('button', { name: 'Modifier « Énergie »' }).click();
  await page.waitForSelector('.feuille-bas');
  verifier(await page.locator('.feuille-bas .navette, .feuille-bas [aria-label^="Versions de"]').count() > 0, 'versions dans la feuille de la partie');
  await page.locator('.feuille-bas textarea').first().fill('ajoute les unités');
  await page.locator('.feuille-bas').getByRole('button', { name: 'Régénérer' }).click();
  await page.waitForSelector('.feuille-bas >> text=Version 2 sur 2');
  verifier(true, 'Version 2 sur 2 après la demande');
  await ecran('6-partie');
  await page.locator('.feuille-bas').getByRole('button', { name: 'Supprimer cette version' }).click();
  await page.getByRole('button', { name: 'Supprimer la version' }).click();
  await page.waitForSelector('.feuille-bas >> text=Version 1 sur 1');
  verifier(true, 'version supprimée après confirmation');
  await page.locator('.feuille-bas').getByRole('button', { name: 'Fermer' }).click();
  await page.locator('.fenetre-entete').getByRole('button', { name: 'Fermer' }).click();

  // Saisie libre → cours créé et affiché
  await page.getByRole('tab', { name: 'Nouveau' }).click();
  await page.fill('#source-saisie', 'la Révolution française');
  await page.getByRole('button', { name: 'Envoyer à l’IA' }).click();
  await page.waitForSelector('text=Le cours est découpé', { timeout: 20000 });
  verifier(await page.locator('.fiche-ecole-titre').innerText() === 'La Révolution française', 'titre repris de la saisie libre');
  await ecran('7-cree');
  await page.getByRole('tab', { name: 'Suivi' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.carte-suivi').length === 4);
  verifier(true, 'le nouveau cours est dans le Suivi');

  await browser.close();
  if (erreurs.length) { console.error('Erreurs :\n' + erreurs.join('\n')); process.exit(1); }
  console.log(`École (${largeur}px) : tout est bon`);
})().catch((e) => { console.error(e); process.exit(1); });
