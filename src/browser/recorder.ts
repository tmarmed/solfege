// Enregistrement au micro (MediaRecorder). Le navigateur demande l'autorisation la première fois.

export type MicError = 'indisponible' | 'refuse' | 'aucun' | 'autre';

export interface MicSession {
  /** Démarre l'enregistrement (après le décompte). */
  start(): void;
  /** Arrête et renvoie le fichier enregistré. */
  stop(): Promise<File>;
  /** Abandonne et libère le micro. */
  close(): void;
  /** Niveau du son, de 0 à 1. */
  level(): number;
}

/** Le navigateur sait-il enregistrer ici ? (site en https, hors page intégrée qui l'interdit) */
export function micSupported(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
}

/** La page interdit-elle le micro (page intégrée dans un cadre qui ne l'autorise pas) ? */
export function micBlockedByPage(): boolean {
  const policy = (document as unknown as { featurePolicy?: { allowsFeature(f: string): boolean } }).featurePolicy;
  try { return policy ? !policy.allowsFeature('microphone') : false; } catch { return false; }
}

export function micErrorOf(e: unknown): MicError {
  const name = (e as { name?: string })?.name ?? '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'refuse';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'aucun';
  return 'autre';
}

/** Ouvre le micro (c'est ici que le navigateur demande l'autorisation). */
export async function openMic(): Promise<MicSession> {
  // Pour de la musique : pas de suppression d'écho ni de bruit, pas de volume automatique.
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
  });
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx();
  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  source.connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  // Sur les appareils Apple, le format MP4 (AAC) est le plus sûr ; ailleurs, WebM (Opus).
  const apple = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) && /AppleWebKit/.test(navigator.userAgent) && !/Chrome\/|Edg\//.test(navigator.userAgent) || /iPhone|iPad|iPod/.test(navigator.userAgent);
  const ordre = apple ? ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'] : ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  const mime = ordre.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
  const recorder = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 192000 } : undefined);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const close = () => {
    try { if (recorder.state !== 'inactive') recorder.stop(); } catch { /* déjà arrêté */ }
    stream.getTracks().forEach((t) => t.stop());
    void ctx.close().catch(() => {});
  };
  return {
    start: () => recorder.start(1000),
    stop: () =>
      new Promise<File>((resolve, reject) => {
        recorder.onstop = () => {
          const type = recorder.mimeType || mime || 'audio/webm';
          const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
          const blob = new Blob(chunks, { type });
          close();
          if (!blob.size) reject(new Error('L’enregistrement est vide.'));
          else resolve(new File([blob], `enregistrement.${ext}`, { type }));
        };
        try { recorder.stop(); } catch (e) { close(); reject(e instanceof Error ? e : new Error(String(e))); }
      }),
    close,
    level: () => {
      analyser.getFloatTimeDomainData(buf);
      let peak = 0;
      for (let i = 0; i < buf.length; i++) { const v = Math.abs(buf[i]); if (v > peak) peak = v; }
      return Math.min(1, peak * 1.4);
    },
  };
}
