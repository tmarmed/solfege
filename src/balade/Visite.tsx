// Visite d'un lieu en 3D, en plein écran.
// – Regarder : en tournant le téléphone (gyroscope), ou en glissant le doigt / la souris.
// – Avancer : en marchant avec le téléphone (chaque pas fait avancer, au rythme de la marche).
// – Aller à gauche, à droite, en arrière : avec le joystick (ou les flèches du clavier).
// – Casque ou téléphone Android compatible : « Visite immersive » (WebXR), où l'on se déplace pour de vrai.

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { PackedSplats, SparkRenderer, SplatMesh } from '@sparkjsdev/spark';
import { inClaudeArtifact } from '../socle/navigateur/save';
import { IconeFermer, IconeTelecharger } from '../socle/ui/Icones';
import { Deplacement, DetecteurPas, limitesPour, lireJoystick } from './deplacement';
import type { InfosLieu } from './moteur';

export interface ContenuVisite {
  /** Taches déjà calculées (juste après la fabrication), ou fichier .spz (lieu enregistré). */
  splats: PackedSplats | Blob;
  infos: InfosLieu | null;
}

export interface OuvertureVisite {
  titre: string;
  charger: () => Promise<ContenuVisite>;
  telecharger: () => Promise<void>;
}

type ModeXr = 'immersive-vr' | 'immersive-ar';
interface Etat { chargement: boolean; erreur: string | null; marche: 'non' | 'demande' | 'oui' | 'refuse' | 'impossible'; bord: boolean; xr: ModeXr | null; enXr: boolean }

/** Orientation du téléphone → rotation de la caméra (même calcul que three.js, « DeviceOrientationControls »). */
const AXE_Z = new THREE.Vector3(0, 0, 1);
const DOS_DU_TELEPHONE = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5));
function orientationTelephone(q: THREE.Quaternion, alpha: number, beta: number, gamma: number, ecran: number) {
  const r = THREE.MathUtils.degToRad;
  q.setFromEuler(new THREE.Euler(r(beta), r(alpha), -r(gamma), 'YXZ'));
  q.multiply(DOS_DU_TELEPHONE);
  q.multiply(new THREE.Quaternion().setFromAxisAngle(AXE_Z, -r(ecran)));
}
/** Direction du regard autour de la verticale (0 = vers la photo). */
function capDe(q: THREE.Quaternion): number {
  const f = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
  return Math.atan2(-f.x, -f.z);
}
const angleEcran = () => (screen.orientation?.angle ?? (window as unknown as { orientation?: number }).orientation ?? 0);

const CLE_AIDE = 'balade.aide-visite';

interface Permissible { requestPermission?: () => Promise<'granted' | 'denied'> }

export function Visite({ ouverture, onFermer }: { ouverture: OuvertureVisite; onFermer: () => void }) {
  const hote = useRef<HTMLDivElement>(null);
  const fermer = useRef<HTMLButtonElement>(null);
  const [etat, setEtat] = useState<Etat>({ chargement: true, erreur: null, marche: 'non', bord: false, xr: null, enXr: false });
  const [aide, setAideBrute] = useState(() => { try { return localStorage.getItem(CLE_AIDE) !== 'vue'; } catch { return true; } });
  const setAide = (v: boolean) => { setAideBrute(v); if (!v) { try { localStorage.setItem(CLE_AIDE, 'vue'); } catch { /* rien */ } } };
  const [telechargement, setTelechargement] = useState(false);
  const [doigt, setDoigt] = useState<{ x: number; y: number } | null>(null);
  // Commandes partagées avec la boucle d'affichage (sans redessiner React à chaque image).
  const commandes = useRef({
    joystick: { x: 0, y: 0 },
    clavier: { x: 0, y: 0 },
    lacet: 0,
    tangage: 0,
    gyro: null as THREE.Quaternion | null,
    capDepart: null as number | null,
    recentrer: false,
    entrerXr: null as null | ((mode: ModeXr) => void),
    marcher: null as null | (() => void),
  });

  // Fermer avec Échap ; la page derrière ne défile pas
  useEffect(() => {
    fermer.current?.focus();
    const touche = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onFermer();
      const k = commandes.current.clavier;
      const bas = e.type === 'keydown' ? 1 : 0;
      if (e.key === 'ArrowUp' || e.key === 'z' || e.key === 'w') k.y = bas;
      if (e.key === 'ArrowDown' || e.key === 's') k.y = -bas;
      if (e.key === 'ArrowLeft' || e.key === 'q' || e.key === 'a') k.x = -bas;
      if (e.key === 'ArrowRight' || e.key === 'd') k.x = bas;
    };
    window.addEventListener('keydown', touche);
    window.addEventListener('keyup', touche);
    const avant = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', touche); window.removeEventListener('keyup', touche); document.body.style.overflow = avant; };
  }, [onFermer]);

  // La scène 3D
  useEffect(() => {
    const el = hote.current;
    if (!el) return;
    let fini = false;
    const nettoyages: (() => void)[] = [];
    const c = commandes.current;

    void (async () => {
      let contenu: ContenuVisite;
      try {
        contenu = await ouverture.charger();
      } catch (e) {
        if (!fini) setEtat((s) => ({ ...s, chargement: false, erreur: e instanceof Error ? e.message : String(e) }));
        return;
      }
      if (fini) return;
      const infos = contenu.infos;
      const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setClearColor(0x10141b, 1);
      renderer.xr.enabled = true;
      renderer.xr.setReferenceSpaceType('local');
      el.appendChild(renderer.domElement);
      renderer.domElement.className = 'visite-toile';
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(60, 1, 0.02, 3000);
      // Le « support » de la caméra se déplace (pas, joystick) ; en visite immersive, la tête bouge en plus.
      const support = new THREE.Group();
      support.add(camera);
      scene.add(support);
      const spark = new SparkRenderer({ renderer });
      scene.add(spark);
      let lieu: SplatMesh;
      try {
        lieu = contenu.splats instanceof PackedSplats
          ? new SplatMesh({ packedSplats: contenu.splats })
          : new SplatMesh({ fileBytes: new Uint8Array(await contenu.splats.arrayBuffer()), fileName: 'lieu.spz' });
        await lieu.initialized;
      } catch (e) {
        renderer.dispose();
        renderer.domElement.remove();
        if (!fini) setEtat((s) => ({ ...s, chargement: false, erreur: `Le lieu en 3D ne peut pas être affiché : ${e instanceof Error ? e.message : e}` }));
        return;
      }
      if (fini) { lieu.dispose(); renderer.dispose(); renderer.domElement.remove(); return; }
      scene.add(lieu);
      // Visite immersive sur téléphone (réalité augmentée) : un fond opaque cache la vraie pièce.
      const fond = new THREE.Mesh(new THREE.SphereGeometry(1500, 24, 16), new THREE.MeshBasicMaterial({ color: 0x10141b, side: THREE.BackSide }));
      fond.visible = false;
      scene.add(fond);

      // Champ de vision : celui de la photo, l'écran rempli (comme si l'on regardait par l'appareil photo).
      const L = infos?.largeur ?? 4, H = infos?.hauteur ?? 3, f = infos?.focalePx ?? 0.75 * Math.max(L, H);
      const dimensionner = () => {
        const w = el.clientWidth || 1, h = el.clientHeight || 1;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        // Écran plus étroit que la photo (téléphone tenu en hauteur) : toute la hauteur de la photo et
        // un peu de sa marge ; on tourne le téléphone pour voir les côtés. Sinon : toute la largeur.
        const demiV = Math.atan((H / 2 + 0.06 * Math.max(L, H)) / f), demiH = Math.atan(L / 2 / f);
        const v = camera.aspect < L / H ? demiV : Math.atan(Math.tan(demiH) / camera.aspect);
        camera.fov = Math.min(100, Math.max(40, THREE.MathUtils.radToDeg(2 * v)));
        camera.updateProjectionMatrix();
      };
      dimensionner();
      const ro = new ResizeObserver(dimensionner);
      ro.observe(el);

      const dep = new Deplacement(limitesPour(infos?.procheM ?? 1.2, infos?.obstacleM));
      const pas = new DetecteurPas();

      // Gyroscope et accéléromètre (« Marcher avec le téléphone »)
      const qTel = new THREE.Quaternion();
      const surOrientation = (e: DeviceOrientationEvent) => {
        if (e.alpha === null || e.beta === null || e.gamma === null) return;
        orientationTelephone(qTel, e.alpha, e.beta, e.gamma, angleEcran());
        if (c.capDepart === null) c.capDepart = capDe(qTel);
        c.gyro = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -c.capDepart).multiply(qTel);
      };
      const surMouvement = (e: DeviceMotionEvent) => {
        const a = e.accelerationIncludingGravity;
        if (!a || a.x === null || a.y === null || a.z === null) return;
        if (pas.mesure(Math.hypot(a.x, a.y, a.z), e.timeStamp / 1000)) dep.pas(capDe(camera.getWorldQuaternion(new THREE.Quaternion())));
      };
      c.marcher = () => {
        setEtat((s) => ({ ...s, marche: 'demande' }));
        const O = (window as unknown as { DeviceOrientationEvent?: Permissible }).DeviceOrientationEvent;
        const M = (window as unknown as { DeviceMotionEvent?: Permissible }).DeviceMotionEvent;
        if (!O || !M) { setEtat((s) => ({ ...s, marche: 'impossible' })); return; }
        // iPhone : l'autorisation se demande pendant le toucher.
        const demandes = [O.requestPermission?.(), M.requestPermission?.()];
        void Promise.all(demandes.map((p) => p ?? Promise.resolve('granted' as const))).then(
          (r) => {
            if (r.some((x) => x !== 'granted')) { setEtat((s) => ({ ...s, marche: 'refuse' })); return; }
            c.capDepart = null;
            window.addEventListener('deviceorientation', surOrientation);
            window.addEventListener('devicemotion', surMouvement);
            nettoyages.push(() => { window.removeEventListener('deviceorientation', surOrientation); window.removeEventListener('devicemotion', surMouvement); });
            setEtat((s) => ({ ...s, marche: 'oui' }));
            // Aucun capteur au bout d'une seconde (ordinateur) : on le dit.
            window.setTimeout(() => { if (!fini && !c.gyro) setEtat((s) => ({ ...s, marche: 'impossible' })); }, 1200);
          },
          () => setEtat((s) => ({ ...s, marche: 'refuse' })),
        );
      };

      // Glisser pour regarder (doigt ou souris)
      let glisse: { x: number; y: number; id: number } | null = null;
      const toile = renderer.domElement;
      const appui = (e: PointerEvent) => { glisse = { x: e.clientX, y: e.clientY, id: e.pointerId }; toile.setPointerCapture(e.pointerId); };
      const bouge = (e: PointerEvent) => {
        if (!glisse || glisse.id !== e.pointerId) return;
        const k = (camera.fov * Math.PI) / 180 / (el.clientHeight || 1);
        c.lacet += (e.clientX - glisse.x) * k;
        c.tangage = Math.max(-1.2, Math.min(1.2, c.tangage + (e.clientY - glisse.y) * k));
        glisse = { x: e.clientX, y: e.clientY, id: e.pointerId };
      };
      const relache = () => { glisse = null; };
      toile.addEventListener('pointerdown', appui);
      toile.addEventListener('pointermove', bouge);
      toile.addEventListener('pointerup', relache);
      toile.addEventListener('pointercancel', relache);

      // Visite immersive (casque, ou téléphone Android en réalité augmentée)
      const xr = (navigator as unknown as { xr?: XRSystem }).xr;
      if (xr) {
        void (async () => {
          for (const mode of ['immersive-vr', 'immersive-ar'] as ModeXr[]) {
            if (await xr.isSessionSupported(mode).catch(() => false)) { if (!fini) setEtat((s) => ({ ...s, xr: mode })); return; }
          }
        })();
        c.entrerXr = (mode) => {
          void xr.requestSession(mode, { optionalFeatures: ['local-floor'] }).then(async (session) => {
            fond.visible = mode === 'immersive-ar';
            await renderer.xr.setSession(session);
            setEtat((s) => ({ ...s, enXr: true }));
            session.addEventListener('end', () => { fond.visible = false; if (!fini) setEtat((s) => ({ ...s, enXr: false })); });
          }, (e) => setEtat((s) => ({ ...s, erreur: `La visite immersive n’a pas pu démarrer : ${e instanceof Error ? e.message : e}` })));
        };
      }

      // Boucle d'affichage
      let avant = performance.now();
      let bordAffiche = false;
      renderer.setAnimationLoop(() => {
        const t = performance.now();
        const dt = Math.min(0.1, (t - avant) / 1000);
        avant = t;
        if (c.recentrer) { c.recentrer = false; dep.recentrer(); c.lacet = 0; c.tangage = 0; c.capDepart = null; }
        if (!renderer.xr.isPresenting) {
          if (c.gyro) camera.quaternion.copy(c.gyro);
          else camera.quaternion.setFromEuler(new THREE.Euler(c.tangage, c.lacet, 0, 'YXZ'));
        }
        const cap = capDe(camera.getWorldQuaternion(new THREE.Quaternion()));
        const j = c.joystick.x || c.joystick.y ? c.joystick : c.clavier;
        dep.avancer(dt, cap, j, pas.intervalle);
        support.position.set(dep.x, 0, dep.z);
        if (dep.auBord !== bordAffiche) { bordAffiche = dep.auBord; setEtat((s) => ({ ...s, bord: bordAffiche })); }
        renderer.render(scene, camera);
      });
      setEtat((s) => ({ ...s, chargement: false }));

      nettoyages.push(() => {
        renderer.setAnimationLoop(null);
        void renderer.xr.getSession()?.end().catch(() => {});
        ro.disconnect();
        toile.removeEventListener('pointerdown', appui);
        toile.removeEventListener('pointermove', bouge);
        toile.removeEventListener('pointerup', relache);
        toile.removeEventListener('pointercancel', relache);
        lieu.dispose();
        renderer.dispose();
        toile.remove();
        c.marcher = null;
        c.entrerXr = null;
        c.gyro = null;
      });
    })();
    return () => { fini = true; for (const n of nettoyages) n(); };
  }, [ouverture]);

  // Joystick : le doigt (ou la souris) dans le cercle
  const RAYON = 56;
  const zoneJoystick = useRef<HTMLDivElement>(null);
  const toucherJoystick = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = zoneJoystick.current!.getBoundingClientRect();
    const v = lireJoystick(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2), RAYON);
    commandes.current.joystick = v;
    setDoigt(v);
  };
  const lacherJoystick = () => { commandes.current.joystick = { x: 0, y: 0 }; setDoigt(null); };

  const telecharger = async () => {
    setTelechargement(true);
    try { await ouverture.telecharger(); } finally { setTelechargement(false); }
  };

  const demo = inClaudeArtifact();
  const messageMarche =
    demo && etat.marche !== 'non' ? 'La marche avec le téléphone ne fonctionne pas dans cette démo : Claude, qui héberge la page, interdit les capteurs de mouvement. Elle fonctionnera dans la version installée. En attendant : joystick, et doigt pour regarder.'
    : etat.marche === 'refuse' ? 'Les capteurs de mouvement sont refusés. Sur iPhone : fermez et rouvrez la visite, puis touchez « Autoriser ». Le joystick et le doigt marchent toujours.'
    : etat.marche === 'impossible' ? 'Cet appareil n’a pas de capteurs de mouvement : regardez en glissant le doigt (ou la souris) et déplacez-vous avec le joystick ou les flèches du clavier.'
    : null;

  return (
    <div className="visio visite" role="dialog" aria-modal="true" aria-label={`Visite en 3D — ${ouverture.titre}`}>
      <div className="visio-entete">
        <div className="visio-titres">
          <span className="visio-titre">{ouverture.titre}</span>
          <span className="visio-sous-titre">Lieu en 3D</span>
        </div>
        <div className="visio-actions">
          <button type="button" className="visio-bouton" onClick={() => void telecharger()} disabled={telechargement} aria-label="Télécharger le lieu en 3D (.spz)">
            <IconeTelecharger /><span className="visio-masque-mobile">{telechargement ? 'Téléchargement…' : 'Télécharger'}</span>
          </button>
          <button ref={fermer} type="button" className="visio-bouton-carre" onClick={onFermer} aria-label="Fermer">
            <IconeFermer />
          </button>
        </div>
      </div>
      <div className="visite-corps" ref={hote}>
        {etat.chargement && <p className="visio-chargement"><span className="roue" aria-hidden="true" /> Ouverture du lieu en 3D…</p>}
        {etat.erreur && <p className="message message-erreur visite-erreur" role="alert">{etat.erreur}</p>}
        {!etat.chargement && !etat.erreur && (
          <>
            {etat.bord && <div className="visite-bord" aria-hidden="true" />}
            {etat.bord && <p className="visite-bulle visite-bulle-bord" role="status">Bord du lieu : la photo ne montre rien au-delà.</p>}
            {aide && (
              <div className="visite-aide" role="note">
                <p><strong>Regardez</strong> en tournant le téléphone (ou en glissant le doigt).</p>
                <p><strong>Avancez</strong> en marchant : le lieu avance avec vous, à chaque pas.</p>
                <p><strong>À gauche, à droite, en arrière</strong> : avec le joystick.</p>
                <button type="button" className="visio-bouton" onClick={() => setAide(false)}>Compris</button>
              </div>
            )}
            {messageMarche && <p className="visite-bulle" role="alert">{messageMarche}</p>}
            <div
              className="visite-joystick"
              ref={zoneJoystick}
              style={{ width: RAYON * 2, height: RAYON * 2 }}
              onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); toucherJoystick(e); }}
              onPointerMove={(e) => { if (e.buttons || e.pointerType === 'touch') toucherJoystick(e); }}
              onPointerUp={lacherJoystick}
              onPointerCancel={lacherJoystick}
              role="application"
              aria-label="Joystick : avancer, reculer, aller à gauche ou à droite"
            >
              <span className="visite-joystick-fleche visite-haut" aria-hidden="true">▲</span>
              <span className="visite-joystick-fleche visite-bas" aria-hidden="true">▼</span>
              <span className="visite-joystick-fleche visite-gauche" aria-hidden="true">◀</span>
              <span className="visite-joystick-fleche visite-droite" aria-hidden="true">▶</span>
              <span className="visite-joystick-pouce" style={{ transform: `translate(${(doigt?.x ?? 0) * RAYON * 0.6}px, ${-(doigt?.y ?? 0) * RAYON * 0.6}px)` }} />
            </div>
            <div className="visite-boutons">
              {etat.marche !== 'oui' && etat.marche !== 'impossible' && (
                <button type="button" className="visite-bouton visite-bouton-principal" onClick={() => { setAide(false); commandes.current.marcher?.(); }} disabled={etat.marche === 'demande'}>
                  {etat.marche === 'demande' ? 'Autorisation…' : 'Marcher avec le téléphone'}
                </button>
              )}
              {etat.xr && !etat.enXr && (
                <button type="button" className="visite-bouton" onClick={() => commandes.current.entrerXr?.(etat.xr!)}>
                  {etat.xr === 'immersive-vr' ? 'Ouvrir dans le casque' : 'Visite immersive'}
                </button>
              )}
              <button type="button" className="visite-bouton" onClick={() => { commandes.current.recentrer = true; }}>Revenir au départ</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
