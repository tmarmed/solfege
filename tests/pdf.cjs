// Fabrique le PDF d'un MusicXML avec le code de l'application : node tests/pdf.cjs entrée.musicxml sortie.pdf
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const [file, out] = process.argv.slice(2);
  const xml = fs.readFileSync(file, 'utf8');
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('pageerror:', e.message));
  await page.goto('http://localhost:5199/?app=solfege&demo');
  const b64 = await page.evaluate(async (xml) => {
    const { scoreToPdf } = await import('/src/socle/navigateur/render.ts');
    const blob = await scoreToPdf(xml);
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < buf.length; i += 8192) s += String.fromCharCode(...buf.subarray(i, i + 8192));
    return btoa(s);
  }, xml);
  fs.writeFileSync(out, Buffer.from(b64, 'base64'));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
