// À retenir, de bout en bout dans Chromium (serveur lancé avant : npx vite --port 5199).
// Exemples de l'Historique → photo d'un cours → fiche → photo d'un exercice → questions reliées.
// Captures dans tests/out/aretenir/. Usage : node tests/aretenir/e2e.cjs [maths|geo] [largeur]
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const matiere = process.argv[2] || 'maths';
  const largeur = Number(process.argv[3] || 390);
  const out = path.join(__dirname, '..', 'out', 'aretenir');
  require('fs').mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: largeur, height: 844 }, deviceScaleFactor: 1 });
  const erreurs = [];
  page.on('console', (m) => { if (m.type() === 'error') { erreurs.push(m.text()); console.log('console:', m.text().slice(0, 300)); } });
  page.on('pageerror', (e) => { erreurs.push(e.message); console.log('pageerror:', e.message); });
  const photo = (n) => path.join(out, `${matiere}-${n}-${largeur}.png`);
  const verifier = (ok, texte) => { console.log(ok ? 'ok  —' : 'ÉCHEC —', texte); if (!ok) erreurs.push(texte); };

  await page.goto(process.env.ADRESSE || 'http://localhost:5199/?app=aretenir&demo');
  await page.waitForSelector('text=Nouveau document');
  await page.screenshot({ path: photo('1-choix') });

  // Exemples de l'Historique : fiche, exercice, réponse cachée puis montrée, point
  await page.getByRole('tab', { name: 'Historique' }).click();
  await page.waitForSelector('article.chanson');
  await page.screenshot({ path: photo('2-historique'), fullPage: true });
  verifier(await page.locator('article.chanson').count() >= 2, 'deux exemples dans l’Historique');
  await page.locator('article.chanson').first().getByRole('button', { name: /^Voir Fiche du cours/ }).click();
  await page.waitForSelector('.fenetre .point');
  await page.screenshot({ path: photo('3-fiche-exemple'), fullPage: true });
  await page.locator('.fenetre button.point', { hasText: 'Exercice 1' }).click();
  await page.waitForSelector('.fenetre .question');
  verifier(await page.locator('.question-reponse').count() === 0, 'réponses cachées au départ');
  await page.getByRole('button', { name: 'Voir la réponse' }).last().click();
  verifier(await page.locator('.question-reponse').count() === 1, 'une réponse montrée à la demande');
  await page.screenshot({ path: photo('4-exercice-exemple'), fullPage: true });
  await page.locator('.question .point-bouton').first().click();
  await page.waitForSelector('text=Où il sert');
  await page.screenshot({ path: photo('5-point-exemple'), fullPage: true });
  await page.getByRole('button', { name: 'Fermer' }).click();

  // Photo d'un cours
  await page.getByRole('tab', { name: 'Nouveau' }).click();
  let t0 = Date.now();
  await page.setInputFiles('.depot input[type=file]', path.join(__dirname, `${matiere}-cours.jpg`));
  await page.waitForSelector('text=Nom du cours', { timeout: 180000 });
  console.log('lecture du cours :', ((Date.now() - t0) / 1000).toFixed(1), 's');
  await page.screenshot({ path: photo('6-nom') });
  await page.getByRole('button', { name: 'Garder ce nom' }).click();
  await page.screenshot({ path: photo('7-pret'), fullPage: true });
  console.log('prêt :', (await page.locator('.nom-ligne').allInnerTexts()).join(' | ').replace(/\n/g, ' '));
  await page.getByRole('button', { name: 'Extraire les points à retenir' }).click();
  await page.waitForSelector('.fiche .point, .erreur-bloc', { timeout: 180000 });
  await page.screenshot({ path: photo('8-fiche'), fullPage: true });
  verifier(await page.locator('.fiche button.point').count() === 5, 'cinq points à retenir sur la fiche');
  console.log(await page.locator('.infos-texte').first().innerText());

  // Photo d'un exercice
  await page.getByRole('button', { name: 'Ajouter un exercice' }).click();
  t0 = Date.now();
  await page.setInputFiles('.depot input[type=file]', path.join(__dirname, `${matiere}-exercice.jpg`));
  await page.waitForSelector('.question, .erreur-bloc', { timeout: 180000 });
  console.log('lecture de l’exercice :', ((Date.now() - t0) / 1000).toFixed(1), 's');
  await page.screenshot({ path: photo('9-exercice'), fullPage: true });
  const questions = await page.locator('.question').count();
  verifier(questions === (matiere === 'maths' ? 5 : 3), `${questions} questions trouvées`);
  for (const q of await page.locator('.question').all()) console.log('  ', (await q.locator('p').first().innerText()).slice(0, 60), '→', (await q.locator('.point-etiquette').allInnerTexts()).join(' + '));

  // Corriger une question à la main
  await page.locator('.question').first().getByRole('button', { name: 'Corriger les points' }).click();
  await page.screenshot({ path: photo('10-corriger'), fullPage: true });
  const cases = page.locator('.question').first().locator('input[type=checkbox]');
  for (let i = 0; i < await cases.count(); i++) await cases.nth(i).setChecked(i === 0);
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await page.waitForSelector('text=Points choisis par vous.');
  verifier(await page.locator('.question').first().locator('.point-etiquette').count() === 1, 'correction enregistrée');

  // Historique : le cours y est, avec son résumé ; après rechargement, la fiche se rouvre
  await page.getByRole('tab', { name: 'Historique' }).click();
  await page.waitForSelector('article.chanson');
  // Résultats dans l'Historique : un bouton par sortie (la fiche, chaque exercice), comme les partitions de Solfège
  const premiere = page.locator('article.chanson').first();
  verifier(await premiere.locator('.bouton-double-principal').count() === 2, 'Historique : boutons « Fiche du cours » et « Exercice 1 »');
  await premiere.getByRole('button', { name: /Voir Exercice 1/ }).click();
  await page.waitForSelector('.fenetre .question');
  verifier(true, 'le bouton « Exercice 1 » ouvre l’exercice');
  await page.getByRole('button', { name: 'Fermer' }).click();
  await premiere.getByRole('button', { name: /Voir Fiche du cours/ }).click();
  await page.waitForSelector('.fenetre .point');
  await page.getByRole('button', { name: 'Fermer' }).click();
  await page.screenshot({ path: photo('10b-historique-resultats'), fullPage: true });
  console.log('historique :', (await page.locator('article.chanson').first().innerText()).replace(/\n+/g, ' | ').slice(0, 200));
  await page.reload();
  await page.getByRole('tab', { name: 'Historique' }).click();
  await page.waitForSelector('article.chanson');
  await page.locator('article.chanson').first().getByRole('button', { name: /^Voir Fiche du cours/ }).click();
  await page.waitForSelector('.fenetre .point');
  verifier(await page.locator('.fenetre button.point').count() === 6, 'fiche rouverte après rechargement (5 points, 1 exercice)');
  await page.screenshot({ path: photo('11-fiche-historique'), fullPage: true });
  await page.getByRole('button', { name: 'Fermer' }).click();

  // Suppression définitive, avec confirmation
  await page.locator('article.chanson').first().getByRole('button', { name: 'Supprimer le cours' }).click();
  await page.screenshot({ path: photo('12-suppression') });
  await page.locator('.confirmation-boite').getByRole('button', { name: 'Supprimer le cours' }).click();
  await page.waitForFunction(() => document.querySelectorAll('article.chanson').length === 2);
  verifier(true, 'cours supprimé');

  console.log(erreurs.length ? `${erreurs.length} problème(s)` : 'tout est bon');
  await browser.close();
  process.exit(erreurs.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
