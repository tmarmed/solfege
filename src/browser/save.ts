// Enregistrement d'un fichier produit par l'application sur l'appareil.
// – Sur un site normal : téléchargement classique.
// – Dans une page hébergée par Claude (artefact) : les téléchargements directs sont interdits, on passe
//   par la fonction « downloads » de la plateforme, qui n'accepte que certains formats (PDF, ZIP…) ;
//   les autres (MusicXML, MIDI, audio) sont donc rangés dans une archive ZIP.

interface ClaudeDownloads { save(req: { filename: string; data: Blob }): Promise<{ status: string }> }
interface ClaudeRuntime { use(name: string): Promise<unknown> }

const ALLOWED = new Set(['gif', 'png', 'jpg', 'jpeg', 'webp', 'mp4', 'webm', 'txt', 'json', 'md', 'docx', 'pptx', 'epub', 'csv', 'ttf', 'html', 'svg', 'pdf', 'xlsx', 'zip']);

function claudeRuntime(): ClaudeRuntime | null {
  const c = (window as unknown as { claude?: ClaudeRuntime }).claude;
  return c && typeof c.use === 'function' ? c : null;
}

/** Vrai si la page tourne dans un artefact Claude. */
export function inClaudeArtifact(): boolean {
  return claudeRuntime() !== null;
}

let crcTable: Uint32Array | null = null;
function crc32(data: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) crc = crcTable[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Archive ZIP sans compression (format « stored »), écrite à la main : aucune dépendance. */
export async function makeZip(files: { name: string; blob: Blob }[]): Promise<Blob> {
  const enc = new TextEncoder();
  const parts: BlobPart[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const data = new Uint8Array(await f.blob.arrayBuffer());
    const name = enc.encode(f.name);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true); // noms en UTF-8
    local.setUint16(8, 0, true); local.setUint16(10, 0, true); local.setUint16(12, 0x21, true);
    local.setUint32(14, crc, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true); local.setUint16(28, 0, true);
    parts.push(local.buffer, name as BlobPart, data as BlobPart);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 0, true); cd.setUint16(12, 0, true); cd.setUint16(14, 0x21, true);
    cd.setUint32(16, crc, true); cd.setUint32(20, data.length, true); cd.setUint32(24, data.length, true);
    cd.setUint16(28, name.length, true); cd.setUint32(42, offset, true);
    const entry = new Uint8Array(46 + name.length);
    entry.set(new Uint8Array(cd.buffer)); entry.set(name, 46);
    central.push(entry);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((a, c) => a + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...(central as BlobPart[]), end.buffer], { type: 'application/zip' });
}

/** Enregistre un fichier. Renvoie un message d'erreur lisible, ou null si tout s'est bien passé. */
export async function saveFile(blob: Blob, name: string): Promise<string | null> {
  const runtime = claudeRuntime();
  if (!runtime) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    return null;
  }
  const downloads = (await runtime.use('downloads').catch(() => null)) as ClaudeDownloads | null;
  if (!downloads) return 'L’enregistrement de fichiers n’est pas disponible dans cette vue. Ouvrez la page dans un navigateur sur ordinateur.';
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  try {
    if (ALLOWED.has(ext)) await downloads.save({ filename: name, data: blob });
    else await downloads.save({ filename: `${name}.zip`, data: await makeZip([{ name, blob }]) });
    return null;
  } catch (e) {
    const code = (e as { code?: string })?.code;
    if (code === 'declined') return null;
    if (code === 'rate_limited') return 'Un enregistrement est déjà en cours : validez-le ou patientez un instant.';
    if (code === 'host_unavailable') return 'Cette application ne peut pas enregistrer de fichiers : ouvrez la page dans un navigateur.';
    return 'Le fichier n’a pas pu être enregistré.';
  }
}
