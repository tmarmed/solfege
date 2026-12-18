// Page d'accueil « Atelier » : toutes les applications, chacune s'ouvre sur son écran Nouveau, et le retour ramène à l'accueil.
// Usage : serveur « npx vite --port 5199 » lancé, puis « node tests/atelier/e2e.cjs ».
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:5199/?demo';
const ATTENDU = [
  ['Partitions (Solfège)', 'solfege', 'Solfège'],
  ['Lieu en 3D (Balade)', 'balade', 'Balade'],
  ['Cours et points à retenir (À l’école)', 'ecole', 'À l’école'],
  ['Candidatures (Recherche de travail)', 'recherche', 'Recherche de travail'],
  ['Enlever la voix (Karaoké)', 'karaoke', 'Karaoké'],
  ['Transcrire une voix', 'transcription', 'Transcription'],
  ['Scanner un document', 'scanner', 'Scanner'],
  ['Texte d’une photo', 'texte', 'Texte d’une photo'],
  ['Détourer une photo', 'detourage', 'Détourage'],
  ['Faire un livret photo', 'livret', 'Livret photo'],
  ['Mixer des voix', 'mixage', 'Mixage'],
];
(async () => {
  const b = await chromium.launch();
  const erreurs = [];
  for (const largeur of [320, 390, 1280]) {
    const p = await b.newPage({ viewport: { width: largeur, height: 800 } });
    p.on('pageerror', (e) => erreurs.push(String(e)));
    await p.goto(BASE);
    await p.getByText('Que voulez-vous faire ?').waitFor();
    const titres = await p.locator('.accueil-carte strong').allTextContents();
    if (JSON.stringify(titres) !== JSON.stringify(ATTENDU.map((a) => a[0]))) throw new Error('Cartes : ' + titres.join(' | '));
    const deborde = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    if (deborde) throw new Error(`L'accueil déborde à ${largeur}px`);
    for (const [titre, id, nom] of ATTENDU) {
      await p.locator('.accueil-carte', { hasText: titre }).click();
      await p.waitForURL(new RegExp('#' + id + '$'));
      await p.locator('.marque-nom', { hasText: nom }).waitFor();
      await p.locator('.onglet, [role=tab]').first().waitFor();
      await p.getByRole('button', { name: 'Toutes les applications' }).click();
      await p.getByText('Que voulez-vous faire ?').waitFor();
      if (new URL(p.url()).hash) throw new Error('Le retour garde l’ancre : ' + p.url());
    }
    // L'adresse avec l'ancre ouvre directement l'application.
    await p.goto(BASE + '#ecole');
    await p.locator('.marque-nom', { hasText: 'À l’école' }).waitFor();
    await p.close();
  }
  await b.close();
  if (erreurs.length) throw new Error('Erreurs : ' + erreurs.join('\n'));
  console.log('Atelier : tout est bon');
})().catch((e) => { console.error(e); process.exit(1); });
