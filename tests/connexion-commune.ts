// Une seule connexion Google pour toutes les applications : on se connecte dans « À l'école », puis chaque
// application s'ouvre sans rien redemander (sauf un accès de plus, demandé une fois, pour Recherche de travail).
// Vérifie aussi le dépôt des cours préparés et l'accès incomplet (case Google non cochée).
// Lancement : serveur « VITE_GOOGLE_CLIENT_ID=essai npx vite --port 5199 », puis « npx tsx tests/connexion-commune.ts ».
import { createRequire } from 'node:module';
import { FauxGoogle } from './fauxGoogle';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { chromium } = createRequire(import.meta.url)('playwright') as { chromium: any };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Page = any; type Route = any;

const BASE = process.env.BASE || 'http://localhost:5199/';
const DRIVE = 'https://www.googleapis.com/auth/drive.file';
const APPS = ['ecole', 'solfege', 'balade', 'karaoke', 'transcription', 'scanner', 'texte', 'detourage', 'livret', 'mixage'];
const google = new FauxGoogle();
/** La case « Google Drive » est-elle cochée dans la fenêtre Google ? */
let caseCochee = true;
let echecs = 0;
const ok = (c: unknown, m: string) => { console.log(`${c ? 'ok   ' : 'ÉCHEC'} — ${m}`); if (!c) echecs++; };

const GSI = `window.google = { accounts: { oauth2: { initTokenClient(cfg) { return { requestAccessToken() {
  fetch('/__jeton?s=' + encodeURIComponent(cfg.scope)).then((r) => r.json()).then((j) => cfg.callback(j));
} }; } } } };`;
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'Location' };
let demandes = 0;

async function servir(route: Route) {
  const req = route.request();
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
  const url = req.url();
  const json = { ...CORS, 'content-type': 'application/json' };
  if (url.includes('/userinfo')) return route.fulfill({ status: 200, headers: json, body: '{"name":"Utilisateur Test","email":"test@example.com"}' });
  if (!caseCochee) return route.fulfill({ status: 403, headers: json, body: '{"error":{"code":403,"message":"Request had insufficient authentication scopes."}}' });
  const h = await req.allHeaders();
  const buf = req.postDataBuffer();
  const body = !buf ? undefined : (h['content-type'] ?? '').includes('json') && !url.includes('upload_id') ? buf.toString('utf8') : new Blob([new Uint8Array(buf)]);
  const rep = await google.fetch(url, { method: req.method(), headers: h, body });
  const entetes: Record<string, string> = { ...CORS };
  rep.headers.forEach((v: string, k: string) => { entetes[k] = v; });
  return route.fulfill({ status: rep.status, headers: entetes, body: Buffer.from(await rep.arrayBuffer()) });
}

(async () => {
  const b = await chromium.launch();
  const nouvelle = async (): Promise<Page> => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.route('https://accounts.google.com/gsi/client', (r: Route) => r.fulfill({ status: 200, contentType: 'text/javascript', body: GSI }));
    await ctx.route('**/__jeton*', (r: Route) => {
      demandes++;
      const s = new URL(r.request().url()).searchParams.get('s')!;
      const scope = caseCochee ? s : s.split(' ').filter((x) => x !== DRIVE).join(' ');
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ access_token: `j${demandes}`, expires_in: 3600, scope }) });
    });
    await ctx.route(/https:\/\/(www|sheets)\.googleapis\.com\/.*/, servir);
    const p = await ctx.newPage();
    p.on('pageerror', (e: Error) => ok(false, `erreur de page : ${e.message}`));
    await p.addInitScript(() => { try { localStorage.setItem('solfege.exemple-ajoute.test@example.com', '1'); } catch { /* page vide */ } });
    return p;
  };
  const connexion = (p: Page) => p.getByRole('button', { name: 'Se connecter avec Google' });

  console.log('1. Case Google Drive non cochée');
  caseCochee = false;
  let p = await nouvelle();
  await p.goto(BASE + '#ecole');
  await connexion(p).click();
  await p.waitForTimeout(1500);
  ok(await connexion(p).isVisible(), 'on reste sur la connexion');
  ok(/cochez/i.test(await p.locator('.message-erreur').first().innerText().catch(() => '')), 'le message dit de cocher les autorisations');
  await p.context().close();

  console.log('2. Une connexion, toutes les applications');
  caseCochee = true; demandes = 0;
  p = await nouvelle();
  for (const id of APPS) {
    await p.goto('about:blank');
    await p.goto(`${BASE}#${id}`);
    if (id === 'ecole') await connexion(p).click();
    await p.locator('#onglet-historique').click({ timeout: 10000 }).catch(() => {});
    await p.waitForTimeout(id === 'ecole' ? 8000 : 900);
    const erreurs = await p.locator('.message-erreur').allInnerTexts();
    ok((await p.locator('#onglet-historique').isVisible()) && !(await connexion(p).isVisible()) && !erreurs.length, `${id} ouverte${erreurs.length ? ' — ' + erreurs.join(' | ') : ''}`);
    if (id === 'ecole') ok(/Cours|FDE|Ingénieur|Architecte|Deployed/i.test(await p.locator('#panneau-historique').innerText()), 'les cours arrivent dans le Suivi : ' + (await p.locator('#panneau-historique').innerText()).replace(/\s+/g, ' ').slice(0, 220));
  }
  ok(demandes === 1, `une seule fenêtre Google (${demandes})`);
  const dossiers = [...google.fichiers.values()].filter((f) => f.appProperties.ecoleRole);
  console.log('   fichiers À l’école :', dossiers.map((f) => `${f.name}=${f.appProperties.ecoleRole}`).slice(0, 6).join(', '));

  console.log('3. Recherche de travail : un accès de plus, puis retour sans rien redemander');
  await p.goto('about:blank'); await p.goto(`${BASE}#recherche`);
  // Playwright simule un toucher dès qu'il inspecte la page (la demande partirait seule) : la laisser charger d'abord.
  await p.waitForTimeout(2500);
  await connexion(p).waitFor({ timeout: 10000 }).catch(async () => console.log('   écran :', demandes, (await p.innerText('body')).slice(0, 600)));
  ok(/autorisation de plus/.test(await p.innerText('body')), 'le message parle d’une autorisation de plus, pas d’une session expirée');
  await connexion(p).click();
  await p.waitForTimeout(1500);
  ok(!(await connexion(p).isVisible()) && demandes === 2, 'ouverte après une seule demande');
  await p.goto('about:blank'); await p.goto(`${BASE}#balade`);
  await p.waitForTimeout(1200);
  ok(!(await connexion(p).isVisible()) && demandes === 2, 'Balade se rouvre sans connexion');
  await b.close();
  console.log(echecs ? `\n${echecs} échec(s).` : '\nConnexion commune : tout est bon');
  process.exit(echecs ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
