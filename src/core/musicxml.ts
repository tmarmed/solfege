// Écriture de la partition au format MusicXML 3.1 (lisible par MuseScore, Finale, Sibelius…).

import { spellPitch } from './key';
import { DURATION_TYPES, layoutStaff } from './score';
import type { PartScore, Score, ScoreLayout, StaffScore, WrittenNote } from './score';

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function clefXml(staff: StaffScore, number: number, multi: boolean): string {
  const num = multi ? ` number="${number}"` : '';
  switch (staff.clef) {
    case 'F': return `<clef${num}><sign>F</sign><line>4</line></clef>`;
    case 'F8vb': return `<clef${num}><sign>F</sign><line>4</line><clef-octave-change>-1</clef-octave-change></clef>`;
    case 'G8vb': return `<clef${num}><sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef>`;
    case 'percussion': return `<clef${num}><sign>percussion</sign></clef>`;
    case 'TAB': return `<clef${num}><sign>TAB</sign><line>5</line></clef>`;
    default: return `<clef${num}><sign>G</sign><line>2</line></clef>`;
  }
}

// Batterie : hauteur MIDI General MIDI → position sur la portée et tête de note.
const DRUM_DISPLAY: Record<number, { step: string; octave: number; head?: string; stem: string }> = {
  36: { step: 'F', octave: 4, stem: 'down' }, // grosse caisse
  38: { step: 'C', octave: 5, stem: 'up' }, // caisse claire
  42: { step: 'G', octave: 5, head: 'x', stem: 'up' }, // charleston
  49: { step: 'A', octave: 5, head: 'x', stem: 'up' }, // cymbale
  45: { step: 'A', octave: 4, stem: 'up' }, // tom
};

function noteXml(w: WrittenNote, staffIdx: number, part: PartScore, layout: ScoreLayout, multi: boolean): string {
  const dt = DURATION_TYPES[w.dur];
  const voice = staffIdx + 1;
  const staffTag = multi ? `<staff>${staffIdx + 1}</staff>` : '';
  const typeTag = dt ? `<type>${dt.type}</type>${'<dot/>'.repeat(dt.dots)}` : '';
  if (w.pitches.length === 0) {
    const measureAttr = w.wholeMeasureRest ? ' measure="yes"' : '';
    return `<note><rest${measureAttr}/><duration>${w.dur}</duration><voice>${voice}</voice>${w.wholeMeasureRest ? '' : typeTag}${staffTag}</note>`;
  }
  const staff = part.staves[staffIdx];
  let out = '';
  w.pitches.forEach((p, i) => {
    let pitchXml: string;
    let extra = '';
    if (staff.clef === 'percussion') {
      const d = DRUM_DISPLAY[p] ?? DRUM_DISPLAY[38];
      pitchXml = `<unpitched><display-step>${d.step}</display-step><display-octave>${d.octave}</display-octave></unpitched>`;
      extra = `<stem>${d.stem}</stem>${d.head ? `<notehead>${d.head}</notehead>` : ''}`;
    } else {
      const s = spellPitch(p, layout.key);
      pitchXml = `<pitch><step>${s.step}</step>${s.alter ? `<alter>${s.alter}</alter>` : ''}<octave>${s.octave}</octave></pitch>`;
    }
    const ties = `${w.tieStop ? '<tie type="stop"/>' : ''}${w.tieStart ? '<tie type="start"/>' : ''}`;
    const tech = staff.clef === 'TAB' && w.tab?.[i] ? `<technical><string>${w.tab[i].string}</string><fret>${w.tab[i].fret}</fret></technical>` : '';
    const tied = w.tieStop || w.tieStart || tech
      ? `<notations>${w.tieStop ? '<tied type="stop"/>' : ''}${w.tieStart ? '<tied type="start"/>' : ''}${tech}</notations>`
      : '';
    out += `<note>${i > 0 ? '<chord/>' : ''}${pitchXml}<duration>${w.dur}</duration>${ties}<voice>${voice}</voice>${typeTag}${extra}${staffTag}${tied}</note>`;
  });
  return out;
}

function partXml(part: PartScore, layout: ScoreLayout, withTempo: boolean): string {
  const multi = part.staves.length > 1;
  const laid = part.staves.map((s) => layoutStaff(s.events, layout));
  let xml = `<part id="${part.id}">`;
  for (let m = 0; m < layout.nMeasures; m++) {
    const pickup = m === 0 && layout.firstMeasureUnits < layout.unitsPerMeasure;
    const number = layout.firstMeasureUnits < layout.unitsPerMeasure ? m : m + 1;
    xml += `<measure number="${number}"${pickup ? ' implicit="yes"' : ''}>`;
    if (m === 0) {
      xml += `<attributes><divisions>4</divisions><key><fifths>${part.family === 'batterie' ? 0 : layout.key.fifths}</fifths><mode>${layout.key.mode}</mode></key>`;
      xml += `<time><beats>${layout.meter.numerator}</beats><beat-type>${layout.meter.denominator}</beat-type></time>`;
      if (multi) xml += `<staves>${part.staves.length}</staves>`;
      part.staves.forEach((s, i) => { xml += clefXml(s, i + 1, multi); });
      part.staves.forEach((s, i) => {
        if (s.clef !== 'TAB') return;
        const tuning = [['E', 2], ['A', 2], ['D', 3], ['G', 3], ['B', 3], ['E', 4]];
        xml += `<staff-details${multi ? ` number="${i + 1}"` : ''}><staff-lines>6</staff-lines>${tuning.map(([st, oc], l) => `<staff-tuning line="${l + 1}"><tuning-step>${st}</tuning-step><tuning-octave>${oc}</tuning-octave></staff-tuning>`).join('')}</staff-details>`;
      });
      xml += `</attributes>`;
      if (withTempo) {
        const unit = layout.unitsPerBeat === 6 ? '<beat-unit>quarter</beat-unit><beat-unit-dot/>' : '<beat-unit>quarter</beat-unit>';
        const quarterBpm = layout.unitsPerBeat === 6 ? layout.bpm * 1.5 : layout.bpm;
        xml += `<direction placement="above"><direction-type><metronome>${unit}<per-minute>${Math.round(layout.bpm)}</per-minute></metronome></direction-type><sound tempo="${Math.round(quarterBpm)}"/></direction>`;
      }
    }
    const measureLen = m === 0 ? layout.firstMeasureUnits : layout.unitsPerMeasure;
    laid.forEach((staffMeasures, si) => {
      if (si > 0) xml += `<backup><duration>${measureLen}</duration></backup>`;
      for (const w of staffMeasures[m]) xml += noteXml(w, si, part, layout, multi);
    });
    if (m === layout.nMeasures - 1) xml += `<barline location="right"><bar-style>light-heavy</bar-style></barline>`;
    xml += `</measure>`;
  }
  return xml + `</part>`;
}

/** Partition complète (toutes les parties) ou d'un seul instrument (`only`). */
export function toMusicXml(score: Score, only?: string): string {
  const parts = only ? score.parts.filter((p) => p.id === only) : score.parts;
  const { layout } = score;
  const title = only && parts[0] ? `${layout.title} — ${parts[0].name}` : layout.title;
  let xml = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtd/partwise.dtd">\n`;
  xml += `<score-partwise version="3.1"><work><work-title>${esc(title)}</work-title></work>`;
  xml += `<identification><encoding><software>Solfège</software></encoding></identification><part-list>`;
  for (const p of parts) {
    xml += `<score-part id="${p.id}"><part-name>${esc(p.name)}</part-name><score-instrument id="${p.id}-I1"><instrument-name>${esc(p.name)}</instrument-name></score-instrument>`;
    xml += `<midi-instrument id="${p.id}-I1"><midi-channel>${p.family === 'batterie' ? 10 : 1}</midi-channel><midi-program>${p.midiProgram + 1}</midi-program></midi-instrument></score-part>`;
  }
  xml += `</part-list>`;
  parts.forEach((p, i) => { xml += partXml(p, layout, i === 0); });
  return xml + `</score-partwise>\n`;
}
