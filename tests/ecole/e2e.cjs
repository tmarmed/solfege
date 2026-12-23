// École, de bout en bout dans Chromium, en mode démo (serveur lancé avant : npx vite --port 5199).
// Suivi par matière → recherche par type → une matière (cours + exercices) → série (points, réponse
// cachée, corriger les points) → « Où il sert » → modifier une seule partie (« Version 2 sur 2 ») →
// exercices importés et reliés au cours → saisie libre → cours créé. Débordements vérifiés à chaque écran.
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
  await page.waitForSelector('text=Nouveau document');
  verifier(await page.locator('#source-lien').count() === 1 && await page.locator('#source-saisie').count() === 1, 'zone commune : importer | photo, lien, saisie libre');
  await ecran('1-nouveau');

  // Suivi par matière : une carte par matière, filtre d'avancement
  await page.getByRole('tab', { name: 'Suivi' }).click();
  await page.waitForSelector('.carte-groupe');
  verifier(await page.locator('.carte-groupe').count() === 7, 'sept matières (Architecte IA, Forward Deployed Engineer, Histoire, Ingénieur IA, Mathématiques, Physique, Specification Driven Development)');
  verifier((await page.locator('.carte-groupe', { hasText: 'Physique' }).innerText()).includes('1 série d’exercices'), 'Physique : 1 cours et 1 série d’exercices');
  await ecran('2-matieres');
  await page.getByRole('button', { name: 'Finalisé', exact: true }).click();
  verifier(await page.locator('.carte-groupe').count() === 1, 'filtre « Finalisé » : une matière');
  await page.getByRole('button', { name: 'Tous', exact: true }).click();

  // Recherche : cocher « Formule », dans tous les cours
  await page.getByRole('button', { name: '🔍 Chercher' }).click();
  await page.getByLabel('Formule').check();
  await page.waitForSelector('text=/\\d+ résultats/');
  const n = Number((await page.getByRole('status').filter({ hasText: 'résultat' }).innerText()).match(/\d+/)[0]);
  verifier(n === 28, `recherche « Formule » dans tous les cours : ${n} résultats`);
  verifier(await page.locator('.resultat-ecole .type-ecole').evaluateAll((l) => l.every((x) => x.textContent === 'Formule')), 'seulement des formules');
  await ecran('3-recherche');
  await page.getByRole('button', { name: '🔍 Chercher' }).click();

  // Une matière : ses cours et ses séries d'exercices
  await page.locator('.carte-groupe', { hasText: 'Physique' }).click();
  await page.waitForSelector('.entete-groupe');
  verifier(await page.locator('.carte-suivi').count() === 2, 'Physique : deux documents');
  await page.getByRole('button', { name: 'Exercices', exact: true }).click();
  verifier(await page.locator('.carte-suivi').count() === 1, '« Exercices » : une série');
  await page.getByRole('button', { name: 'Tout', exact: true }).click();
  await ecran('4-matiere');

  // La série : d'abord les points du cours, la réponse cachée
  await page.getByRole('button', { name: 'Voir le résultat de « Exemple 4 — Mouvements »' }).click();
  await page.waitForSelector('.fenetre .question-ecole');
  verifier(await page.locator('.fenetre .question-ecole').count() === 4, 'quatre questions');
  verifier(await page.locator('.fenetre .reponse-ecole').count() === 0, 'réponses cachées au départ');
  verifier((await page.locator('.fenetre .question-ecole').nth(1).locator('.point-ecole').count()) === 2, 'question 2 : deux points du cours');
  await page.locator('.fenetre .question-ecole').nth(1).getByRole('button', { name: 'Voir la réponse' }).click();
  verifier(await page.locator('.fenetre .reponse-ecole').count() === 1, 'une réponse montrée à la demande');
  const st = page.locator('.fenetre .statut-ecole').nth(2);
  const avant = await st.innerText();
  await st.click();
  verifier((await st.innerText()) !== avant, `avancement d’une question : ${avant} → ${await st.innerText()}`);
  await ecran('5-serie');
  // Corriger les points : retirer un point
  await page.locator('.fenetre .question-ecole').nth(1).getByRole('button', { name: 'Corriger les points' }).click();
  await page.waitForSelector('.feuille-bas');
  await page.getByRole('button', { name: 'Retirer le point « Deuxième loi de Newton »' }).click();
  await ecran('6-corriger');
  await page.locator('.feuille-bas').getByRole('button', { name: 'Fermer' }).click();
  verifier((await page.locator('.fenetre .question-ecole').nth(1).locator('.point-ecole').count()) === 1, 'point retiré de la question');
  await page.locator('.fenetre-entete').getByRole('button', { name: 'Fermer' }).click();

  // Le cours : « Où il sert »
  await page.getByRole('button', { name: 'Voir le résultat de « Exemple 1 — Mécanique du point »' }).click();
  await page.waitForSelector('.fenetre summary:has-text("Où il sert")');
  verifier(await page.locator('.fenetre summary', { hasText: 'Où il sert' }).count() >= 3, 'les points utilisés montrent « Où il sert »');
  // « Retenu » sur un point, la fiche mémoire, le crayon discret « Modifier »
  const fen = page.locator('.fenetre');
  const totalPoints = await fen.locator('.bouton-retenu').count();
  await fen.locator('.bouton-retenu').first().click();
  verifier(await fen.locator('.bouton-retenu').first().getAttribute('aria-pressed') === 'true', 'un point marqué « Retenu »');
  verifier((await fen.locator('.retenus-ecole-compte').innerText()).includes(`1 sur ${totalPoints}`), `compteur : 1 sur ${totalPoints}`);
  verifier((await fen.locator('.retenus-partie').first().innerText()).startsWith('1/'), 'compte de la partie');
  await fen.getByRole('button', { name: '🗂️ Fiche mémoire' }).click();
  verifier(await fen.locator('.ligne-memoire').count() === totalPoints, `fiche mémoire : ${totalPoints} lignes`);
  await fen.getByRole('button', { name: 'À revoir', exact: true }).click();
  verifier(await fen.locator('.ligne-memoire').count() === totalPoints - 1, '« À revoir » : sans le point retenu');
  await fen.locator('.ligne-memoire-rond').first().click();
  verifier(await fen.locator('.ligne-memoire').count() === totalPoints - 2, 'coché dans la fiche : il quitte « À revoir »');
  await fen.getByRole('button', { name: 'Retenus', exact: true }).click();
  verifier(await fen.locator('.ligne-memoire').count() === 2, '« Retenus » : les deux points');
  await ecran('6b-fiche-memoire');
  await fen.getByRole('button', { name: '‹ Revenir au cours' }).click();
  verifier(await fen.locator('.bouton-retenu[aria-pressed="true"]').count() === 2, 'le même « Retenu » dans le cours');
  await ecran('6c-retenu');
  await fen.getByRole('button', { name: 'Modifier ce cours' }).click();
  await page.waitForSelector('.fenetre .bloc-ecole-edition');
  verifier(await fen.locator('.segments[aria-label="Affichage"]').count() === 0, '« Modifier » : un petit crayon, plus de gros boutons');
  await fen.getByRole('button', { name: 'Revenir au résultat' }).click();
  await page.waitForSelector('.fenetre .bouton-retenu');
  await page.locator('.fenetre-entete').getByRole('button', { name: 'Fermer' }).click();

  // « Modifier » ouvre directement la modification ; une seule partie, avec sa demande à l'IA
  await page.getByRole('button', { name: 'Modifier « Exemple 1 — Mécanique du point »' }).click();
  await page.waitForSelector('.fenetre .bloc-ecole-edition');
  await ecran('7-modifier');
  await page.getByRole('button', { name: 'Modifier « Énergie »' }).click();
  await page.waitForSelector('.feuille-bas');
  await page.locator('.feuille-bas textarea').first().fill('ajoute les unités');
  await page.locator('.feuille-bas').getByRole('button', { name: 'Régénérer' }).click();
  await page.waitForSelector('.feuille-bas >> text=Version 2 sur 2');
  verifier(true, 'Version 2 sur 2 après la demande');
  await ecran('8-partie');
  await page.locator('.feuille-bas').getByRole('button', { name: 'Supprimer cette version' }).click();
  await page.getByRole('button', { name: 'Supprimer la version' }).click();
  await page.waitForSelector('.feuille-bas >> text=Version 1 sur 1');
  verifier(true, 'version supprimée après confirmation');
  await page.locator('.feuille-bas').getByRole('button', { name: 'Fermer' }).click();
  await page.locator('.fenetre-entete').getByRole('button', { name: 'Fermer' }).click();

  // Nouveau : des exercices reconnus, « Changer », puis reliés au cours de la matière
  await page.getByRole('tab', { name: 'Nouveau' }).click();
  await page.setInputFiles('.depot input[type=file]', { name: 'Exercices énergie.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([255, 216, 255, 217]) });
  await page.waitForSelector('text=L’IA a reconnu');
  verifier(await page.locator('.reconnu', { hasText: 'Des exercices' }).count() === 1, 'reconnu : des exercices');
  await page.getByRole('button', { name: 'Changer : c’est un cours' }).click();
  verifier(await page.locator('.reconnu', { hasText: 'Un cours' }).count() === 1, '« Changer » : un cours');
  await page.getByRole('button', { name: 'Changer : ce sont des exercices' }).click();
  await ecran('9-pret');
  await page.getByRole('button', { name: 'Trouver les points de chaque question' }).click();
  await page.waitForSelector('text=Les exercices sont prêts', { timeout: 20000 });
  verifier(await page.locator('.question-ecole .point-ecole').count() >= 4, 'questions reliées aux points du cours');
  await ecran('10-exercices-crees');

  // Saisie libre → cours créé et affiché
  await page.getByRole('button', { name: 'Nouveau document' }).click();
  await page.fill('#source-saisie', 'la Révolution française');
  await page.getByRole('button', { name: 'Envoyer à l’IA' }).click();
  await page.waitForSelector('text=L’IA a reconnu');
  await page.getByRole('button', { name: 'Découper le cours avec l’IA' }).click();
  await page.waitForSelector('text=Le cours est découpé', { timeout: 20000 });
  verifier(await page.locator('.fiche-ecole-titre').innerText() === 'La Révolution française', 'titre repris de la saisie libre');
  await ecran('11-cours-cree');
  await page.getByRole('tab', { name: 'Suivi' }).click();
  // Le Suivi est resté sur la matière ouverte (Physique).
  verifier(await page.locator('.entete-groupe', { hasText: 'Physique' }).isVisible(), 'le Suivi garde la matière ouverte');
  await page.waitForFunction(() => document.querySelectorAll('.carte-suivi').length === 3);
  verifier(true, 'la nouvelle série est dans Physique');

  await browser.close();
  if (erreurs.length) { console.error('Erreurs :\n' + erreurs.join('\n')); process.exit(1); }
  console.log(`École (${largeur}px) : tout est bon`);
})().catch((e) => { console.error(e); process.exit(1); });
