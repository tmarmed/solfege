# Fabrique le vocabulaire français d'« À retenir » (public/models/aretenir/) à partir des vecteurs de mots
# du modèle libre spaCy « fr_core_news_md » (licence LGPL-LR, voir public/models/aretenir/CREDITS.md).
# Chaque mot reçoit un vecteur : deux mots de sens proche ont des vecteurs proches. Sert à relier une
# question aux points du cours quand les mots ne sont pas exactement les mêmes.
# Usage : pip install spacy ; télécharger et décompresser la roue fr_core_news_md-3.8.0 ; puis
#   python3 scripts/vocabulaire.py <dossier .../fr_core_news_md-3.8.0/vocab>
import re, sys, os
import numpy as np
from spacy.vocab import Vocab

DIM = 128
v = Vocab().from_disk(sys.argv[1])
V = v.vectors
mots = {}
for k, r in V.key2row.items():
    w = v.strings[k]
    if re.fullmatch(r"[a-zàâäçéèêëîïôöùûüÿœæ]{3,24}", w):
        mots[w] = r
lignes = sorted(set(mots.values()))
rang = {r: i for i, r in enumerate(lignes)}
X = np.asarray(V.data)[lignes].astype(np.float32)
X -= X.mean(axis=0)
# Réduction à 128 dimensions (analyse en composantes principales), puis vecteurs de longueur 1 sur 8 bits.
_, _, vt = np.linalg.svd(X, full_matrices=False)
Y = X @ vt[:DIM].T
Y /= np.linalg.norm(Y, axis=1, keepdims=True) + 1e-9
Q = np.clip(np.round(Y * 127 / np.abs(Y).max()), -127, 127).astype(np.int8)
dossier = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'public/models/aretenir')
os.makedirs(dossier, exist_ok=True)
Q.tofile(os.path.join(dossier, 'vecteurs-fr.bin'))
with open(os.path.join(dossier, 'mots-fr.txt'), 'w', encoding='utf-8') as f:
    f.write(f"{len(lignes)} {DIM}\n")
    for w in sorted(mots):
        f.write(f"{w} {rang[mots[w]]}\n")
print(len(mots), 'mots,', len(lignes), 'vecteurs de', DIM, 'dimensions')
