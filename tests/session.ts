// Session Google : l'utilisateur déjà connecté ne doit pas refaire la connexion.
// Faux Google : la fenêtre de connexion est bloquée hors d'un toucher (comme dans un vrai navigateur),
// le jeton expire, Drive et Sheet sont simulés (tests/fauxGoogle.ts).
// Lancement : serveur « npx vite --port 5199 » (avec .env.local : identifiant client), puis « npx tsx tests/session.ts ».
import { createRequire } from 'node:module';
import { FauxGoogle } from './fauxGoogle';

// Playwright est installé hors du projet (navigateur de l'environnement) : chargé avec require.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { chromium } = createRequire(import.meta.url)('playwright') as { chromium: any };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Page = any; type Route = any;

const URL_APP = 'http://localhost:5199/?app=solfege';
const google = new FauxGoogle();
const jetonsValides = new Set<string>();
let numero = 0;

const GSI = `
window.__demandes = 0; window.__bloquees = 0;
window.google = { accounts: { oauth2: { initTokenClient(cfg) { return { requestAccessToken(opts) {
  window.__demandes++;
  if (!(navigator.userActivation && navigator.userActivation.isActive)) {
    window.__bloquees++;
    setTimeout(() => cfg.error_callback && cfg.error_callback({ type: 'popup_failed_to_open' }), 10);
    return;
  }
  fetch('/__jeton').then((r) => r.text()).then((t) => cfg.callback({ access_token: t, expires_in: 3600 }));
} }; } } } };`;

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'Location' };

async function servirGoogle(route: Route) {
  const req = route.request();
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
  const auth = (await req.allHeaders())['authorization'] ?? '';
  const url = req.url();
  if (!url.includes('upload_id') && !jetonsValides.has(auth.replace('Bearer ', ''))) {
    return route.fulfill({ status: 401, headers: { ...CORS, 'content-type': 'application/json' }, body: '{"error":{"code":401,"message":"jeton expiré"}}' });
  }
  if (url.startsWith('https://www.googleapis.com/oauth2/v3/userinfo')) {
    return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Utilisateur Test', email: 'test@example.com', picture: 'https://example.com/p.png' }) });
  }
  const buf = req.postDataBuffer();
  const type = (await req.allHeaders())['content-type'] ?? '';
  const body = !buf ? undefined : type.includes('json') ? buf.toString('utf8') : new Blob([new Uint8Array(buf)]);
  const rep = await google.fetch(url, { method: req.method(), headers: await req.allHeaders(), body });
  const entetes: Record<string, string> = { ...CORS };
  rep.headers.forEach((v: string, k: string) => { entetes[k] = v; });
  return route.fulfill({ status: rep.status, headers: entetes, body: Buffer.from(await rep.arrayBuffer()) });
}

async function preparer(page: Page) {
  page.on('pageerror', (e: Error) => console.log('   pageerror :', e.message));
  await page.route('https://accounts.google.com/gsi/client', (r: Route) => r.fulfill({ status: 200, contentType: 'text/javascript', body: GSI }));
  await page.route('**/__jeton', (r: Route) => { const t = `jeton-${++numero}`; jetonsValides.add(t); return r.fulfill({ status: 200, body: t }); });
  await page.route(/https:\/\/(www|sheets)\.googleapis\.com\/.*/, servirGoogle);
  // L'exemple par défaut (PDF à fabriquer) n'est pas l'objet de ce test.
  await page.addInitScript(() => localStorage.setItem('solfege.exemple-ajoute.test@example.com', '1'));
}

let echecs = 0;
function ok(cond: unknown, message: string) {
  console.log(`${cond ? 'ok   ' : 'ÉCHEC'} — ${message}`);
  if (!cond) echecs++;
}
const ecranConnexion = async (p: Page) => (await p.locator('.connexion:not(.connexion-superposee)').count()) > 0;
/** Session expirée : la page de connexion s'affiche par-dessus l'application. */
const bandeau = (p: Page) => p.locator('.connexion-superposee').isVisible();
const reconnecter = (p: Page) => p.locator('.connexion-superposee').getByRole('button', { name: 'Se connecter avec Google' }).click();
const historiqueCharge = async (p: Page) => {
  await p.click('#onglet-historique');
  await p.waitForSelector('.historique .vide, .historique article', { timeout: 15000 }).catch(() => {});
  return (await p.locator('.historique .vide, .historique article').count()) > 0;
};

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  let page = await ctx.newPage();
  await preparer(page);

  console.log('1. Première visite');
  await page.goto(URL_APP);
  ok(await ecranConnexion(page), 'écran de connexion la première fois');
  await page.getByRole('button', { name: 'Se connecter avec Google' }).click();
  await page.waitForSelector('#onglet-historique', { timeout: 15000 });
  ok(await historiqueCharge(page), 'connecté : historique chargé (Sheet créé dans le faux Drive)');

  console.log('2. Page rechargée');
  await page.reload();
  await page.waitForTimeout(1500);
  ok(!(await ecranConnexion(page)), 'pas d’écran de connexion');
  ok(await historiqueCharge(page), 'historique chargé sans rien toucher');
  ok((await page.evaluate(() => (window as unknown as { __demandes: number }).__demandes)) === 0, 'aucune fenêtre Google ouverte');

  console.log('3. Onglet fermé puis application rouverte');
  await page.close();
  page = await ctx.newPage();
  await preparer(page);
  await page.goto(URL_APP);
  await page.waitForTimeout(1500);
  ok(!(await ecranConnexion(page)), 'pas d’écran de connexion');
  ok(await historiqueCharge(page), 'historique chargé');

  console.log('4. Plus d’une heure après (jeton expiré)');
  await page.evaluate(() => {
    const j = JSON.parse(localStorage.getItem('solfege.jeton')!);
    j.expire = Date.now() - 1000;
    localStorage.setItem('solfege.jeton', JSON.stringify(j));
  });
  jetonsValides.clear();
  await page.reload();
  await page.waitForTimeout(1000);
  await page.waitForSelector('.connexion-superposee', { timeout: 10000 }).catch(() => {});
  ok(await bandeau(page), 'page de connexion affichée directement (par-dessus l’application)');
  ok((await page.evaluate(() => (window as unknown as { __bloquees: number }).__bloquees)) === 0, 'aucune fenêtre Google bloquée par le navigateur');
  if (process.env.OUT) await page.screenshot({ path: `${process.env.OUT}/session-expiree.png` });
  await reconnecter(page);
  await page.waitForSelector('.connexion-superposee', { state: 'detached', timeout: 10000 }).catch(() => {});
  ok(!(await bandeau(page)), 'un toucher sur « Se connecter avec Google » suffit');
  ok(await historiqueCharge(page), 'historique chargé tout seul après la reconnexion, onglet conservé');

  console.log('5. Jeton refusé par Google en cours d’utilisation (401)');
  jetonsValides.clear();
  await page.getByRole('button', { name: 'Actualiser' }).click();
  await page.waitForTimeout(1500);
  ok(!(await ecranConnexion(page)), 'pas d’écran de connexion');
  ok(await bandeau(page) || (await historiqueCharge(page)), 'renouvelé sur le toucher, ou page de connexion');

  console.log('6. Utilisateur connecté avant cette mise à jour (pas de profil gardé)');
  await page.evaluate(() => { localStorage.removeItem('solfege.profil'); localStorage.removeItem('solfege.jeton'); });
  await page.reload();
  await page.waitForTimeout(1000);
  ok(!(await ecranConnexion(page)), 'pas d’écran de connexion');
  if (await bandeau(page)) await reconnecter(page);
  await page.waitForTimeout(1500);
  ok((await page.evaluate(() => localStorage.getItem('solfege.profil') ?? '')).includes('Utilisateur Test'), 'profil complet retrouvé');

  console.log('7. Déconnexion');
  if (await bandeau(page)) await reconnecter(page);
  await page.waitForTimeout(800);
  // « Se déconnecter » est dans « Mon compte » (⚙︎ en haut).
  await page.getByRole('button', { name: 'Mon compte' }).click().catch(() => {});
  await page.getByRole('button', { name: /Se déconnecter|Déconnexion/ }).first().click().catch(() => console.log('   (bouton de déconnexion introuvable)'));
  await page.waitForTimeout(800);
  ok(await ecranConnexion(page), 'écran de connexion après « Se déconnecter »');
  await page.reload();
  await page.waitForTimeout(800);
  ok(await ecranConnexion(page), 'toujours l’écran de connexion après rechargement');

  await browser.close();
  console.log(echecs ? `\n${echecs} échec(s).` : '\nTous les tests de session passent.');
  process.exit(echecs ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
