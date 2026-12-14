// Transcription avec Whisper (OpenAI, licence MIT), modèles ONNX de sherpa-onnx (encodeur + décodeur,
// version int8). Le son (16 kHz, mono) est découpé en tranches de 30 s ; chaque tranche est décodée mot à
// mot avec les horodatages de Whisper, qui donnent les sous-titres.

import type * as Ort from 'onnxruntime-web';

type OrtTensor = Ort.Tensor;

const FREQUENCE = 16000, PAS = 160, FENETRE = 400, MELS = 80, TRAMES = 3000, SECONDES_PAR_HORODATAGE = 0.02;
const FIN = 50257, DEBUT = 50258, PREMIERE_LANGUE = 50259, DERNIERE_LANGUE = 50357, TRANSCRIRE = 50359, SANS_HORODATAGE = 50363, HORODATAGE = 50364, VOCABULAIRE = 51865;
const CONTEXTE = 448;
const LANGUES = 'en,zh,de,es,ru,ko,fr,ja,pt,tr,pl,ca,nl,ar,sv,it,id,hi,fi,vi,he,uk,el,ms,cs,ro,da,hu,ta,no,th,ur,hr,bg,lt,la,mi,ml,cy,sk,te,fa,lv,bn,sr,az,sl,kn,et,mk,br,eu,is,hy,ne,mn,bs,kk,sq,sw,gl,mr,pa,si,km,sn,yo,so,af,oc,ka,be,tg,sd,gu,am,yi,lo,uz,fo,ht,ps,tk,nn,mt,sa,lb,my,bo,tl,mg,as,tt,haw,ln,ha,ba,jw,su,yue'.split(',');
// Jetons à ne jamais écrire (bruits, symboles), comme dans Whisper.
const SUPPRIMES = [1, 2, 7, 8, 9, 10, 14, 25, 26, 27, 28, 29, 31, 58, 59, 60, 61, 62, 63, 90, 91, 92, 93, 359, 503, 522, 542, 873, 893, 902, 918, 922, 931, 1350, 1853, 1982, 2460, 2627, 3246, 3253, 3268, 3536, 3846, 3961, 4183, 4667, 6585, 6647, 7273, 9061, 9383, 10428, 10929, 11938, 12033, 12331, 12562, 13793, 14157, 14635, 15265, 15618, 16553, 16604, 18362, 18956, 20075, 21675, 22520, 26130, 26161, 26435, 28279, 29464, 31650, 32302, 32470, 36865, 42863, 47425, 49870, 50254];

export interface Segment { debut: number; fin: number; texte: string }

let filtres: Float32Array | null = null, cosinus: Float32Array | null = null, sinus: Float32Array | null = null, hann: Float32Array | null = null;

/** Banc de filtres mel de Whisper (80 bandes, échelle de Slaney). */
function bancMel(): Float32Array {
  const versMel = (f: number) => (f >= 1000 ? 15 + Math.log(f / 1000) / (Math.log(6.4) / 27) : f / (200 / 3));
  const versHz = (m: number) => (m >= 15 ? 1000 * Math.exp((Math.log(6.4) / 27) * (m - 15)) : (200 / 3) * m);
  const points = Array.from({ length: MELS + 2 }, (_, i) => versHz((versMel(8000) * i) / (MELS + 1)));
  const banc = new Float32Array(MELS * 201);
  for (let m = 0; m < MELS; m++) {
    const norme = 2 / (points[m + 2] - points[m]);
    for (let k = 0; k < 201; k++) {
      const f = (k * FREQUENCE) / FENETRE;
      const monte = (f - points[m]) / (points[m + 1] - points[m]), descend = (points[m + 2] - f) / (points[m + 2] - points[m + 1]);
      banc[m * 201 + k] = Math.max(0, Math.min(monte, descend)) * norme;
    }
  }
  return banc;
}

/** Spectrogramme log-mel de Whisper : 80 × trames (une trame toutes les 10 ms). */
export function logMel(son: Float32Array): { mel: Float32Array; trames: number } {
  if (!filtres) {
    filtres = bancMel();
    hann = new Float32Array(FENETRE);
    for (let i = 0; i < FENETRE; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FENETRE);
    cosinus = new Float32Array(201 * FENETRE);
    sinus = new Float32Array(201 * FENETRE);
    for (let k = 0; k < 201; k++) for (let i = 0; i < FENETRE; i++) { cosinus[k * FENETRE + i] = Math.cos((2 * Math.PI * k * i) / FENETRE); sinus[k * FENETRE + i] = Math.sin((2 * Math.PI * k * i) / FENETRE); }
  }
  const trames = Math.max(1, Math.floor(son.length / PAS));
  const echantillon = (i: number) => {
    const n = son.length;
    if (n === 1) return son[0];
    let j = i;
    while (j < 0 || j >= n) j = j < 0 ? -j : 2 * (n - 1) - j; // miroir aux bords, comme Whisper
    return son[j];
  };
  const mel = new Float32Array(MELS * trames), tranche = new Float32Array(FENETRE), puissance = new Float32Array(201);
  let max = -Infinity;
  for (let t = 0; t < trames; t++) {
    const debut = t * PAS - FENETRE / 2;
    for (let i = 0; i < FENETRE; i++) tranche[i] = echantillon(debut + i) * hann![i];
    for (let k = 0; k < 201; k++) {
      let re = 0, im = 0;
      const o = k * FENETRE;
      for (let i = 0; i < FENETRE; i++) { re += tranche[i] * cosinus![o + i]; im -= tranche[i] * sinus![o + i]; }
      puissance[k] = re * re + im * im;
    }
    for (let m = 0; m < MELS; m++) {
      let s = 0;
      const o = m * 201;
      for (let k = 0; k < 201; k++) s += filtres[o + k] * puissance[k];
      const v = Math.log10(Math.max(s, 1e-10));
      mel[m * trames + t] = v;
      if (v > max) max = v;
    }
  }
  for (let i = 0; i < mel.length; i++) mel[i] = (Math.max(mel[i], max - 8) + 4) / 4;
  return { mel, trames };
}

/** Tranche de 30 s du spectrogramme (complétée par des zéros). */
function tranche(mel: Float32Array, trames: number, depart: number): Float32Array {
  const sortie = new Float32Array(MELS * TRAMES), n = Math.min(TRAMES, trames - depart);
  for (let m = 0; m < MELS; m++) sortie.set(mel.subarray(m * trames + depart, m * trames + depart + n), m * TRAMES);
  return sortie;
}

/** Fichier des jetons de sherpa-onnx : « <octets en base64> <numéro> » par ligne. */
function lireJetons(octets: Uint8Array): Uint8Array[] {
  const jetons: Uint8Array[] = [];
  for (const ligne of new TextDecoder().decode(octets).split('\n')) {
    const [b64, numero] = ligne.trim().split(/\s+/);
    if (numero === undefined) continue;
    let brut: string;
    try { brut = atob(b64); } catch { brut = b64; }
    jetons[Number(numero)] = Uint8Array.from(brut, (c) => c.charCodeAt(0));
  }
  return jetons;
}

function texteDe(ids: number[], jetons: Uint8Array[]): string {
  const morceaux = ids.filter((i) => i < FIN).map((i) => jetons[i] ?? new Uint8Array());
  const tout = new Uint8Array(morceaux.reduce((n, m) => n + m.length, 0));
  let o = 0;
  for (const m of morceaux) { tout.set(m, o); o += m.length; }
  return new TextDecoder().decode(tout).trim();
}

/** Boucle de répétition à la fin (« merci merci merci… ») : position où la couper, ou -1. */
function repetition(ids: number[]): number {
  for (let l = 1; l <= 8; l++) {
    let fois = 1, p = ids.length - l;
    while (p - l >= 0 && ids.slice(p - l, p).every((x, i) => x === ids[p + i])) { fois++; p -= l; }
    if (fois >= (l === 1 ? 8 : 4)) return p + l;
  }
  return -1;
}

function logSoftmax(x: Float32Array): Float32Array {
  let max = -Infinity;
  for (const v of x) if (v > max) max = v;
  let s = 0;
  for (const v of x) s += Math.exp(v - max);
  const l = max + Math.log(s);
  return x.map((v) => v - l);
}

export async function transcrire(
  ort: typeof Ort,
  encodeur: Ort.InferenceSession,
  decodeur: Ort.InferenceSession,
  fichierJetons: Uint8Array,
  son: Float32Array,
  langueVoulue: string,
  avancer: (fraction: number, message: string) => void,
): Promise<{ langue: string; segments: Segment[] }> {
  const jetons = lireJetons(fichierJetons);
  avancer(0, 'Préparation du son');
  const { mel, trames } = logMel(son);
  const dureeTotale = son.length / FREQUENCE;
  const mmss = (s: number) => `${Math.floor(s / 60)} min ${String(Math.floor(s % 60)).padStart(2, '0')} s`;
  let croise: { k: OrtTensor; v: OrtTensor } | null = null;
  let couches = 0, largeur = 0;
  const caches = () => [0, 1].map(() => new ort.Tensor('float32', new Float32Array(couches * CONTEXTE * largeur), [couches, 1, CONTEXTE, largeur])) as [OrtTensor, OrtTensor];
  const decoder = async (ids: number[], position: number, k: OrtTensor, v: OrtTensor) => {
    const r = await decodeur.run({
      tokens: new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
      in_n_layer_self_k_cache: k,
      in_n_layer_self_v_cache: v,
      n_layer_cross_k: croise!.k,
      n_layer_cross_v: croise!.v,
      offset: new ort.Tensor('int64', BigInt64Array.from([BigInt(position)]), [1]),
    });
    const tout = r.logits.data as Float32Array;
    const logits = tout.slice(tout.length - VOCABULAIRE);
    r.logits.dispose();
    return { logits, k: r.out_n_layer_self_k_cache, v: r.out_n_layer_self_v_cache };
  };
  let langue = langueVoulue === 'auto' ? '' : langueVoulue;
  const segments: Segment[] = [];
  let depart = 0;
  while (depart < trames - 10) {
    avancer(Math.min(0.99, depart / trames), `Transcription : ${mmss(depart / 100)} sur ${mmss(dureeTotale)}`);
    const t0 = depart / 100, longueur = Math.min(TRAMES, trames - depart);
    const enc = await encodeur.run({ mel: new ort.Tensor('float32', tranche(mel, trames, depart), [1, MELS, TRAMES]) });
    croise?.k.dispose();
    croise?.v.dispose();
    croise = { k: enc.n_layer_cross_k, v: enc.n_layer_cross_v };
    [couches, , , largeur] = croise.k.dims as number[];
    let [k, v] = caches();
    if (!langue) {
      // Langue reconnue : le jeton de langue le plus probable après « début ».
      const r = await decoder([DEBUT], 0, k, v);
      r.k.dispose(); r.v.dispose(); k.dispose(); v.dispose();
      let meilleur = PREMIERE_LANGUE;
      for (let i = PREMIERE_LANGUE; i <= DERNIERE_LANGUE; i++) if (r.logits[i] > r.logits[meilleur]) meilleur = i;
      langue = LANGUES[meilleur - PREMIERE_LANGUE] ?? 'en';
      [k, v] = caches();
    }
    const debut = [DEBUT, PREMIERE_LANGUE + Math.max(0, LANGUES.indexOf(langue)), TRANSCRIRE];
    let etat = await decoder(debut, 0, k, v);
    k.dispose(); v.dispose();
    let position = debut.length;
    const ids: number[] = [];
    const dernierHorodatage = HORODATAGE + Math.round(longueur / 100 / SECONDES_PAR_HORODATAGE);
    while (position < CONTEXTE - 1 && ids.length < 224) {
      const l = etat.logits;
      l[SANS_HORODATAGE] = -Infinity;
      for (const s of SUPPRIMES) l[s] = -Infinity;
      for (let i = DEBUT; i < HORODATAGE; i++) l[i] = -Infinity;
      const dernier = ids[ids.length - 1], avant = ids[ids.length - 2];
      if (!ids.length) {
        for (let i = 0; i < HORODATAGE; i++) l[i] = -Infinity; // on commence par un horodatage
        for (let i = 50414; i < VOCABULAIRE; i++) l[i] = -Infinity; // au plus 1 s après le début
      } else if (dernier >= HORODATAGE) {
        if (avant === undefined || avant >= HORODATAGE) for (let i = HORODATAGE; i < VOCABULAIRE; i++) l[i] = -Infinity;
        else for (let i = 0; i < FIN; i++) l[i] = -Infinity;
      }
      const horodatages = ids.filter((i) => i >= HORODATAGE);
      if (horodatages.length) {
        const minimum = horodatages[horodatages.length - 1] + (dernier >= HORODATAGE && avant !== undefined && avant < HORODATAGE ? 0 : 1);
        for (let i = HORODATAGE; i < Math.min(minimum, VOCABULAIRE); i++) l[i] = -Infinity;
      }
      for (let i = dernierHorodatage + 1; i < VOCABULAIRE; i++) l[i] = -Infinity;
      // Si un horodatage est globalement plus probable que n'importe quel mot, on en met un.
      const p = logSoftmax(l);
      let maxTexte = -Infinity;
      for (let i = 0; i < HORODATAGE; i++) if (p[i] > maxTexte) maxTexte = p[i];
      let maxHeure = -Infinity;
      for (let i = HORODATAGE; i < VOCABULAIRE; i++) if (p[i] > maxHeure) maxHeure = p[i];
      if (maxHeure > -Infinity) {
        let s = 0;
        for (let i = HORODATAGE; i < VOCABULAIRE; i++) s += Math.exp(p[i] - maxHeure);
        if (maxHeure + Math.log(s) > maxTexte) for (let i = 0; i < HORODATAGE; i++) l[i] = -Infinity;
      }
      let choisi = 0;
      for (let i = 1; i < VOCABULAIRE; i++) if (l[i] > l[choisi]) choisi = i;
      if (choisi === FIN) break;
      ids.push(choisi);
      const coupe = repetition(ids);
      if (coupe >= 0) { ids.length = coupe; break; }
      const precedent = etat;
      etat = await decoder([choisi], position, precedent.k, precedent.v);
      precedent.k.dispose(); precedent.v.dispose();
      position++;
    }
    etat.k.dispose(); etat.v.dispose();
    // Découpage en phrases horodatées.
    let ouverture: number | null = null, mots: number[] = [], derniereFin = -1;
    for (const id of ids) {
      if (id >= HORODATAGE) {
        const t = (id - HORODATAGE) * SECONDES_PAR_HORODATAGE;
        if (ouverture === null) ouverture = t;
        else {
          const texte = texteDe(mots, jetons);
          if (texte) segments.push({ debut: t0 + ouverture, fin: t0 + t, texte });
          derniereFin = t;
          ouverture = null;
          mots = [];
        }
      } else mots.push(id);
    }
    const reste = texteDe(mots, jetons), pleine = longueur === TRAMES;
    // Phrase coupée en fin de tranche : elle sera reprise au début de la tranche suivante.
    if (reste && !(pleine && derniereFin > 0)) {
      segments.push({ debut: t0 + (ouverture ?? Math.max(0, derniereFin)), fin: t0 + longueur / 100, texte: reste });
      derniereFin = -1;
    }
    const finitParHorodatage = ids.length >= 2 && ids[ids.length - 1] >= HORODATAGE && ids[ids.length - 2] < HORODATAGE;
    depart += !pleine || finitParHorodatage || derniereFin <= 0 ? longueur : Math.max(100, Math.round(derniereFin * 100));
  }
  croise?.k.dispose();
  croise?.v.dispose();
  avancer(1, 'Transcription terminée');
  return { langue: langue || 'en', segments };
}
