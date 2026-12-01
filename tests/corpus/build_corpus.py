#!/usr/bin/env python3
"""Construit le corpus de test (MIDI + audio OGG + vérité terrain JSON).

Usage :
    python build_corpus.py            # construit tout puis vérifie
    python build_corpus.py 01 06      # ne construit que les pièces dont le nom commence par 01 / 06
    python build_corpus.py --check    # vérifie seulement les fichiers existants

Dépendances : music21, pretty_midi, numpy, soundfile ; binaires fluidsynth + ffmpeg ;
soundfont General MIDI FluidR3_GM (paquet apt fluid-soundfont-gm).
Tout est déterministe (graines fixes) ; seules des musiques du domaine public sont utilisées.
"""
import json
import os
import random
import subprocess
import sys
import tempfile
import zlib

import numpy as np
import pretty_midi
import soundfile as sf

HERE = os.path.dirname(os.path.abspath(__file__))
SOUNDFONT = os.environ.get("SOUNDFONT", "/usr/share/sounds/sf2/FluidR3_GM.sf2")
SR = 44100
PPQ = 960
TAIL_S = 1.5          # queue de résonance gardée après la dernière note
PEAK = 10 ** (-1 / 20)  # -1 dBFS

NOTE_PC = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def pitch(name):
    """'F#4' -> 66 (C4 = 60)."""
    pc = NOTE_PC[name[0]]
    rest = name[1:]
    while rest[0] in "#b":
        pc += 1 if rest[0] == "#" else -1
        rest = rest[1:]
    return 12 * (int(rest) + 1) + pc


def melody(spec, start=0.0, vel=80, transpose=0, staff=None):
    """'E4:1 F4:.5 r:1 ...' -> liste de notes {p, b, d, v}. Durées en noires."""
    notes, t = [], start
    for tok in spec.split():
        if tok == "|":
            continue
        name, dur = tok.split(":")
        dur = float(dur)
        if name != "r":
            n = {"p": pitch(name) + transpose, "b": t, "d": dur, "v": vel}
            if staff:
                n["staff"] = staff
            notes.append(n)
        t += dur
    return notes, t


def inst(nom, famille, programme, notes, percussion=False, artic=0.92, volume=100):
    return {"nom": nom, "famille": famille, "programme": programme, "percussion": percussion,
            "notes": notes, "artic": artic, "volume": volume}


# --------------------------------------------------------------------------- music21
def from_corpus(path, measures, part_indices=None):
    """Extrait les notes (liaisons fusionnées, sans ornements ni petites notes) des mesures
    listées d'une œuvre du corpus music21. Retourne [liste de notes par partie], longueur totale."""
    from music21 import corpus
    score = corpus.parse(path)
    parts = list(score.parts)
    if part_indices is not None:
        parts = [parts[i] for i in part_indices]
    out, total = [], 0.0
    for part in parts:
        notes, pending, t = [], {}, 0.0
        byn = {}
        for m in part.getElementsByClass("Measure"):
            byn.setdefault(m.number, []).append(m)  # une mesure coupée par une reprise porte 2 fois le même numéro
        for m in [m for num in measures for m in byn[num]]:
            for el in m.flatten().notes:
                if el.duration.isGrace or el.duration.quarterLength == 0:
                    continue
                singles = list(el.notes) if el.isChord else [el]
                for n in singles:
                    if not hasattr(n, "pitch"):
                        continue
                    b = t + float(el.offset)
                    d = float(el.duration.quarterLength)
                    p = n.pitch.midi
                    tie = n.tie.type if n.tie is not None else None
                    prev = pending.get(p)
                    if tie in ("stop", "continue") and prev is not None and abs(prev["b"] + prev["d"] - b) < 1e-6:
                        prev["d"] += d
                        if tie == "stop":
                            del pending[p]
                        continue
                    note = {"p": p, "b": b, "d": d, "v": 80}
                    notes.append(note)
                    if tie in ("start", "continue"):
                        pending[p] = note
                    else:
                        pending.pop(p, None)
            t += float(m.duration.quarterLength)
        out.append(notes)
        total = max(total, t)
    return out, total


def merge_staves(parts, staves, vels):
    """Fusionne plusieurs parties en un seul instrument (piano), en dédoublonnant les unissons."""
    seen, notes = {}, []
    for part, staff, vel in zip(parts, staves, vels):
        for n in part:
            key = (n["p"], round(n["b"], 4))
            if key in seen:
                seen[key]["d"] = max(seen[key]["d"], n["d"])
                continue
            n = dict(n, staff=staff, v=vel)
            seen[key] = n
            notes.append(n)
    return notes


# --------------------------------------------------------------------------- accords
GUITAR = {  # voicings de guitare en position ouverte (hauteurs réelles)
    "G": [43, 47, 50, 55, 59, 67], "G7": [43, 47, 50, 55, 59, 65], "C": [48, 52, 55, 60, 64],
    "C7": [48, 52, 58, 60, 64], "D": [50, 57, 62, 66], "D7": [50, 57, 60, 66],
    "Em": [40, 47, 52, 55, 59, 64], "Am": [45, 52, 57, 60, 64], "F": [41, 48, 53, 57, 60, 65],
    "E": [40, 47, 52, 56, 59, 64],
}
PIANO = {  # accords plaqués registre médium
    "G": [55, 59, 62], "G7": [53, 59, 62], "C": [55, 60, 64], "C7": [58, 60, 64], "D": [54, 57, 62],
    "D7": [54, 60, 62], "Em": [55, 59, 64], "Am": [57, 60, 64], "F": [53, 57, 60], "Fm": [53, 56, 60],
}
PIANO_LOW = {"C": [48, 52, 55], "C7": [48, 52, 58], "G": [47, 50, 55], "G7": [47, 53, 55],
             "F": [48, 53, 57], "Fm": [48, 53, 56]}
BASS = {"G": 43, "G7": 43, "C": 36, "C7": 36, "D": 38, "D7": 38, "Em": 40, "Am": 45, "F": 41, "Fm": 41, "E": 40}
FIFTH = {"G": 38, "G7": 38, "C": 43, "C7": 43, "D": 45, "D7": 45, "Em": 47, "Am": 40, "F": 36, "Fm": 36, "E": 47}
KICK, SNARE, HIHAT = 36, 38, 42


def expand_chords(bars, beats_per_bar):
    """['G', 'C D7', 'Em Em C D7'] -> accord pour chaque temps (noire)."""
    out = []
    for bar in bars:
        ch = bar.split()
        if len(ch) == 1:
            ch = ch * beats_per_bar
        elif len(ch) == 2 and beats_per_bar == 4:
            ch = [ch[0], ch[0], ch[1], ch[1]]
        assert len(ch) == beats_per_bar, bar
        out += ch
    return out


def guitar_arpeggio(chord, b, vel=72):
    """Mesure de 3 noires en croches : basse, puis 3 cordes aiguës montantes/descendantes."""
    v = GUITAR[chord]
    s3, s2, s1 = v[-3], v[-2], v[-1]
    notes = [{"p": v[0], "b": b, "d": 3.0, "v": vel + 8}]
    for i, p in enumerate([s3, s2, s1, s2, s3]):
        notes.append({"p": p, "b": b + 0.5 * (i + 1), "d": 0.5, "v": vel - (6 if i % 2 else 0)})
    return notes


# --------------------------------------------------------------------------- pièces
def p01():
    spec = ("E4:1 E4:1 F4:1 G4:1 | G4:1 F4:1 E4:1 D4:1 | C4:1 C4:1 D4:1 E4:1 | E4:1.5 D4:.5 D4:2 | "
            "E4:1 E4:1 F4:1 G4:1 | G4:1 F4:1 E4:1 D4:1 | C4:1 C4:1 D4:1 E4:1 | D4:1.5 C4:.5 C4:2 | "
            "D4:1 D4:1 E4:1 C4:1 | D4:1 E4:.5 F4:.5 E4:1 C4:1 | D4:1 E4:.5 F4:.5 E4:1 D4:1 | C4:1 D4:1 G3:2 | "
            "E4:1 E4:1 F4:1 G4:1 | G4:1 F4:1 E4:1 D4:1 | C4:1 C4:1 D4:1 E4:1 | D4:1.5 C4:.5 C4:2")
    notes, _ = melody(spec, vel=84)
    return dict(titre="Ode à la joie (Beethoven, 9e symphonie) — mélodie au piano", niveau=1, bpm=100,
                mesure="4/4", tonalite="C major", anacrouse=0, jitter_ms=0, vel_var=0,
                source="codée à la main",
                instruments=[inst("Piano", "piano", 0, notes)])


def p02():
    parts, _ = from_corpus("mozart/k545/movement1_exposition", range(1, 13))
    notes = merge_staves(parts, [1, 2], [88, 66])
    return dict(titre="Mozart, Sonate K. 545, 1er mouvement (mes. 1-12) — piano deux mains", niveau=2, bpm=100,
                mesure="4/4", tonalite="C major", anacrouse=0, jitter_ms=0, vel_var=4,
                source="corpus music21 mozart/k545/movement1_exposition (trille mes. 4 non réalisé)",
                instruments=[inst("Piano", "piano", 0, notes)])


def p03():
    a = "C5:2 D5:1 | E5:1.5 F#5:.5 E5:1 | D5:2 B4:1 | G4:1.5 A4:.5 B4:1 | "
    spec = ("A4:1 | " + a + "C5:2 A4:1 | A4:1.5 G#4:.5 A4:1 | B4:2 G#4:1 | E4:2 A4:1 | "
            + a + "C5:1.5 B4:.5 A4:1 | G#4:1.5 F#4:.5 G#4:1 | A4:3 | A4:3 | "
            "G5:3 | G5:1.5 F#5:.5 E5:1 | D5:2 B4:1 | G4:1.5 A4:.5 B4:1 | "
            "C5:2 A4:1 | A4:1.5 G#4:.5 A4:1 | B4:2 G#4:1 | E4:3 | "
            "G5:3 | G5:1.5 F#5:.5 E5:1 | D5:2 B4:1 | G4:1.5 A4:.5 B4:1 | "
            "C5:1.5 B4:.5 A4:1 | G#4:1.5 F#4:.5 G#4:1 | A4:3 | A4:3")
    notes, _ = melody(spec, vel=86, transpose=-12)  # hauteur réelle de la guitare
    return dict(titre="Greensleeves (traditionnel anglais) — mélodie à la guitare classique", niveau=3, bpm=140,
                mesure="3/4", tonalite="A minor", anacrouse=1, jitter_ms=8, vel_var=6,
                source="codée à la main", instruments=[inst("Guitare classique", "guitare", 24, notes, artic=1.0)])


def p04():
    bars = "Am C D F Am C E E Am C D F Am E Am E".split()
    notes = []
    for i, ch in enumerate(bars):
        notes += guitar_arpeggio(ch, 3.0 * i, vel=78)
    b = 3.0 * len(bars)
    for p in GUITAR["Am"]:
        notes.append({"p": p, "b": b, "d": 3.0, "v": 80})
    return dict(titre="Arpèges sur la grille de « The House of the Rising Sun » (traditionnel) — guitare",
                niveau=4, bpm=120, mesure="6/8", tonalite="A minor", anacrouse=0, jitter_ms=10, vel_var=7,
                pulsation="noire pointée = 80",
                source="arrangement codé à la main (basse tenue + arpège en croches, accord final plaqué)",
                instruments=[inst("Guitare classique", "guitare", 24, notes, artic=1.0)])


def p05():
    parts, _ = from_corpus("bach/bwv244.44", range(0, 13))
    notes = merge_staves(parts, [1, 1, 2, 2], [88, 70, 70, 78])
    return dict(titre="J.S. Bach, choral « O Haupt voll Blut und Wunden » BWV 244/44 — 4 voix au piano",
                niveau=5, bpm=72, mesure="4/4", tonalite="D major", anacrouse=1, jitter_ms=10, vel_var=6,
                source="corpus music21 bach/bwv244.44 (points d'orgue ignorés)",
                instruments=[inst("Piano", "piano", 0, notes, artic=0.97)])


def p06():
    meas = list(range(0, 16)) + list(range(17, 29))  # 1re section sans reprise, puis 2e fois et début de la 2e section
    parts, _ = from_corpus("joplin/maple_leaf_rag", meas)
    notes = merge_staves(parts, [1, 2], [88, 76])
    return dict(titre="Scott Joplin, Maple Leaf Rag (début) — piano", niveau=6, bpm=95, mesure="2/4",
                tonalite="Ab major", anacrouse=0.5, jitter_ms=10, vel_var=7,
                source="corpus music21 joplin/maple_leaf_rag (mes. 0-15 puis 17-28, sans reprise)",
                instruments=[inst("Piano", "piano", 0, notes, artic=0.88)])


def p07():
    spec = ("D4:1 | G4:1.5 G4:.5 G4:1 B4:1 | A4:1.5 G4:.5 A4:1 B4:1 | G4:1.5 G4:.5 B4:1 D5:1 | E5:3 E5:1 | "
            "D5:1.5 B4:.5 B4:1 G4:1 | A4:1.5 G4:.5 A4:1 B4:1 | G4:1.5 E4:.5 E4:1 D4:1 | G4:3 E5:1 | "
            "D5:1.5 B4:.5 B4:1 G4:1 | A4:1.5 G4:.5 A4:1 E5:1 | D5:1.5 B4:.5 B4:1 D5:1 | E5:3 E5:1 | "
            "D5:1.5 B4:.5 B4:1 G4:1 | A4:1.5 G4:.5 A4:1 B4:1 | G4:1.5 E4:.5 E4:1 D4:1 | G4:3")
    gtr, _ = melody(spec, vel=92)
    half = ["G", "D7", "G", "C", "G", "D7", "Em Em C D7", "G"]
    chords = expand_chords(half + half, 4)
    pno = []
    for bar in range(16):
        b0 = 1.0 + 4 * bar
        c = chords[4 * bar:4 * bar + 4]
        if bar == 15:
            pno.append({"p": BASS[c[0]], "b": b0, "d": 3.0, "v": 70, "staff": 2})
            pno += [{"p": p, "b": b0, "d": 3.0, "v": 62, "staff": 1} for p in PIANO[c[0]]]
            break
        pno.append({"p": BASS[c[0]], "b": b0, "d": 1.0, "v": 72, "staff": 2})
        low3 = BASS[c[2]] if c[2] != c[0] else FIFTH[c[0]]
        pno.append({"p": low3, "b": b0 + 2, "d": 1.0, "v": 66, "staff": 2})
        for k in (1, 3):
            pno += [{"p": p, "b": b0 + k, "d": 1.0, "v": 58, "staff": 1} for p in PIANO[c[k]]]
    return dict(titre="Auld Lang Syne (traditionnel écossais) — duo guitare (mélodie) et piano (accompagnement)",
                niveau=7, bpm=96, mesure="4/4", tonalite="G major", anacrouse=1, jitter_ms=10, vel_var=7,
                source="mélodie et accompagnement codés à la main",
                instruments=[inst("Guitare classique", "guitare", 24, gtr, artic=1.0, volume=115),
                             inst("Piano", "piano", 0, pno, artic=0.9, volume=105)])


def p08():
    spec = ("C5:1 E5:1 F5:1 | G5:5 C5:1 E5:1 F5:1 | G5:5 C5:1 E5:1 F5:1 | G5:2 E5:2 | C5:2 E5:2 | D5:5 E5:1 E5:1 D5:1 | "
            "C5:3 C5:1 | E5:2 G5:2 | G5:1 F5:5 E5:1 F5:1 | G5:2 E5:2 | C5:2 D5:2 | C5:7")
    mel, _ = melody(spec, vel=96, staff=1)
    bars = ["C", "C", "C", "C", "C", "C", "G", "G7", "C", "C7", "F", "Fm", "C", "C G7", "C", "C"]
    chords = expand_chords(bars, 4)
    pno, bass, drums = list(mel), [], []
    for k in range(3):  # levée : charleston seule
        drums.append({"p": HIHAT, "b": float(k), "d": 0.25, "v": 70})
    for bar in range(16):
        b0 = 3.0 + 4 * bar
        c = chords[4 * bar:4 * bar + 4]
        if bar == 15:
            pno += [{"p": p, "b": b0, "d": 3.0, "v": 66, "staff": 2} for p in PIANO_LOW[c[0]]]
            bass.append({"p": BASS[c[0]], "b": b0, "d": 3.0, "v": 96})
            drums += [{"p": KICK, "b": b0, "d": 0.25, "v": 105}, {"p": SNARE, "b": b0, "d": 0.25, "v": 100}]
            break
        for k in (0, 2):
            pno += [{"p": p, "b": b0 + k, "d": 2.0, "v": 62, "staff": 2} for p in PIANO_LOW[c[k]]]
        for k, tone in enumerate([BASS[c[0]], BASS[c[1]], FIFTH[c[2]] if c[2] == c[0] else BASS[c[2]], FIFTH[c[3]]]):
            bass.append({"p": tone, "b": b0 + k, "d": 1.0, "v": 96 if k == 0 else 88})
        for k in range(8):
            drums.append({"p": HIHAT, "b": b0 + k / 2, "d": 0.25, "v": 78 if k % 2 == 0 else 58})
        for k in (0, 2):
            drums.append({"p": KICK, "b": b0 + k, "d": 0.25, "v": 104})
        for k in (1, 3):
            drums.append({"p": SNARE, "b": b0 + k, "d": 0.25, "v": 98})
    return dict(titre="When the Saints Go Marching In (traditionnel) — trio piano, basse, batterie",
                niveau=8, bpm=116, mesure="4/4", tonalite="C major", anacrouse=3, jitter_ms=10, vel_var=7,
                source="mélodie et arrangement codés à la main",
                instruments=[inst("Piano", "piano", 0, pno, artic=0.9, volume=105),
                             inst("Basse électrique", "basse", 33, bass, artic=0.85, volume=78),
                             inst("Batterie", "batterie", 0, drums, percussion=True, volume=112)])


def p09():
    intro = 5.0  # 2 mesures d'introduction ; la levée de la voix tombe sur le 3e temps de la 2e
    spec = ("D4:1 | G4:2 B4:.5 G4:.5 | B4:2 A4:1 | G4:2 E4:1 | D4:2 D4:1 | G4:2 B4:.5 G4:.5 | B4:2 A4:1 | D5:5 B4:1 | "
            "D5:1.5 B4:.5 D5:.5 B4:.5 | G4:2 D4:1 | E4:1.5 G4:.5 G4:.5 E4:.5 | D4:2 D4:1 | "
            "G4:2 B4:.5 G4:.5 | B4:2 A4:1 | G4:6")
    voix, _ = melody(spec, start=intro, vel=100)
    bars = ["G", "D7",  # introduction
            "G", "G", "C", "G", "G", "Em", "D", "D7", "G", "G7", "C", "G", "Em", "G G D7", "G", "G"]
    chords = expand_chords(bars, 3)
    gtr, pno, bass, drums = [], [], [], []
    last = len(bars) - 1
    for bar in range(len(bars)):
        b0 = 3.0 * bar
        c = chords[3 * bar:3 * bar + 3]
        if bar == last:
            gtr += [{"p": p, "b": b0, "d": 3.0, "v": 74} for p in GUITAR[c[0]]]
            pno += [{"p": p, "b": b0, "d": 3.0, "v": 64} for p in PIANO[c[0]]]
            bass.append({"p": BASS[c[0]], "b": b0, "d": 3.0, "v": 92})
            drums += [{"p": KICK, "b": b0, "d": 0.25, "v": 96}, {"p": HIHAT, "b": b0, "d": 0.25, "v": 70}]
            break
        gtr += guitar_arpeggio(c[0], b0, vel=70) if c[2] == c[0] else (
            [n for n in guitar_arpeggio(c[0], b0, vel=70) if n["b"] < b0 + 2 and n["d"] < 3]
            + [{"p": GUITAR[c[0]][0], "b": b0, "d": 2.0, "v": 78}, {"p": GUITAR[c[2]][0], "b": b0 + 2, "d": 1.0, "v": 78},
               {"p": GUITAR[c[2]][-2], "b": b0 + 2.5, "d": 0.5, "v": 64}])
        for k in (1, 2):
            pno += [{"p": p, "b": b0 + k, "d": 1.0, "v": 58} for p in PIANO[c[k]]]
        bass.append({"p": BASS[c[0]], "b": b0, "d": 2.0, "v": 94})
        bass.append({"p": BASS[c[2]] if c[2] != c[0] else FIFTH[c[0]], "b": b0 + 2, "d": 1.0, "v": 84})
        drums.append({"p": KICK, "b": b0, "d": 0.25, "v": 100})
        for k in range(3):
            drums.append({"p": HIHAT, "b": b0 + k, "d": 0.25, "v": 72 if k == 0 else 60})
        for k in (1, 2):
            drums.append({"p": SNARE, "b": b0 + k, "d": 0.25, "v": 74})
    return dict(titre="Amazing Grace (traditionnel, « New Britain ») — groupe complet : voix, guitare, piano, basse, batterie",
                niveau=9, bpm=84, mesure="3/4", tonalite="G major", anacrouse=0, jitter_ms=12, vel_var=7,
                source="mélodie et arrangement codés à la main (2 mesures d'introduction)",
                instruments=[inst("Voix (« Voice Oohs »)", "voix", VOICE_PROGRAM, voix, artic=0.95, volume=88),
                             inst("Guitare folk", "guitare", 25, gtr, artic=1.0, volume=100),
                             inst("Piano", "piano", 0, pno, artic=0.9, volume=115),
                             inst("Basse électrique", "basse", 33, bass, artic=0.9, volume=85),
                             inst("Batterie", "batterie", 0, drums, percussion=True, volume=122)])


VOICE_PROGRAM = 53  # « Voice Oohs » : attaque nette (52 « Choir Aahs » met ~0,3 s à monter dans FluidR3)


def p10():
    parts, _ = from_corpus("mozart/k458/movement1", range(0, 37))
    names = [("Violon I", 40, 96, 110), ("Violon II", 40, 84, 96), ("Alto", 41, 84, 100), ("Violoncelle", 42, 88, 105)]
    insts = []
    for notes, (nom, prog, vel, vol) in zip(parts, names):
        for n in notes:
            n["v"] = vel
        insts.append(inst(nom, "cordes", prog, notes, artic=0.9, volume=vol))
    return dict(titre="Mozart, Quatuor à cordes K. 458 « La Chasse », 1er mouvement (mes. 1-36)", niveau=10,
                bpm=180, mesure="6/8", tonalite="Bb major", anacrouse=0.5, jitter_ms=12, vel_var=7,
                pulsation="noire pointée = 120",
                source="corpus music21 mozart/k458/movement1 (petites notes et trilles non réalisés)",
                instruments=insts)


PIECES = [("01_piano_melodie", p01), ("02_piano_deux_mains", p02), ("03_guitare_melodie", p03),
          ("04_guitare_arpeges", p04), ("05_piano_bach", p05), ("06_piano_ragtime", p06),
          ("07_duo_guitare_piano", p07), ("08_trio_basse_batterie_piano", p08),
          ("09_groupe_complet", p09), ("10_orchestre", p10)]


# --------------------------------------------------------------------------- conditions réalistes (11-15)
def from_corpus_segments(path, segments):
    """Comme from_corpus, mais par tranches [début, fin) en noires mises bout à bout (reprises)."""
    from music21 import corpus
    score = corpus.parse(path)
    out, total = [], sum(b - a for a, b in segments)
    for part in score.parts:
        flat = []
        for el in part.stripTies().flatten().notes:
            if el.duration.isGrace or el.duration.quarterLength == 0:
                continue
            for p in el.pitches:
                flat.append((float(el.offset), float(el.duration.quarterLength), p.midi))
        notes, t = [], 0.0
        for a, b in segments:
            for off, d, p in flat:
                if a - 1e-6 <= off < b - 1e-6:
                    notes.append({"p": p, "b": t + off - a, "d": min(d, b - off), "v": 80})
            t += b - a
        out.append(notes)
    return out, total


def tempo_map(points, step=1 / 48):
    """points = [(temps, bpm), ...] interpolés linéairement -> fonction temps (noires) -> secondes."""
    grid = np.arange(0.0, points[-1][0] + 8 + step, step)
    bpm = np.interp(grid, [p[0] for p in points], [p[1] for p in points])
    secs = np.concatenate([[0.0], np.cumsum(60.0 / bpm[:-1] * step)])
    return lambda b: float(np.interp(b, grid, secs))


def p11():
    piece = p02()
    total = 48.0
    tmap = tempo_map([(0, 96), (24, 108), (40, 107), (48, 84)])
    ins = piece["instruments"][0]
    ins["artic"] = 0.95
    ins["cc"] = []
    for hb in np.arange(0.0, total, 2.0):  # pédale forte changée à chaque demi-mesure
        ins["cc"] += [(64, 127, tmap(hb) + 0.04), (64, 0, tmap(hb + 2.0) - 0.03)]
    piece.update(
        titre="Mozart, Sonate K. 545, 1er mouvement (mes. 1-12) — piano, jeu humain (rubato, pédale)",
        niveau=11, bpm=round(total * 60.0 / tmap(total), 1), tempo_variable=True, tmap=tmap,
        jitter_ms=15, vel_var=6,
        vel_shape=lambda b: 9.0 * np.sin(np.pi * (b % 16) / 16) - 4.0 + (3.0 if b % 4 == 0 else 0.0),
        conditions="tempo variable (96 → 108 → 84 à la noire), décalages ±15 ms, pédale forte (CC64) par demi-mesure",
        source="corpus music21 mozart/k545/movement1_exposition (trille mes. 4 non réalisé)")
    return piece


def p12():
    spec = ("C4:.5 D4:.5 | E4:1 G4:1 G4:1.5 A4:.5 | G4:1 E4:1 C4:1.5 D4:.5 | E4:1 E4:1 D4:1 C4:1 | D4:3 C4:.5 D4:.5 | "
            "E4:1 G4:1 G4:1.5 A4:.5 | G4:1 E4:1 C4:1.5 D4:.5 | E4:1 E4:1 D4:1 D4:1 | C4:3 r:1 | "
            "F4:2 F4:2 | A4:1 A4:2 A4:1 | G4:1 G4:1 E4:1 C4:1 | D4:3 C4:.5 D4:.5 | "
            "E4:1 G4:1 G4:1.5 A4:.5 | G4:1 E4:1 C4:1.5 D4:.5 | E4:1 E4:1 D4:1 D4:1 | C4:3")
    mel, _ = melody(spec, vel=104, transpose=7)  # joué en sol majeur
    bars = ["G", "G", "G", "D", "G", "G", "G D7", "G", "C", "C", "G", "D", "G", "G", "G D7", "G"]
    chords = expand_chords(bars, 4)
    rng = random.Random(12)
    notes = list(mel)
    by_beat = {round(n["b"], 3): n for n in mel}
    for bar in range(16):
        b0 = 1.0 + 4 * bar
        last = bar == 15
        for k, down in ((0, True),) if last else ((0, True), (1.5, False), (2, True), (3.5, False)):
            v = GUITAR[chords[4 * bar + int(k)]]
            tones = v if down else v[-3:][::-1]  # aller : grave → aigu ; retour : 3 cordes aiguës, aigu → grave
            spread = rng.uniform(0.025, 0.040) * (1.0 if down else 0.6)
            for i, p in enumerate(tones):
                notes.append({"p": p, "b": b0 + k, "d": 3.0 if last else (1.5 if down else 0.5),
                              "v": (70 if down else 54) - 2 * abs(i - 1), "off": spread * i / (len(tones) - 1)})
            m = by_beat.get(round(b0 + k, 3))
            if m is not None and down:
                m["off"] = spread + 0.006  # la note de mélodie est la dernière corde grattée
    return dict(titre="Oh! Susanna (Stephen Foster, 1848) — guitare folk : accords grattés et mélodie",
                niveau=12, bpm=100, mesure="4/4", tonalite="G major", anacrouse=1, jitter_ms=10, vel_var=6,
                conditions="accords grattés en aller-retour : notes d'un même accord étalées sur 15 à 40 ms (même debut_temps)",
                source="mélodie et arrangement codés à la main",
                instruments=[inst("Guitare folk", "guitare", 25, notes, artic=1.0)])


def p13():
    # reprises réalisées à la main : intro, A, A, B, B, puis la suite sans reprise
    segs = [(0, 47), (23, 47), (47, 95), (47, 95), (95, 216)]
    parts, _ = from_corpus_segments("chopin/mazurka06-2", segs)
    notes = merge_staves(parts, [1, 2], [88, 70])
    return dict(titre="Chopin, Mazurka op. 6 n° 2 en do dièse mineur (entière, avec reprises) — piano, pièce longue",
                niveau=13, bpm=108, mesure="3/4", tonalite="C# minor", anacrouse=0, jitter_ms=10, vel_var=7,
                vel_shape=lambda b: 7.0 * np.sin(np.pi * (b % 24) / 24) - 3.0,
                conditions="pièce longue (test de performance)",
                source="corpus music21 chopin/mazurka06-2 (ornements non réalisés, tempo constant)",
                instruments=[inst("Piano", "piano", 0, notes, artic=0.93)])


def p14():
    piece = p06()
    piece.update(
        titre="Scott Joplin, Maple Leaf Rag (début) — piano, mauvaises conditions d'enregistrement",
        niveau=14, seed_name="06_piano_ragtime", la_hz=round(440 * 2 ** (20 / 1200), 1), max_onset_ms=30,
        conditions="mêmes notes que 06 ; soundfont TimGM6mb, forte réverbération, bruit rose à −35 dBFS, "
                   "désaccord +20 cents (la ≈ 445 Hz), mono, aller-retour MP3 96 kbit/s",
        fx=dict(soundfont="/usr/share/sounds/sf2/TimGM6mb.sf2", reverb=110, bend_cents=20,
                synth=["-o", "synth.reverb.room-size=0.85", "-o", "synth.reverb.level=1.0", "-o", "synth.reverb.damp=0.1",
                       "-o", "synth.reverb.width=1.0"],
                noise_dbfs=-35, mono=True, mp3_kbps=96))
    return piece


TOM_HI, TOM_LO, CRASH = 50, 45, 49


def p15():
    verse = ("A4:1 A4:.5 A4:.5 A4:1 A4:.5 A4:.5 | A4:1 D4:1 F4:1 A4:1 | G4:1 G4:.5 G4:.5 G4:1 G4:.5 G4:.5 | "
             "G4:1 C4:1 E4:1 G4:1 | A4:1 A4:.5 A4:.5 A4:1 A4:.5 A4:.5 | A4:1 B4:1 C5:1 D5:1 | C5:1 A4:1 G4:1 E4:1 | D4:2 D4:2 | ")
    chorus = ("A4:2 A4:1.5 A4:.5 | A4:1 D4:1 F4:1 A4:1 | G4:2 G4:1.5 G4:.5 | G4:1 C4:1 E4:1 G4:1 | "
              "A4:2 A4:1.5 A4:.5 | A4:1 B4:1 C5:1 D5:1 | C5:1 A4:1 G4:1 E4:1 | D4:2 D4:2")
    voix, _ = melody(verse + chorus, start=8.0, vel=104)
    sect = ["Dm", "Dm", "C", "C", "Dm", "Dm", "F C", "Dm"]
    chords = expand_chords(["Dm", "Dm"] + sect + sect + ["Dm"], 4)
    power = {"Dm": [50, 57, 62], "C": [48, 55, 60], "F": [41, 48, 53]}
    keys = {"Dm": [57, 62, 65], "C": [55, 60, 64], "F": [57, 60, 65]}
    low = {"Dm": 38, "C": 36, "F": 41}
    gtr, pno, bass, drums = [], [], [], []
    nbars = len(chords) // 4
    for bar in range(nbars):
        b0 = 4.0 * bar
        c = chords[4 * bar:4 * bar + 4]
        if bar in (0, 2, 10, nbars - 1):
            drums.append({"p": CRASH, "b": b0, "d": 0.25, "v": 100})
        if bar == nbars - 1:
            gtr += [{"p": p, "b": b0, "d": 4.0, "v": 96} for p in power[c[0]]]
            pno += [{"p": p, "b": b0, "d": 4.0, "v": 84} for p in keys[c[0]]]
            bass.append({"p": low[c[0]], "b": b0, "d": 4.0, "v": 100})
            drums += [{"p": KICK, "b": b0, "d": 0.25, "v": 110}]
            break
        for k in range(8):
            ch = c[k // 2]
            gtr += [{"p": p, "b": b0 + k / 2, "d": 0.5, "v": 96 if k % 2 == 0 else 82} for p in power[ch]]
            bass.append({"p": low[ch], "b": b0 + k / 2, "d": 0.5, "v": 100 if k % 2 == 0 else 88})
        if bar >= 2:  # le piano entre avec la voix
            if c[2] != c[0]:
                hits = [(0, 2.0), (2, 2.0)]
            else:
                hits = [(0, 1.5), (1.5, 1.5), (3, 1.0)]
            for k, d in hits:
                pno += [{"p": p, "b": b0 + k, "d": d, "v": 80} for p in keys[c[int(k)]]]
        fill = bar in (1, 9, 17)
        for k in range(4 if fill else 8):
            drums.append({"p": HIHAT, "b": b0 + k / 2, "d": 0.25, "v": 84 if k % 2 == 0 else 62})
        for k in (0, 1.5) if fill else (0, 1.5, 2):
            drums.append({"p": KICK, "b": b0 + k, "d": 0.25, "v": 108})
        drums.append({"p": SNARE, "b": b0 + 1, "d": 0.25, "v": 104})
        if fill:  # roulement : caisse claire puis toms en doubles croches
            for k, p in enumerate([SNARE] * 4 + [TOM_HI, TOM_HI, TOM_LO, TOM_LO]):
                drums.append({"p": p, "b": b0 + 2 + k / 4, "d": 0.25, "v": 84 + 3 * k})
        else:
            drums.append({"p": SNARE, "b": b0 + 3, "d": 0.25, "v": 104})
    return dict(titre="Drunken Sailor (chant de marins traditionnel, ré dorien) — groupe rock : voix, guitare saturée, piano, basse, batterie",
                niveau=15, bpm=128, mesure="4/4", tonalite="D minor", anacrouse=0, jitter_ms=10, vel_var=6,
                conditions="tempo rapide, batterie chargée (croches + roulements), guitare saturée en power chords, basse en croches",
                source="mélodie et arrangement codés à la main (2 mesures d'introduction ; mode de ré : si bécarre)",
                instruments=[inst("Voix (« Voice Oohs »)", "voix", VOICE_PROGRAM, voix, artic=0.92, volume=V15[0]),
                             inst("Guitare saturée", "guitare", 30, gtr, artic=0.8, volume=V15[1]),
                             inst("Piano", "piano", 0, pno, artic=0.85, volume=V15[2]),
                             inst("Basse électrique", "basse", 33, bass, artic=0.85, volume=V15[3]),
                             inst("Batterie", "batterie", 0, drums, percussion=True, volume=V15[4])])


V15 = (100, 80, 100, 90, 110)  # volumes MIDI (CC7) : voix, guitare, piano, basse, batterie

PIECES += [("11_piano_rubato", p11), ("12_guitare_accords", p12), ("13_piano_long", p13),
           ("14_piano_lofi", p14), ("15_groupe_rock", p15)]


# Variantes « jeu humain » : mêmes partitions, placement des notes nettement moins régulier (±35 ms).
def _humain(fn, titre, niveau, jitter=35):
    def make():
        piece = fn()
        piece.update(titre=titre, niveau=niveau, jitter_ms=jitter, vel_var=10)
        return piece
    return make


PIECES += [("16_piano_humain", _humain(p02, "Mozart, Sonate K. 545 — piano, jeu humain irrégulier (±35 ms)", 16)),
           ("17_guitare_humaine", _humain(p04, "Arpèges « House of the Rising Sun » — guitare, jeu humain irrégulier (±35 ms)", 17)),
           ("18_bach_humain", _humain(p05, "Bach, choral BWV 244/44 — piano, jeu humain irrégulier (±35 ms)", 18))]


# --------------------------------------------------------------------------- rendu
def realize(name, piece):
    """Humanise, quantifie sur la grille de ticks MIDI et calcule debut_s / fin_s."""
    rng = random.Random(zlib.crc32(piece.get("seed_name", name).encode()))
    spb = 60.0 / piece["bpm"]
    sec = piece.get("tmap") or (lambda b: b * spb)
    shape = piece.get("vel_shape")
    tick = spb / PPQ
    jit = piece["jitter_ms"] / 1000.0
    for ins in piece["instruments"]:
        ins["notes"].sort(key=lambda n: (n["b"], n["p"]))
        group_jit = {}
        for n in ins["notes"]:
            g = round(n["b"], 4)
            if g not in group_jit:  # les notes d'un même accord partagent l'essentiel du décalage
                group_jit[g] = rng.uniform(-jit, jit)
            dj = group_jit[g] + (rng.uniform(-0.003, 0.003) if jit else 0.0)
            s = max(0.0, sec(n["b"]) + dj + n.get("off", 0.0))
            if ins["percussion"]:
                e = s + 0.12
            else:
                e = max(s + 0.05, sec(n["b"] + n["d"] * ins["artic"]) + (rng.uniform(-jit, jit) if jit else 0.0))
            n["s"], n["e"] = round(s / tick) * tick, round(e / tick) * tick
            if shape:
                n["v"] += float(shape(n["b"]))
            if piece["vel_var"]:
                n["v"] = int(min(120, max(30, round(n["v"] + rng.gauss(0, piece["vel_var"])))))
        last = {}
        for n in sorted(ins["notes"], key=lambda n: n["s"]):  # pas de recouvrement d'une même hauteur
            prev = last.get(n["p"])
            if prev is not None and prev["e"] > n["s"] - 0.01:
                prev["e"] = max(prev["s"] + 0.02, round((n["s"] - 0.01) / tick) * tick)
            last[n["p"]] = n


def write_midi(piece, path):
    pm = pretty_midi.PrettyMIDI(resolution=PPQ, initial_tempo=piece["bpm"])
    num, den = map(int, piece["mesure"].split("/"))
    pm.time_signature_changes.append(pretty_midi.TimeSignature(num, den, 0))
    end, fx = 0.0, piece.get("fx", {})
    for ins in piece["instruments"]:
        pi = pretty_midi.Instrument(program=ins["programme"], is_drum=ins["percussion"], name=ins["nom"].encode("ascii", "ignore").decode())
        pi.control_changes.append(pretty_midi.ControlChange(7, ins["volume"], 0))
        pi.control_changes.append(pretty_midi.ControlChange(91, fx.get("reverb", 30), 0))
        if fx.get("bend_cents"):  # désaccord global (étendue de pitch bend par défaut : ±2 demi-tons)
            pi.pitch_bends.append(pretty_midi.PitchBend(int(round(8192 * fx["bend_cents"] / 200.0)), 0))
        for num_cc, val, t in ins.get("cc", []):
            pi.control_changes.append(pretty_midi.ControlChange(num_cc, val, t))
        for n in ins["notes"]:
            pi.notes.append(pretty_midi.Note(velocity=n["v"], pitch=n["p"], start=n["s"], end=n["e"]))
            end = max(end, n["e"])
        pm.instruments.append(pi)
    # événement muet tardif : fluidsynth continue le rendu pendant la résonance
    pm.instruments[0].control_changes.append(pretty_midi.ControlChange(91, fx.get("reverb", 30), end + TAIL_S + 0.5))
    pm.write(path)
    return end


def pink_noise(n, seed):
    spec = np.fft.rfft(np.random.default_rng(seed).standard_normal(n))
    f = np.fft.rfftfreq(n, 1 / SR)
    spec[1:] /= np.sqrt(f[1:])
    spec[f < 20] = 0
    x = np.fft.irfft(spec, n)
    return x / np.sqrt((x ** 2).mean())


def render(mid, ogg, end, fx=None):
    fx = fx or {}
    with tempfile.TemporaryDirectory() as tmp:
        raw, norm = os.path.join(tmp, "raw.wav"), os.path.join(tmp, "norm.wav")
        subprocess.run(["fluidsynth", "-ni", "-q", "-F", raw, "-r", str(SR), "-g", "0.5",
                        "-o", "synth.reverb.active=1", "-o", "synth.chorus.active=0"]
                       + fx.get("synth", []) + [fx.get("soundfont", SOUNDFONT), mid],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        x, sr = sf.read(raw, dtype="float64", always_2d=True)
        assert sr == SR and x.shape[1] == 2
        n = int(round((end + TAIL_S) * SR))
        x = np.vstack([x, np.zeros((max(0, n - len(x)), 2))])[:n]
        fade = int(0.4 * SR)
        x[-fade:] *= np.linspace(1, 0, fade)[:, None]
        x *= PEAK / np.abs(x).max()
        if fx.get("mono"):
            x = x.mean(axis=1, keepdims=True)
            x *= PEAK / np.abs(x).max()
        if "noise_dbfs" in fx:
            x += 10 ** (fx["noise_dbfs"] / 20) * pink_noise(len(x), 14)[:, None]
            x *= PEAK / np.abs(x).max()
        sf.write(norm, x, SR, subtype="PCM_16")
        if "mp3_kbps" in fx:  # aller-retour MP3 (artefacts de compression), recalé sur la longueur d'origine
            mp3, back = os.path.join(tmp, "a.mp3"), os.path.join(tmp, "back.wav")
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", norm, "-c:a", "libmp3lame",
                            "-b:a", f"{fx['mp3_kbps']}k", mp3], check=True)
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", mp3, "-ar", str(SR), back], check=True)
            y, _ = sf.read(back, dtype="float64", always_2d=True)
            y = np.vstack([y, np.zeros((max(0, n - len(y)), y.shape[1]))])[:n]
            sf.write(norm, y * min(1.0, PEAK / np.abs(y).max()), SR, subtype="PCM_16")
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", norm, "-c:a", "libvorbis", "-q:a", "5",
                        "-ar", str(SR), "-ac", str(x.shape[1]), "-map_metadata", "-1", "-bitexact", ogg], check=True)
    return n / SR


def dump_truth(truth):
    """JSON lisible et compact : une note par ligne."""
    head = {k: v for k, v in truth.items() if k != "instruments"}
    out = json.dumps(head, ensure_ascii=False, indent=2)[:-2] + ',\n  "instruments": [\n'
    blocks = []
    for ins in truth["instruments"]:
        meta = json.dumps({k: v for k, v in ins.items() if k != "notes"}, ensure_ascii=False)[:-1]
        notes = ",\n".join("        " + json.dumps(n) for n in ins["notes"])
        blocks.append("    " + meta + ',\n      "notes": [\n' + notes + "\n      ] }")
    return out + ",\n".join(blocks) + "\n  ]\n}\n"


def build(name, fn):
    piece = fn()
    realize(name, piece)
    mid, ogg = os.path.join(HERE, name + ".mid"), os.path.join(HERE, name + ".ogg")
    end = write_midi(piece, mid)
    dur = render(mid, ogg, end, piece.get("fx"))
    truth = {"name": name, "titre": piece["titre"], "niveau": piece["niveau"], "bpm": piece["bpm"],
             "mesure": piece["mesure"], "tonalite": piece["tonalite"], "anacrouse_temps": piece["anacrouse"],
             "duree_s": round(dur, 3)}
    for key in ("pulsation", "tempo_variable", "la_hz", "conditions", "max_onset_ms"):
        if key in piece:
            truth[key] = piece[key]
    truth["source"] = piece["source"]
    truth["instruments"] = []
    for ins in piece["instruments"]:
        notes = []
        for n in sorted(ins["notes"], key=lambda n: (n["s"], n["p"])):
            d = {"pitch": n["p"], "debut_s": round(n["s"], 4), "fin_s": round(n["e"], 4),
                 "debut_temps": round(n["b"], 4), "duree_temps": round(n["d"], 4), "velocite": n["v"]}
            if "staff" in n:
                d["portee"] = n["staff"]
            notes.append(d)
        truth["instruments"].append({"nom": ins["nom"], "famille": ins["famille"], "programme": ins["programme"],
                                     "percussion": ins["percussion"], "notes": notes})
    with open(os.path.join(HERE, name + ".json"), "w", encoding="utf-8") as f:
        f.write(dump_truth(truth))


# --------------------------------------------------------------------------- contrôle
RANGES = {"piano": (21, 108), "guitare": (40, 88), "basse": (28, 60), "batterie": (35, 81),
          "voix": (48, 84), "cordes": (36, 96), "autre": (0, 127)}


def check(name):
    with open(os.path.join(HERE, name + ".json"), encoding="utf-8") as f:
        t = json.load(f)
    raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", os.path.join(HERE, name + ".ogg"),
                          "-f", "f32le", "-ac", "2", "-ar", str(SR), "-"], check=True, capture_output=True).stdout
    x = np.frombuffer(raw, dtype="<f4").reshape(-1, 2)
    mono = np.abs(x).max(axis=1)
    peak = mono.max()
    rms = float(np.sqrt((x.astype("float64") ** 2).mean()))
    onset = int(np.argmax(mono > (0.25 if "la_hz" in t else 0.02) * peak)) / SR  # seuil relevé si bruit de fond
    first = min(n["debut_s"] for i in t["instruments"] for n in i["notes"])
    pm = pretty_midi.PrettyMIDI(os.path.join(HERE, name + ".mid"))
    nmid = sum(len(i.notes) for i in pm.instruments)
    njson = sum(len(i["notes"]) for i in t["instruments"])
    ok = (20 <= len(x) / SR <= (215 if "long" in name else 47) and 0.7 < peak <= 1.0 and rms > 0.01 and abs(onset - first) < t.get("max_onset_ms", 20) / 1000 and nmid == njson)
    print(f"{name}: {len(x) / SR:.2f} s  pic {20 * np.log10(peak):+.2f} dBFS  rms {20 * np.log10(rms):+.1f} dB  "
          f"1er son {onset * 1000:.1f} ms (1re note {first * 1000:.1f} ms)  bpm {t['bpm']} {t['mesure']} {t['tonalite']}"
          f"  {os.path.getsize(os.path.join(HERE, name + '.ogg')) // 1024} ko")
    for i in t["instruments"]:
        ps = [n["pitch"] for n in i["notes"]]
        lo, hi = RANGES[i["famille"]]
        good = lo <= min(ps) and max(ps) <= hi
        ok = ok and good
        print(f"    {i['nom']:<24} prog {i['programme']:>3}  {len(ps):>4} notes  hauteurs {min(ps)}-{max(ps)}"
              f"{'' if good else '  HORS TESSITURE'}")
    print("    OK" if ok else "    *** PROBLÈME ***")
    return ok


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    todo = [(n, f) for n, f in PIECES if not args or any(n.startswith(a) for a in args)]
    if "--check" not in sys.argv:
        for name, fn in todo:
            print("construction de", name, flush=True)
            build(name, fn)
        with open(os.path.join(HERE, "index.json"), "w", encoding="utf-8") as f:
            json.dump([n for n, _ in PIECES], f, indent=2)
            f.write("\n")
    ok = all([check(n) for n, _ in todo])
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
