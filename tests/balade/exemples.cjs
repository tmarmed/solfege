// Fabrique les exemples du mode démo de Balade (public/exemples-balade/) : les photos de test,
// transformées en lieux en 3D par le vrai moteur de l'application, dans Chromium.
// Lancement : serveur « npx vite --port 5199 » (sans .env.local), puis « node tests/balade/exemples.cjs ».
// Les photos elles-mêmes ne sont pas recopiées dans git : scripts/copy-assets.mjs les prend dans tests/balade/.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { chromium } = require('playwright');

const racine = path.resolve(__dirname, '../..');
const sortie = path.join(racine, 'public/exemples-balade');
const EXEMPLES = [
  { nom: 'eiffel', titre: 'Tour Eiffel, depuis le Champ-de-Mars' },
  { nom: 'home', titre: 'Palais aux tours, sous le ciel bleu' },
  { nom: 'building', titre: 'Immeuble et jardin' },
  { nom: 'coffee', titre: 'Tasse de café' },
  { nom: 'astronaut', titre: 'Portrait d’une astronaute' },
];

(async () => {
  fs.mkdirSync(sortie, { recursive: true });
  // Les anciens lieux sont remplacés (leur nom change avec leur contenu).
  for (const f of fs.readdirSync(sortie)) if (f.endsWith('.spz')) fs.rmSync(path.join(sortie, f));
  const navigateur = await chromium.launch();
  const page = await navigateur.newPage();
  page.on('console', (m) => { if (m.type() === 'error') console.log('console :', m.text()); });
  await page.goto(process.env.ADRESSE || 'http://localhost:5199/?app=balade&demo');
  await page.waitForSelector('text=Nouveau lieu', { timeout: 120000 });
  const index = [];
  for (const [i, e] of EXEMPLES.entries()) {
    const photo = fs.readFileSync(path.join(__dirname, `${e.nom}.jpg`)).toString('base64');
    const t0 = Date.now();
    const r = await page.evaluate(async ({ photo, titre }) => {
      const m = await import('/src/balade/moteur.ts');
      const l = await import('/src/balade/lieux.ts');
      const octets = Uint8Array.from(atob(photo), (c) => c.charCodeAt(0));
      const image = await m.lirePhoto(new Blob([octets], { type: 'image/jpeg' }));
      const { scene, moteur } = await m.calculerScene(image, () => {});
      const spz = await m.versSpz(m.versPackedSplats(scene));
      const infos = { ...scene.infos, moteur, photo: { largeur: image.width, hauteur: image.height } };
      const petite = await m.apercu(image);
      const b64 = async (b) => { const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let k = 0; k < u.length; k += 0x8000) s += String.fromCharCode(...u.subarray(k, k + 0x8000)); return btoa(s); };
      return { spz: await b64(spz), apercu: await b64(petite), infos, nomScene: l.nomScene(titre), NOM_APERCU: l.NOM_APERCU, NOM_INFOS: l.NOM_INFOS };
    }, { photo, titre: e.titre });
    const id = `exemple-${e.nom}`;
    // Empreinte du contenu dans le nom : le navigateur garde les lieux téléchargés ; un lieu refait doit
    // donc changer de nom, sinon on reverrait l'ancien.
    const spz = Buffer.from(r.spz, 'base64');
    const fichierScene = `${e.nom}.${crypto.createHash('sha1').update(spz).digest('hex').slice(0, 8)}.spz`;
    fs.writeFileSync(path.join(sortie, fichierScene), spz);
    fs.writeFileSync(path.join(sortie, `${e.nom}.apercu.jpg`), Buffer.from(r.apercu, 'base64'));
    fs.writeFileSync(path.join(sortie, `${e.nom}.infos.json`), JSON.stringify(r.infos));
    index.push({
      id,
      titre: `Exemple ${i + 1} — ${e.titre}`,
      date: new Date(Date.UTC(2026, 11, 13, 20, 0, 0) - i * 60000).toISOString(),
      statut: 'termine',
      instruments: [],
      fichiers: [
        { name: `${e.nom}.jpg`, kind: 'image', fileId: `${id}|image|${e.nom}.jpg` },
        { name: r.nomScene, kind: 'scene', fileId: `${id}|scene|${fichierScene}` },
        { name: r.NOM_APERCU, kind: 'image', fileId: `${id}|image|${e.nom}.apercu.jpg` },
        { name: r.NOM_INFOS, kind: 'analyse', fileId: `${id}|analyse|${e.nom}.infos.json` },
      ],
    });
    const n = r.infos.nombre;
    console.log(`${e.nom} : ${((Date.now() - t0) / 1000).toFixed(1)} s, ${n.photo + n.fond + n.marge} points, ${Math.round(Buffer.from(r.spz, 'base64').length / 1024)} ko (${r.infos.moteur})`);
  }
  fs.writeFileSync(path.join(sortie, 'index.json'), JSON.stringify(index));
  await navigateur.close();
})().catch((e) => { console.error(e); process.exit(1); });
