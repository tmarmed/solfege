// Rendu d'un fichier MusicXML en image : node tests/render.cjs fichier.musicxml sortie.png [largeur]
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const [file, out, width] = process.argv.slice(2);
  const xml = fs.readFileSync(file, 'utf8');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: Number(width || 1100), height: 800 }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => console.log('pageerror:', e.message));
  await page.goto('http://localhost:5199/?app=solfege&demo');
  await page.evaluate(async (xml) => {
    const { renderScore } = await import('/src/socle/navigateur/render.ts');
    document.body.innerHTML = '<div id="p" style="background:#fff;width:100%"></div>';
    await renderScore(document.getElementById('p'), xml);
  }, xml);
  await page.screenshot({ path: out, fullPage: true });
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
