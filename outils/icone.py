"""Icône de l'appli : un triangle de lecture fait de points. Usage : python outils/icone.py"""
from pathlib import Path
from PIL import Image, ImageDraw

LIGNES = ["1......", "111....", "11111..", "1111111", "11111..", "111....", "1......"]
S = 1024
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
d.rounded_rectangle((0, 0, S - 1, S - 1), 150, fill="#0E0F12")
pas, r = 108, 42
ox, oy = S / 2 - 2.7 * pas, S / 2 - 3 * pas
for y, l in enumerate(LIGNES):
    for x, c in enumerate(l):
        if c == "1":
            cx, cy = ox + x * pas, oy + y * pas
            d.ellipse((cx - r, cy - r, cx + r, cy + r), fill="#E8EAF0")
cible = Path(__file__).parent.parent / "src-tauri" / "icons" / "icon.ico"
img.resize((256, 256), Image.LANCZOS).save(cible, sizes=[(n, n) for n in (16, 24, 32, 48, 64, 128, 256)])
