// Services de l'Atelier (Karaoké, Transcription, Scanner, Texte d'une photo, Détourage, Livret, Mixage) :
// pour chacun, en mode démo : donner les fichiers, nommer, lancer, voir les résultats (ouvrir le premier),
// puis l'Historique : la carte, « Refaire », et rien qui déborde à 390 px.
// Usage : serveur « npx vite --port 5199 » lancé, puis « node tests/services/e2e.cjs [service…] ».
const path = require('path');
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:5199/?demo';
const T = path.join(__dirname, '..');
const WAV = process.env.WAV_PAROLE || '/tmp/claude-0/s/475031299310/scratchpad/dl/sherpa-onnx-whisper-tiny/test_wavs/0.wav';
const CAS = {
  scanner: { fichiers: [`${T}/aretenir/geo-cours.jpg`, `${T}/balade/home.jpg`], bouton: 'Faire le PDF', sorties: ['Document (PDF)'], infos: 'Pages : 2' },
  texte: { fichiers: [`${T}/aretenir/geo-cours.jpg`], bouton: 'Lire le texte', sorties: ['Texte'], infos: 'Pages : 1', texte: /[a-zé]{4,}/i },
  detourage: { fichiers: [`${T}/balade/coffee.jpg`], bouton: 'Détourer', sorties: ['Photo détourée'], infos: 'Fond : transparent' },
  livret: { fichiers: [`${T}/balade/home.jpg`, `${T}/balade/coffee.jpg`, `${T}/balade/eiffel.jpg`], bouton: 'Faire le livret', sorties: ['Livret à imprimer', 'Livret à lire'], infos: 'Pages du livret : 4' },
  mixage: { fichiers: [`${T}/corpus/01_piano_melodie.ogg`, `${T}/corpus/03_guitare_melodie.ogg`], bouton: 'Mixer les voix', sorties: ['Mixage'], infos: 'Voix : 2' },
  transcription: { fichiers: [WAV], bouton: 'Écrire le texte', sorties: ['Texte', 'Sous-titres'], infos: 'Langue : anglais', texte: /nightfall/i, attente: 600000 },
  karaoke: { fichiers: [`${T}/corpus/03_guitare_melodie.ogg`], bouton: 'Séparer la voix', sorties: ['Musique sans la voix'], infos: 'Pistes :', attente: 900000 },
};
const echapper = (t) => t.replace(/[()]/g, '\\$&');
const choisis = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(CAS);

(async () => {
  const b = await chromium.launch();
  const erreurs = [];
  for (const id of choisis) {
    const c = CAS[id];
    const t0 = Date.now();
    const p = await b.newPage({ viewport: { width: 390, height: 844 } });
    p.on('pageerror', (e) => erreurs.push(`${id} : ${e}`));
    p.on('console', (m) => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) erreurs.push(`${id} (console) : ${m.text()}`); });
    await p.goto(`${BASE}#${id}`);
    const nouveau = p.locator('#panneau-nouveau'), historique = p.locator('#panneau-historique');
    // Importer (le premier fichier, puis les autres avec « Importer d'autres … »)
    await p.locator('.depot input[type=file]').setInputFiles(c.fichiers.slice(0, 1));
    await p.getByRole('button', { name: 'Valider' }).click();
    if (c.fichiers.length > 1) await p.locator('.entrees-ajout input[type=file]').first().setInputFiles(c.fichiers.slice(1));
    const n = await p.locator('.entrees-liste li').count();
    if (n !== c.fichiers.length) throw new Error(`${id} : ${n} fichiers dans la liste au lieu de ${c.fichiers.length}`);
    if (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) throw new Error(`${id} : l’écran « prêt » déborde à 390 px`);
    await p.screenshot({ path: `${T}/out/service-${id}-pret.png` });
    await p.getByRole('button', { name: c.bouton, exact: true }).click();
    const fini = nouveau.locator('.message-succes', { hasText: 'C’est prêt' }).or(nouveau.locator('.erreur-bloc'));
    await fini.waitFor({ timeout: c.attente ?? 180000 });
    if (await nouveau.locator('.erreur-bloc').count()) throw new Error(`${id} : ${await nouveau.locator('.erreur-bloc .message').innerText()}`);
    const infos = await nouveau.locator('.infos-texte').innerText();
    if (!infos.includes(c.infos)) throw new Error(`${id} : infos « ${infos} »`);
    for (const s of c.sorties) await nouveau.getByRole('button', { name: new RegExp(`^(Voir|Écouter) ${echapper(s)}`) }).first().waitFor();
    // Ouvrir le premier résultat
    await nouveau.getByRole('button', { name: new RegExp(`^(Voir|Écouter) ${echapper(c.sorties[0])}`) }).first().click();
    await p.locator('.visio').waitFor();
    if (c.texte) {
      const texte = await p.locator('.visio-texte').innerText({ timeout: 20000 });
      if (!c.texte.test(texte)) throw new Error(`${id} : texte inattendu « ${texte.slice(0, 200)} »`);
    }
    await p.screenshot({ path: `${T}/out/service-${id}-resultat.png` });
    await p.getByRole('button', { name: 'Fermer' }).click();
    await p.screenshot({ path: `${T}/out/service-${id}-fiche.png`, fullPage: true });
    // Historique : la carte, puis « Refaire » (sauf pour les longs calculs)
    await p.getByRole('tab', { name: /Historique/ }).click();
    const carte = historique.locator('article.carte').first();
    await carte.locator('.infos-texte').waitFor();
    if (!c.attente) {
      await carte.getByRole('button', { name: /Refaire/ }).click();
      await carte.locator('.barre').waitFor();
      await carte.locator('.barre').waitFor({ state: 'detached', timeout: 180000 });
      if (await carte.locator('.erreur-bloc').count()) throw new Error(`${id} (refaire) : ${await carte.locator('.erreur-bloc .message').innerText()}`);
      await carte.locator('.infos-texte').waitFor();
    }
    if (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) throw new Error(`${id} : l’historique déborde à 390 px`);
    await p.screenshot({ path: `${T}/out/service-${id}-historique.png`, fullPage: true });
    console.log(`${id} : ok (${Math.round((Date.now() - t0) / 1000)} s) — ${infos.replace(/\n/g, ' ')}`);
    await p.close();
  }
  await b.close();
  if (erreurs.length) throw new Error('Erreurs :\n' + erreurs.join('\n'));
  console.log('Services : tout est bon');
})().catch((e) => { console.error(e); process.exit(1); });
