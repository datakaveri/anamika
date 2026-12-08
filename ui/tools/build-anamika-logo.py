#!/usr/bin/env python3
"""
Turn the raw Anamika artwork into web assets, strip the web motif, and redraw
the side motifs as an input/output pair.

    python3 tools/build-anamika-logo.py docs/image.png

The source is generated art: 965x965, opaque on a flat off-white ground, and
what should be two flat brand colours is really ~14k shades of them. Emits a
mark (emblem only) and a lockup (emblem + wordmark), each in a
light-background and a dark-background ink.

WHAT THE EMBLEM SAYS NOW
The artwork shipped a scatter of loose pixels on the left of the shield and a
stack of slider controls on the right. Both are gone, replaced by one figure
that states what the product actually does. Sliders described a settings panel,
not anonymisation; the scatter had no counterpart on the other side, so nothing
in the mark said that what comes out differs from what went in.

IN, on the left: four rows of records, all navy, all full width. Two are solid
runs and two are broken into even cells — one coarse, one fine — so the block
reads as real tabular data rather than as four rules, without implying anything
has been done to it yet.

OUT, on the right: the same four rows on a 4-cell grid, in three states.

    #   passed through untouched, in ink
    *   hashed or encrypted, in the brand accent
    .   suppressed, not drawn at all

The accent falls on one whole column, because that is what actually happens to
a direct identifier — you hash the column, not scattered cells of it. The
suppressed cells are scattered, because that is what k-anonymity does.

WHY THE INPUT IS NOT MISTAKEN FOR THE OUTPUT
Both blocks contain gaps, so the difference cannot rest on gaps alone. It rests
on regularity: every input row is a complete, evenly spaced run that starts at
0 and ends at the full span, giving the left block two clean vertical edges. The
output rows stop where their cells stop, so the right block's trailing edge is
ragged, and it is the only side carrying accent colour.

The rows are drawn analytically rather than salvaged from the source, for the
same reason the ring is: they are exact geometry, and the alternative is
morphology against a shape that shares its colour and its edges with the ring.
See MOTIF GEOMETRY below for where the space came from.

WHY THE WEB IS REMOVED
The emblem shipped with a spider-web / network mesh filling the disc — thin arcs
and node dots in the top and bottom caps. It went for two reasons: it read as a
spider web on a product deliberately moving away from the name SPIDEr, and it
was the busiest thing in a mark that has to survive being drawn at 40px.

HOW, since none of it can be selected by colour (it is the same navy as
everything else) and it all touches the ring, so connected components see the
whole emblem as one object:

  1. Morphological opening. The arcs are ~5px; the ring and shield are ~20px, so
     an opening with a 4px disk deletes every arc and leaves the structure. It
     also eats the slider tracks, which are just as thin — those are re-added
     from the original ink over the slider's bounding box. (Both of those
     re-adds are gone now — see step 5b — but the opening still has to run,
     because the arcs are what it was written to delete.)
  2. Keep only the five structural components. After opening they are an order
     of magnitude larger than anything else (34969, 16481, 8120, 2275, 2219,
     then a gap to 843), which cleanly separates them from the surviving node
     dots and arc stubs.
  3. Redraw the ring as a true annulus. A dozen little nubs sit where the arcs
     met it; they belong to the ring's own component, so no filter reaches them.
     The ring is the one shape here that can be stated exactly.
  4. Drop the node fused to the shield's apex. The shield component starts at
     y=105 as a 1px point that widens to 43px by y=126 and then NARROWS — the
     shield proper only ever widens, so everything above y=141 is the node.
  5. Shave the arc stub welded to the shield's lower-left edge with a local
     opening, and drop specks under 10px.
 5b. Drop the pixel scatter and the sliders. Nothing has to be done to delete
     them: after the opening they label out at 843px and below, so simply not
     re-adding their bounding boxes leaves exactly the ring, the shield, the
     figure and the padlock. The redrawn rows go in over that.

MOTIF GEOMETRY
Measured off the source, the shield's outline spans x 355..594 and is centred
on the disc (476 - 355 = 121, 594 - 476 = 118), so the two pockets between it
and the inner ring are near enough mirrors: x 237..355 on the left, x 593..715
on the right. Four rows, 20px tall on a 27px pitch, are 101px overall and
centred on the disc's y; at that height the annulus still allows x 238..714, so
a 97px row clears both the shield and the ring at every corner. The rows are
therefore the SAME length on both sides, and every difference the eye sees is
suppression rather than layout.

One thing is deliberately left alone: the shield's left edge carries a gap from
y 235..340 in the original art, which is what the old scatter poured through.
The rows stop 8px short of it rather than entering, because a row crossing the
outline would read as a hole in the shield instead of data going in.

THEN, for both variants:
  6. Alpha from background distance, so the mark sits on any backdrop.
  7. Un-premultiply. Edge pixels are blended with the white ground; leaving them
     that way gives the logo a pale halo on the dark theme.
  8. Snap to an EXACT two-colour palette. Anti-aliasing lives in the alpha
     channel now, so the colour under each pixel wants to be flat — and a logo
     should be exact brand hexes.

     Do not swap this for an adaptive quantiser. Median-cut spends its palette
     proportionally, so on this artwork it gives ~11 of 12 slots to navy and
     turns the orange padlock pale yellow.
"""

import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

BG = np.array([250.0, 250.0, 252.0])      # the artwork's flat ground, #FAFAFC
FLOOR, CEIL = 8.0, 34.0                   # background .. solid ink, for alpha

NAVY = np.array([11, 38, 77])             # #0B264D — brand ink
ORANGE = np.array([237, 131, 40])         # #ED8328 — brand accent
LIGHT_INK = np.array([226, 233, 245])     # #E2E9F5 — ink for the dark theme

EMBLEM = (69, 590)                        # content bands, measured off the source

# The lockup stops at the wordmark, deliberately excluding the expansion.
#
# Below the emblem the source runs: wordmark 620..716, a divider rule 745..757,
# then the two expansion lines 784..819 and 835..870. Cropping at 716 keeps
# emblem + wordmark and drops the rule and both text lines.
#
# The expansion is not lost — the home page renders it as live text beside the
# logo, with the acronym in the accent, so baking it into the image too printed
# it twice. Raise this back to 870 only if that heading goes away.
LOCKUP_END = 716

CX, CY, R_OUT, R_IN = 476.0, 260.0, 262.5, 243.0     # the disc, in emblem coords
SHIELD_TOP = 141                                      # below the apex node
STUB_BOX = (365, 402, 374, 414)                       # arc stub on the shield edge

# ── The input/output rows. See MOTIF GEOMETRY. ──
ROWS = 4
ROW_H, ROW_PITCH, ROW_SPAN = 20.0, 27.0, 97.0
ROW_LEFT_X = 250.0
ROW_RIGHT_X = 2 * CX - (ROW_LEFT_X + ROW_SPAN)         # mirrored about the disc axis
FEATHER = 1.2                                          # matches the artwork's edges

CELLS, CELL_W, CELL_GAP = 4, 22.0, 3.0                 # the output grid: one value per cell
PIX_N, PIX_W, PIX_GAP = 6, 12.0, 5.0                   # the fine input row


def runs(n, w, gap):
    """`n` runs of width `w` on a `w + gap` pitch, together spanning ROW_SPAN."""
    pitch = w + gap
    out = tuple((i * pitch, i * pitch + w) for i in range(n))
    assert out[-1][1] == ROW_SPAN, f"{n}x{w}+{gap} spans {out[-1][1]}, not {ROW_SPAN}"
    return out


SOLID = ((0.0, ROW_SPAN),)
# Two solid runs and two broken ones, so the input reads as records rather than
# as rules. Every row still spans the full width — nothing here is missing.
INPUT_ROWS = (SOLID, runs(CELLS, CELL_W, CELL_GAP), SOLID, runs(PIX_N, PIX_W, PIX_GAP))

# One character per cell of the output grid. See WHAT THE EMBLEM SAYS NOW.
OUTPUT_GRID = (
    "##*#",
    "#.*#",
    "##*.",
    "#.*.",
)
PASSED, HASHED, SUPPRESSED = "#", "*", "."


def disk(r):
    y, x = np.ogrid[-r : r + 1, -r : r + 1]
    return x * x + y * y <= r * r


def rect_cov(xx, yy, x0, x1, y0, y1):
    """Anti-aliased coverage of an axis-aligned rectangle."""
    fx = np.clip((xx - x0) / FEATHER, 0, 1) * np.clip((x1 - xx) / FEATHER, 0, 1)
    fy = np.clip((yy - y0) / FEATHER, 0, 1) * np.clip((y1 - yy) / FEATHER, 0, 1)
    return fx * fy


def side_motifs(shape):
    """Coverage of the input and output rows, split by the colour it is drawn in.

    Returns (ink, accent). They are disjoint — no cell is both — so the caller
    can composite them in either order.
    """
    H, W = shape
    yy, xx = np.mgrid[0:H, 0:W].astype(float)
    ink = np.zeros(shape)
    accent = np.zeros(shape)
    top = CY - ((ROWS - 1) * ROW_PITCH + ROW_H) / 2.0
    grid = runs(CELLS, CELL_W, CELL_GAP)

    for row in range(ROWS):
        y0 = top + row * ROW_PITCH
        y1 = y0 + ROW_H

        # Input: complete rows, all in ink, whatever their texture.
        for a, b in INPUT_ROWS[row]:
            ink = np.maximum(ink, rect_cov(xx, yy, ROW_LEFT_X + a, ROW_LEFT_X + b, y0, y1))

        # Output: the same width, one cell per value, three possible fates.
        for state, (a, b) in zip(OUTPUT_GRID[row], grid):
            if state == SUPPRESSED:
                continue
            cov = rect_cov(xx, yy, ROW_RIGHT_X + a, ROW_RIGHT_X + b, y0, y1)
            target = accent if state == HASHED else ink
            np.maximum(target, cov, out=target)

    return ink, accent


def deweb(ink):
    """Salvaged emblem ink, and the coverage of everything redrawn over it.

    Returns (keep, drawn_ink, drawn_accent): the ring, shield, figure and
    padlock that survive from the artwork, then the analytic layer split by
    colour — annulus and data rows in the ink, hashed output cells in the
    accent.
    """
    H, W = ink.shape
    yy, xx = np.mgrid[0:H, 0:W]

    opened = ndi.binary_opening(ink, disk(4))
    lab, n = ndi.label(opened)
    sizes = ndi.sum(opened, lab, range(1, n + 1))
    order = np.argsort(sizes)
    ring_id, shield_id = 1 + int(order[-1]), 1 + int(order[-2])
    inner = [i + 1 for i, s in enumerate(sizes) if s > 2000 and i + 1 not in (ring_id, shield_id)]

    shield = (lab == shield_id) & (yy >= SHIELD_TOP)
    # A protrusion thinner than the disc goes; the ~35px shield edge stays.
    local = (xx >= STUB_BOX[0]) & (xx <= STUB_BOX[1]) & (yy >= STUB_BOX[2]) & (yy <= STUB_BOX[3])
    shield = np.where(local, ndi.binary_opening(shield, disk(8)), shield)

    # The scatter and the sliders are simply not re-added — see step 5b.
    keep = shield | np.isin(lab, inner)

    lab2, n2 = ndi.label(keep)
    small = [i + 1 for i, s in enumerate(ndi.sum(keep, lab2, range(1, n2 + 1))) if s < 10]
    keep &= ~np.isin(lab2, small)

    # Analytic annulus, anti-aliased over ~1.2px so it matches the artwork's edges.
    r = np.hypot(xx - CX, yy - CY)
    ring = np.clip((R_OUT - r) / FEATHER, 0, 1) * np.clip((r - R_IN) / FEATHER, 0, 1)

    # Everything stated as exact geometry rather than salvaged. Two layers,
    # because the hashed cells are the one drawn thing that is not in the ink.
    rows_ink, rows_accent = side_motifs(ink.shape)
    return keep, np.maximum(ring, rows_ink), rows_accent


def build(src, y0, y1, ink_colour, dewebbed, drawn_ink, drawn_accent):
    region = src[y0 : y1 + 1]
    dist = np.abs(region - BG).max(axis=2)
    alpha = np.clip((dist - FLOOR) / (CEIL - FLOOR), 0.0, 1.0)

    keep = np.ones(region.shape[:2], dtype=bool)
    keep[: dewebbed.shape[0]] = dewebbed
    alpha = alpha * keep

    a = np.clip(alpha, 1e-3, 1.0)[..., None]
    unmul = np.clip((region - (1.0 - a) * BG) / a, 0, 255)
    # Warm pixels are the accent. R-B sits at ~+197 for the orange and ~-66 for
    # the navy, so the split is unambiguous and survives anti-aliasing.
    is_accent = (unmul[..., 0] - unmul[..., 2]) > 30
    rgb = np.where(is_accent[..., None], ORANGE, ink_colour).astype(float)

    # Lay the redrawn geometry — ring and the two row blocks — over whatever
    # survived. The rows sit in space the scatter and sliders used to occupy, so
    # there is nothing underneath them to blend with.
    pad = lambda cov: np.pad(cov, ((0, alpha.shape[0] - cov.shape[0]), (0, 0)))
    d_ink, d_accent = pad(drawn_ink), pad(drawn_accent)

    drawn = np.maximum(d_ink, d_accent)
    # The accent keeps its hue on the dark variant, exactly as the padlock does.
    drawn_colour = np.where((d_accent > d_ink)[..., None], ORANGE, ink_colour)
    rgb = np.where((drawn > alpha)[..., None], drawn_colour, rgb)
    alpha = np.maximum(alpha, drawn)

    out = np.dstack([rgb, alpha * 255]).astype(np.uint8)
    out[out[..., 3] == 0] = 0

    img = Image.fromarray(out, "RGBA")
    img = img.crop(img.getbbox())
    pad = 8
    canvas = Image.new("RGBA", (img.width + pad * 2, img.height + pad * 2), (0, 0, 0, 0))
    canvas.paste(img, (pad, pad))
    return canvas


def main():
    source = sys.argv[1] if len(sys.argv) > 1 else "docs/image.png"
    src = np.asarray(Image.open(source).convert("RGB")).astype(np.float64)
    ink = np.abs(src - BG).max(axis=2) > 12

    dewebbed, drawn_ink, drawn_accent = deweb(ink[EMBLEM[0] : EMBLEM[1] + 1])

    for name, end in (("anamika-mark", EMBLEM[1]), ("anamika-logo", LOCKUP_END)):
        for suffix, colour in (("", NAVY), ("-dark", LIGHT_INK)):
            path = os.path.join("src/assets/images", f"{name}{suffix}.png")
            build(src, EMBLEM[0], end, colour, dewebbed, drawn_ink, drawn_accent).save(
                path, optimize=True
            )
            print(f"  {path}  {os.path.getsize(path) / 1024:.1f} kB")


if __name__ == "__main__":
    main()
