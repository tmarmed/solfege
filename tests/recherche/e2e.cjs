// Recherche de travail, mode démo : CV modèles en haut, import d'une offre par lien, « Chercher maintenant »,
// refus des doublons, tri d'une offre, puis tout le tunnel dans sa fenêtre (pastilles nommées, CV adapté,
// changement de CV modèle après validation, candidature, rappel, préparation, résultat),
// sans débordement à 320, 390 et 1280 px.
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
    // Ordre de l'onglet : CV modèles, puis Ajouter des offres, puis À trier
    const titres = await p.locator('#panneau-nouveau h2').allTextContents();
    const pos = (t) => titres.findIndex((x) => x.startsWith(t));
    verifier(pos('Mes CV modèles') === 0 && pos('Ajouter des offres') === 1 && pos('À trier') === 2, `ordre des rubriques : ${titres.join(' / ')}`);
    await photo('1-nouveau');
    // Importer une offre par son lien
    const ajout = p.locator('#panneau-nouveau section', { has: p.getByRole('heading', { name: 'Ajouter des offres' }) });
    await ajout.getByRole('button', { name: /Importer une offre/ }).click();
    await ajout.getByPlaceholder('https://…').fill('https://exemple.fr/offres/societe-exemple?utm_source=mail');
    await ajout.getByRole('button', { name: /Lire l’offre/ }).click();
    await ajout.getByRole('button', { name: 'Ajouter au tableau' }).click();
    await ajout.getByText('est ajoutée au tableau').waitFor();
    await p.locator('#panneau-nouveau article.chanson').nth(3).waitFor();
    verifier(await p.locator('#panneau-nouveau article.chanson').count() === 4, 'offre importée dans « À trier »');
    // Le même lien (sans le suivi publicitaire) : refusé, sans même lire l'offre
    await ajout.getByRole('button', { name: /Importer une offre/ }).click();
    await ajout.getByPlaceholder('https://…').fill('https://www.exemple.fr/offres/societe-exemple/');
    await ajout.getByRole('button', { name: /Lire l’offre/ }).click();
    await ajout.getByText('déjà dans votre tableau, dans « À trier »').waitFor();
    await photo('1b-doublon');
    // Chercher maintenant : 3 trouvées, dont 1 déjà dans le tableau (Atelier Nuage)
    await ajout.getByRole('button', { name: 'Chercher maintenant' }).click();
    await ajout.getByText('2 nouvelles offres ajoutées dans « À trier » · 1 déjà dans votre tableau, non ajoutée.').waitFor();
    await p.locator('#panneau-nouveau article.chanson').nth(5).waitFor();
    verifier(await p.locator('#panneau-nouveau article.chanson').count() === 6, 'deux offres trouvées ajoutées');
    // Une deuxième recherche n'ajoute rien
    await ajout.getByRole('button', { name: 'Chercher maintenant' }).click();
    await ajout.getByText('Aucune nouvelle offre · 3 déjà dans votre tableau, non ajoutées.').waitFor();
    verifier(await p.locator('#panneau-nouveau article.chanson').count() === 6, 'pas de doublon après une deuxième recherche');
    await photo('1c-recherche');
    // Retenir l'offre d'Atelier Nuage
    await p.locator('#panneau-nouveau article.chanson', { hasText: 'Atelier Nuage' }).getByRole('button', { name: 'Retenir' }).click();
    await p.getByText('est retenue').waitFor();
    verifier(await p.locator('#panneau-nouveau article.chanson').count() === 5, 'l’offre retenue quitte « À trier »');
    // Suivi
    await p.getByRole('tab', { name: 'Suivi' }).click();
    const carte = p.locator('#panneau-historique article.chanson', { hasText: 'Atelier Nuage' });
    await carte.waitFor();
    await photo('2-suivi');
    await carte.getByRole('button', { name: 'Continuer : CV' }).click();
    await p.getByRole('heading', { name: 'Étape 2/6 · CV' }).waitFor();
    // Les pastilles du tunnel portent le nom de chaque étape
    const pastilles = (await p.locator('.fenetre .tunnel-etape').allTextContents()).map((t) => t.trim());
    verifier(pastilles.length === 6 && ['Offre', 'CV', 'Candidature', 'Réponse', 'Préparation', 'Résultat'].every((n, i) => pastilles[i].endsWith(n)), `noms des pastilles : ${pastilles.join(' / ')}`);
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
    // Repartir d'un CV modèle choisi : version 3
    await p.getByRole('button', { name: /Adapter avec ce CV/ }).click();
    await p.getByText('Version 3 sur 3').waitFor();
    const toutValider = async () => {
      for (let i = 0; i < 10; i++) {
        const v = p.getByRole('button', { name: 'Valider', exact: true });
        if (await v.count() === 0) break;
        await v.first().click();
        await p.waitForTimeout(150);
      }
    };
    await toutValider();
    await p.getByRole('button', { name: 'Valider le CV ›' }).click();
    await p.getByRole('heading', { name: 'Étape 3/6 · Candidature' }).waitFor();
    // Après validation, on peut encore changer de CV modèle : la candidature reste à son étape
    await p.getByRole('button', { name: /Étape 2 : CV/ }).click();
    await p.getByRole('button', { name: /Adapter avec ce CV/ }).click();
    await p.getByText('Version 4 sur 4').waitFor();
    await toutValider();
    await p.getByRole('button', { name: 'Valider le CV ›' }).click();
    await p.getByText('CV mis à jour').waitFor();
    await p.getByRole('button', { name: /Étape 3 : Candidature/ }).click();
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
