// Fabrique les « photos » de test d'À retenir : des pages de cours et d'exercices écrites pour l'essai
// (tests/aretenir/pages/*.html), rendues en image, légèrement penchées comme une photo de téléphone.
// Usage : node tests/aretenir/photos.cjs
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: 1100, height: 800 }, deviceScaleFactor: 1.5 });
  for (const [nom, angle] of [['maths-cours', '0.8deg'], ['maths-exercice', '-0.6deg'], ['geo-cours', '-0.5deg'], ['geo-exercice', '0.7deg']]) {
    await page.goto('file://' + path.join(__dirname, 'pages', nom + '.html'));
    await page.addStyleTag({ content: `.feuille{--angle:${angle}}` });
    await page.screenshot({ path: path.join(__dirname, nom + '.jpg'), fullPage: true, type: 'jpeg', quality: 80 });
  }
  await b.close();
})();
