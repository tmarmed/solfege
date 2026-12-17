// Usage : serveur « npx vite --port 5199 » lancé, puis « node tests/debords.cjs » (ZOOM=1.15 pour le texte agrandi).
// Cherche, sur plusieurs largeurs, les boutons dont le texte sort du bouton ou qui sortent de leur carte,
// et les rangées de boutons collées à la rangée du dessus.
const { chromium } = require('playwright');
const ZOOM = Number(process.env.ZOOM || 1); // texte agrandi (réglage d'accessibilité du téléphone)
const verifier = () => {
  const out = [];
  const els = document.querySelectorAll('button, a.bouton, label.bouton, .bouton-double');
  for (const el of els) {
    if (!el.offsetParent) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0) continue;
    const nom = (el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 30);
    if (el.scrollWidth > el.clientWidth + 1) out.push(`texte dépasse : « ${nom} » (${el.scrollWidth} > ${el.clientWidth})`);
    const carte = el.closest('.carte, .confirmation-boite, article');
    if (carte) { const c = carte.getBoundingClientRect(); if (r.right > c.right + 1 || r.left < c.left - 1) out.push(`sort de la carte : « ${nom} »`); }
    // Les puces compactes défilent de côté, comme dans Président : elles peuvent sortir de l'écran.
    if (r.right > window.innerWidth + 1 && !el.closest('.puces-compactes')) out.push(`sort de l’écran : « ${nom} »`);
  }
  for (const t of document.querySelectorAll('.libelle-long, .libelle-court, .bouton-double-principal')) {
    if (!t.offsetParent) continue;
    if (t.scrollWidth > t.clientWidth + 1) out.push(`texte coupé : « ${t.innerText.trim()} »`);
  }
  for (const rang of document.querySelectorAll('.trois-boutons, .chanson-actions, .ligne-ecoute')) {
    const prev = rang.previousElementSibling; if (!prev || !rang.offsetParent) continue;
    const ecart = rang.getBoundingClientRect().top - prev.getBoundingClientRect().bottom;
    if (ecart < 8) out.push(`rangée collée au-dessus : .${rang.className} (écart ${Math.round(ecart)} px)`);
  }
  return [...new Set(out)];
};
module.exports = { verifier };
if (require.main === module) (async () => {
  const browser = await chromium.launch();
  for (const largeur of [320, 360, 375, 390, 430, 768, 1200]) {
    const ctx = await browser.newContext({ viewport: { width: largeur, height: 900 } });
    const page = await ctx.newPage();
    await page.goto('http://localhost:5199/?app=solfege&demo');
    if (ZOOM !== 1) await page.addStyleTag({ content: `:root{font-size:${16 * ZOOM}px !important} button,a,label,select,input,span,p,strong{font-size-adjust:none}` });
    const res = {};
    res['Nouveau'] = await page.evaluate(verifier);
    await page.click('text=Suivi');
    const carte = page.locator('article.chanson', { hasText: 'Ode à la joie' });
    await carte.waitFor();
    res['Historique'] = await page.evaluate(verifier);
    await carte.getByRole('button', { name: 'Modifier' }).click();
    await page.waitForSelector('.navette');
    await page.waitForTimeout(800);
    res['Modifier'] = await page.evaluate(verifier);
    await page.locator('.fenetre').getByRole('button', { name: 'Corriger si besoin' }).click();
    await page.waitForSelector('.fenetre-reglages');
    res['Corriger'] = await page.evaluate(verifier);
    const lignes = Object.entries(res).filter(([, v]) => v.length).map(([k, v]) => `  ${k} : ${v.join(' | ')}`);
    console.log(`${largeur} px${ZOOM !== 1 ? ` (texte ×${ZOOM})` : ''} : ${lignes.length ? '\n' + lignes.join('\n') : 'rien'}`);
    await ctx.close();
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
