// Téléchargement des modèles d'IA, commun à toutes les applications du socle (Solfège, Balade).
// Le modèle peut être livré entier ou en morceaux (hébergeurs qui limitent la taille par fichier).

const CACHE = 'solfege-modeles-v1';

/**
 * Télécharge un modèle d'IA une seule fois : il est ensuite gardé dans le cache du navigateur.
 * `report` reçoit l'avancement (0 à 1) et le message à afficher.
 */
export async function fetchModel(url: string, label: string, report: (f: number, m: string) => void): Promise<ArrayBuffer> {
  let cache: Cache | null = null;
  try { cache = await caches.open(CACHE); } catch { /* navigation privée */ }
  const hit = await cache?.match(url);
  if (hit) return hit.arrayBuffer();
  // Certains hébergements limitent la taille par fichier : le modèle peut être livré en morceaux
  // (« fichier.parts.json » donne leur liste et la taille totale).
  const manifest = await fetch(url + '.parts.json').then((r) => (r.ok ? (r.json() as Promise<{ parts: string[]; size: number; sizes?: number[]; encoding?: string }>) : null)).catch(() => null);
  if (manifest && Array.isArray(manifest.parts)) {
    const buf = new Uint8Array(manifest.size);
    let got = 0;
    const dir = url.slice(0, url.lastIndexOf('/') + 1);
    for (const part of manifest.parts) {
      const r = await fetch(dir + part);
      if (!r.ok) throw new Error(`Téléchargement impossible : ${label} (${r.status})`);
      if (manifest.encoding === 'wasm') {
        // morceau emballé dans un module WebAssembly qui ne contient que des données (sa mémoire) :
        // un format binaire accepté par l'hébergement, sans surpoids
        const { instance } = await WebAssembly.instantiate(await r.arrayBuffer());
        const size = manifest.sizes?.[manifest.parts.indexOf(part)] ?? 0;
        buf.set(new Uint8Array((instance.exports.m as WebAssembly.Memory).buffer, 0, size), got);
        got += size;
      } else {
        const bytes = new Uint8Array(await r.arrayBuffer());
        buf.set(bytes, got);
        got += bytes.length;
      }
      report(got / manifest.size, `Téléchargement du modèle « ${label} » ${Math.round((100 * got) / manifest.size)} % (une seule fois)`);
    }
    if (got !== manifest.size) throw new Error(`Téléchargement incomplet : ${label}`);
    try { await cache?.put(url, new Response(buf, { headers: { 'content-type': 'application/octet-stream' } })); } catch { /* quota */ }
    return buf.buffer;
  }
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Téléchargement impossible : ${label} (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    if (total) report(got / total, `Téléchargement du modèle « ${label} » ${Math.round((100 * got) / total)} % (une seule fois)`);
  }
  const buf = new Uint8Array(got);
  let o = 0;
  for (const c of chunks) { buf.set(c, o); o += c.length; }
  try { await cache?.put(url, new Response(buf, { headers: { 'content-type': 'application/octet-stream' } })); } catch { /* quota */ }
  return buf.buffer;
}
