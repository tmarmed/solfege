// Recherche des meilleurs seuils de transcription sur le corpus : npx tsx tests/tune.ts
import { execFileSync } from 'node:child_process';
import { TUNE } from '../src/solfege/core/pipeline';
void TUNE;
const pieces = ['01_piano_melodie', '02_piano_deux_mains', '03_guitare_melodie', '04_guitare_arpeges', '05_piano_bach', '06_piano_ragtime', '07_duo_guitare_piano'];
for (const minAmp of [0.38, 0.33]) for (const onsetThresh of [0.5, 0.4, 0.3]) for (const frameThresh of [0.3, 0.2]) for (const minNoteLen of [8, 5]) {
  const env = { ...process.env, SOLFEGE_TUNE: JSON.stringify({ minAmp, onsetThresh, frameThresh, minNoteLen }) };
  const out = execFileSync('npx', ['tsx', 'tests/run.ts', ...pieces, '--mode', 'solo', '--fresh'], { env, encoding: 'utf8' });
  const fs = [...out.matchAll(/notes F=\s*(\d+) \(P\s*(\d+) R\s*(\d+)\)/g)].map((m) => Number(m[1]));
  console.log(JSON.stringify({ minAmp, onsetThresh, frameThresh, minNoteLen }), fs.join(' '), 'moy', (fs.reduce((a, b) => a + b, 0) / fs.length).toFixed(1));
}
