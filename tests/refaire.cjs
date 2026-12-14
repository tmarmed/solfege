// « Refaire » (bouton commun du socle) dans l'Historique des trois applications, en mode démo.
// Usage : serveur « npx vite --port 5199 » lancé, puis « node tests/refaire.cjs ».
const { chromium } = require('playwright');
const verifier = (ok, texte) => { if (!ok) throw new Error('Échec : ' + texte); console.log('ok  —', texte); };

(async () => {
  const b = await chromium.launch();
  const erreurs = [];
  const page = async (app) => {
    const p = await b.newPage({ viewport: { width: 390, height: 900 } });
    p.on('pageerror', (e) => erreurs.push(`${app} : ${e.message}`));
    await p.goto(`http://localhost:5199/?app=${app}&demo`);
    await p.getByRole('tab', { name: 'Historique' }).click();
    await p.locator('article.chanson').first().waitFor();
    return p;
  };

  // À retenir : confirmation, puis la fiche est refaite à partir des photos ; les exercices restent.
  {
    const p = await page('aretenir');
    const carte = p.locator('article.chanson').first();
    const titre = (await carte.locator('h3, .chanson-titre').first().innerText()).trim();
    const avant = await carte.locator('.fichiers-boutons button').count();
    await carte.getByRole('button', { name: /Refaire/ }).click();
    verifier(await p.getByRole('alertdialog', { name: 'Refaire la fiche ?' }).isVisible(), 'À retenir : confirmation avant de refaire');
    await p.getByRole('alertdialog').getByRole('button', { name: 'Refaire' }).click();
    const c = p.locator('article.chanson', { hasText: titre });
    await c.getByText('Lecture en cours').first().waitFor({ timeout: 20000 });
    await c.getByText('Lecture en cours').first().waitFor({ state: 'detached', timeout: 300000 });
    verifier((await c.locator('.message-erreur').count()) === 0, `À retenir : « ${titre} » refait sans erreur`);
    verifier((await c.locator('.fiche-boutons button, .fichiers-boutons button').count()) === avant, `À retenir : mêmes résultats (fiche et ${avant - 1} exercice(s))`);
    await p.close();
  }

  // Balade : un lieu refait en 3D à partir de sa photo.
  {
    const p = await page('balade');
    const carte = p.locator('article.chanson').first();
    const titre = (await carte.locator('h3, .chanson-titre').first().innerText()).trim();
    await carte.getByRole('button', { name: /Refaire/ }).click();
    const c = p.locator('article.chanson', { hasText: titre });
    await c.locator('.barre, .etape').first().waitFor({ timeout: 20000 });
    await c.locator('.barre').first().waitFor({ state: 'detached', timeout: 300000 });
    await c.getByRole('button', { name: /^Voir Lieu en 3D/ }).waitFor({ timeout: 30000 });
    verifier((await c.locator('.message-erreur').count()) === 0, `Balade : « ${titre} » refait en 3D sans erreur`);
    await p.close();
  }

  // Solfège : nouvelle analyse du même morceau, en nouvelle version (l'ancienne reste).
  {
    const p = await page('solfege');
    const carte = p.locator('article.chanson').filter({ has: p.getByRole('button', { name: /Refaire/ }) }).first();
    const titre = (await carte.locator('h3, .chanson-titre').first().innerText()).trim();
    await carte.getByRole('button', { name: /Refaire/ }).click();
    await p.waitForSelector('text=Nouvelle analyse ajoutée', { timeout: 600000 });
    await p.keyboard.press('Escape');
    await p.locator('[aria-label="Fermer"]').first().click().catch(() => {});
    await p.reload();
    await p.getByRole('tab', { name: 'Historique' }).click();
    const c = p.locator('article.chanson', { hasText: titre }).first();
    await c.waitFor();
    verifier(/2 versions/.test(await c.innerText()), `Solfège : « ${titre} » a maintenant 2 versions`);
    await p.close();
  }

  await b.close();
  if (erreurs.length) throw new Error('Erreurs : ' + erreurs.join('\n'));
  console.log('Refaire : tout est bon');
})().catch((e) => { console.error(e); process.exit(1); });
