"""Bake atmospheric cloud overlays; no remote images/runtime filter needed.
Requires Pillow and NumPy. Run from any directory.
"""
from pathlib import Path
import numpy as np
from PIL import Image

out = Path(__file__).resolve().parents[1] / "public" / "home-weather"
out.mkdir(exist_ok=True)
w, h = 840, 380
y, x = np.mgrid[0:h, 0:w].astype(np.float32)
x /= w
y /= h

def texture(seed):
    rng = np.random.default_rng(seed)
    layers = [(9, 6, .46), (19, 11, .26), (39, 23, .14),
              (80, 45, .08), (153, 87, .041), (280, 160, .019)]
    return sum(a * (np.asarray(Image.fromarray(rng.integers(0, 256, (ny, nx), dtype=np.uint8))
                                .resize((w, h), Image.Resampling.BICUBIC), dtype=np.float32) / 255 - .5)
               for nx, ny, a in layers)

def bank(cx, cy, sx, sy):
    return np.exp(-((x-cx)/sx)**2 - ((y-cy)/sy)**2)

def step(v, a, b):
    q = np.clip((v-a)/(b-a), 0, 1)
    return q*q*(3-2*q)

for variant, seed in (("few", 18), ("overcast", 162), ("storm", 51)):
    n = texture(seed)
    if variant == "few":
        body = np.maximum.reduce([
            .60 * bank(.51,.25,.135,.095), .81 * bank(.62,.27,.155,.11),
            .61 * bank(.695,.24,.12,.09), .64 * bank(.86,.46,.20,.075),
            .45 * bank(.99,.44,.14,.11), .36 * bank(.27,.59,.18,.065),
        ])
        density = body + n*.91 - .34
        alpha = step(density, -.02, .27) * .81
        base, highlight = [134,155,177], [251,251,248]
        light = .52 + np.clip(n*1.14 + .35*np.roll(alpha, 14, axis=0) - .29*alpha, -.52, .43)
    elif variant == "overcast":
        body = (.57 * bank(.40,.18,.58,.35) + .49 * bank(.83,.23,.41,.29)
                + .28 * bank(.91,.53,.45,.21) + .15 * bank(.36,.54,.30,.10))
        density = body + n*1.15 - .28
        alpha = step(density, -.09, .42) * .92
        base, highlight = [79,100,126], [216,230,241]
        light = .58 + np.clip(n*1.54 + .42*np.roll(alpha, 17, axis=0) - .38*alpha, -.57, .42)
    else:
        body = (.67 * bank(.26,.18,.75,.50) + .60 * bank(.88,.14,.55,.42)
                + .31 * bank(.86,.49,.61,.22) + .25*bank(.48,.54,.45,.17))
        density = body + n*1.45 - .29
        alpha = step(density, -.12, .39) * .98
        base, highlight = [22,29,44], [112,131,157]
        light = .52 + np.clip(n*2.35 + .48*np.roll(alpha, 16, axis=0) - .38*alpha, -.52, .48)
    base, highlight = np.array(base), np.array(highlight)
    rgb = base + (highlight-base)*np.clip(light,0,1)[...,None]
    result = np.dstack([rgb, alpha*255]).clip(0,255).astype(np.uint8)
    Image.fromarray(result).save(out / (variant+".webp"), quality=82, method=6)
