"""The pack of cards as one picture (js/activities/patience/cards.png): the 52 cards and a back, nine to a row and six rows.

From "English pattern playing cards deck PLUS.svg" by Dmitry Fomin, Wikimedia Commons, CC0 (Dave, 31 Dec 2026: "I would prefer
the wikimedia set instead"). Its red is made deeper, so that hearts and diamonds read well across a table, and its outlines grey.
Cell n is a card: suit * 13 + rank - 1, suits in the order spades, hearts, diamonds, clubs; 52 is the back.

    python3 py/cards_atlas.py "English pattern playing cards deck PLUS.svg"      (needs rsvg-convert and Pillow)
"""
import io, os, re, subprocess, sys
from PIL import Image, ImageDraw

COLS, ROWS, SIZE = 9, 6, 2048
CW, CH = SIZE // COLS, SIZE // ROWS          # 227 x 341 a card
W, H, R = 360, 540, 30                       # a card in the drawing, and its corner
OUT = os.path.join(os.path.dirname(__file__), '..', 'js', 'activities', 'patience', 'cards.png')

def main(svg):
    text = open(svg, encoding='utf-8').read()
    text = re.sub('#ff5[0-9a-f]{3}', '#d3202c', text, flags=re.I)
    width = float(re.search(r'\swidth="([\d.]+)"', text).group(1))
    png = subprocess.run(['rsvg-convert', '-w', str(round(width))], input=text.encode(), capture_output=True, check=True).stdout
    deck = Image.open(io.BytesIO(png)).convert('RGB')
    # where the first card begins: the white after the green, on a line through the first two rows' middles
    def first(pix, n): return next(i for i in range(n) if min(pix(i)) > 240)
    x0 = first(lambda i: deck.getpixel((i, 300)), 200) - 1
    y0 = first(lambda i: deck.getpixel((130, i)), 200) - 1
    atlas = Image.new('RGB', (SIZE, SIZE), 'white')
    for n in range(53):
        c, r = (n % 13, n // 13) if n < 52 else (4, 4)
        x, y = x0 + 390 * c, y0 + 570 * r
        card = deck.crop((x, y, x + W, y + H))
        # outside the rounded corner: grey, as its outline, so no green shows at an edge
        mask = Image.new('L', (W * 2, H * 2), 0); ImageDraw.Draw(mask).rounded_rectangle((4, 4, W * 2 - 5, H * 2 - 5), R * 2, fill=255)
        edge = Image.new('RGB', (W, H), '#8c8c90'); edge.paste(card, (0, 0), mask.resize((W, H), Image.LANCZOS))
        atlas.paste(edge.resize((CW, CH), Image.LANCZOS), ((n % COLS) * CW, (n // COLS) * CH))
    atlas.quantize(200, method=Image.MEDIANCUT, dither=Image.NONE).save(OUT, optimize=True)
    print(x0, y0, os.path.getsize(OUT), 'bytes')

main(sys.argv[1])
