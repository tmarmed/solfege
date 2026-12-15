// Recherche de travail, mode démo : tri d'une offre, puis tout le tunnel (CV adapté, candidature,
// rappel, préparation, résultat), sans débordement à 320, 390 et 1280 px.
// Usage : serveur « npx vite --port 5199 » lancé, puis « node tests/recherche/e2e.cjs ».
const { chromium } = require('playwright');
const path = require('path');
const BASE = 'http://localhost:5199/?demo&app=recherche';
const DOSSIER = process.env.PHOTOS || path.join(require('os').tmpdir(), 'recherche-e2e');
require('fs').mkdirSync(DOSSIER, { recursive: true });

function verifier(ok, quoi) { if (!ok) throw new Error('Échec : ' + quoi); }
const deborde = (p) => p.evaluate(() => {
  const trop = [...document.querySelectorAll('button, a.bouton, label.bouton, .tunnel-etape')].filter((b) => {
    const r = b.getBoundingClientRect();
    return r.width > 0 && (r.right > innerWidth + 1 || b.scrollWidth > b.clientWidth + 1);
  }).map((b) => b.textContent.trim().slice(0, 30));
  return document.documentElement.scrollWidth > innerWidth + 1 ? ['page', ...trop] : trop;
});

(async () => {
  const b = await chromium.launch();
  const erreurs = [];
  for (const largeur of [320, 390, 1280]) {
    const p = await b.newPage({ viewport: { width: largeur, height: 900 } });
    p.on('pageerror', (e) => erreurs.push(String(e)));
    const photo = async (n) => { await p.screenshot({ path: path.join(DOSSIER, `${largeur}-${n}.png`), fullPage: true }); const d = await deborde(p); verifier(d.length === 0, `débordement à ${largeur}px (${n}) : ${d.join(' | ')}`); };
    await p.goto(BASE);
    await p.getByRole('heading', { name: 'À trier' }).waitFor();
    await p.locator('#panneau-nouveau article.chanson').first().waitFor();
    verifier(await p.locator('#panneau-nouveau article.chanson').count() === 3, 'trois offres à trier');
    await photo('1-nouveau');
    // Retenir la première offre
    await p.locator('#panneau-nouveau article.chanson', { hasText: 'Tech Lead Java' }).getByRole('button', { name: 'Retenir' }).click();
    await p.getByText('est retenue').waitFor();
    verifier(await p.locator('#panneau-nouveau article.chanson').count() === 2, 'l’offre retenue quitte « À trier »');
    // Suivi
    await p.getByRole('tab', { name: 'Suivi' }).click();
    const carte = p.locator('#panneau-historique article.chanson', { hasText: 'Atelier Nuage' });
    await carte.waitFor();
    await photo('2-suivi');
    await carte.getByRole('button', { name: 'Continuer : CV' }).click();
    await p.getByRole('heading', { name: 'Étape 2/6 · CV' }).waitFor();
    await p.getByRole('button', { name: /Lire l’annonce/ }).click();
    await p.getByRole('button', { name: 'Utiliser le CV d’exemple' }).click();
    await p.getByRole('button', { name: /Adapter mon CV/ }).click();
    await p.getByText('Version 1 sur 1').waitFor();
    await photo('3-cv');
    // Une modification demandée sur la première expérience : version 2
    await p.getByRole('button', { name: 'Demander une modification' }).nth(1).click();
    await p.locator('.fenetre textarea').fill('Mettre en avant la migration vers Java 21');
    await p.getByRole('button', { name: /Envoyer/ }).click();
    await p.getByText('Version 2 sur 2').waitFor();
    // Tout valider
    for (let i = 0; i < 10; i++) {
      const v = p.getByRole('button', { name: 'Valider', exact: true });
      if (await v.count() === 0) break;
      await v.first().click();
      await p.waitForTimeout(150);
    }
    await p.getByRole('button', { name: 'Valider le CV ›' }).click();
    await p.getByRole('heading', { name: 'Étape 3/6 · Candidature' }).waitFor();
    await photo('4-candidature');
    await p.getByRole('button', { name: 'J’ai postulé ›' }).click();
    await p.getByRole('heading', { name: 'Étape 4/6 · Réponse' }).waitFor();
    await p.getByRole('button', { name: 'Ils m’ont rappelé' }).click();
    await p.getByRole('button', { name: 'Préparer l’entretien ›' }).click();
    await p.getByRole('heading', { name: 'Étape 5/6 · Préparation' }).waitFor();
    await p.getByRole('button', { name: /Préparer l’entretien/ }).click();
    await p.getByRole('tab', { name: /Exercices/ }).click();
    await p.getByRole('button', { name: 'Voir la réponse' }).first().click();
    await p.locator('.question-reponse').first().waitFor();
    await photo('5-preparation');
    await p.getByRole('button', { name: 'Résultat ›' }).click();
    await p.getByRole('button', { name: 'Offre reçue' }).click();
    await p.locator('.message-succes', { hasText: 'Offre reçue' }).waitFor();
    await photo('6-resultat');
    await p.getByRole('button', { name: 'Fermer' }).click();
    await p.getByRole('tab', { name: /Terminées/ }).click();
    await p.locator('#panneau-historique article.chanson', { hasText: 'Atelier Nuage' }).waitFor();
    await p.close();
  }
  await b.close();
  if (erreurs.length) throw new Error('Erreurs : ' + erreurs.join('\n'));
  console.log('Recherche de travail : tout est bon');
})().catch((e) => { console.error(e); process.exit(1); });
