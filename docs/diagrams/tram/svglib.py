"""Tiny SVG helper for the Bloody-Roar BFD / Context / DFD diagrams."""
import html
import math

FONT = "Arial, Helvetica, sans-serif"
STROKE = "#1f2328"
FILL_ENTITY = "#eef2f7"
FILL_PROCESS = "#e8f1fd"
FILL_STORE = "#fff7e0"
FILL_GROUP = "#dde7f3"


def esc(s):
    return html.escape(s, quote=True)


class Shape:
    def __init__(self, kind, cx, cy, w, h):
        self.kind, self.cx, self.cy, self.w, self.h = kind, cx, cy, w, h

    @property
    def left(self):
        return self.cx - self.w / 2

    @property
    def right(self):
        return self.cx + self.w / 2

    @property
    def top(self):
        return self.cy - self.h / 2

    @property
    def bottom(self):
        return self.cy + self.h / 2

    def exit_point(self, p, d):
        """Point where the ray p + t*d (p inside the shape) leaves the shape."""
        px, py = p
        dx, dy = d
        if self.kind == "ellipse":
            a, b = self.w / 2, self.h / 2
            ux, uy = px - self.cx, py - self.cy
            A = (dx / a) ** 2 + (dy / b) ** 2
            B = 2 * (ux * dx / a**2 + uy * dy / b**2)
            C = (ux / a) ** 2 + (uy / b) ** 2 - 1
            t = (-B + math.sqrt(max(B * B - 4 * A * C, 0))) / (2 * A)
        else:
            ts = []
            if dx:
                ts.append(((self.right if dx > 0 else self.left) - px) / dx)
            if dy:
                ts.append(((self.bottom if dy > 0 else self.top) - py) / dy)
            t = min(ts)
        return (px + t * dx, py + t * dy)


def unit(a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    n = math.hypot(dx, dy) or 1
    return (dx / n, dy / n)


class Diagram:
    def __init__(self, w, h):
        self.w, self.h = w, h
        self.back, self.front = [], []

    # ---------- text ----------
    def text(self, x, y, lines, size=13, anchor="middle", valign="middle",
             weight="normal", halo=False, color=STROKE, italic=False):
        if isinstance(lines, str):
            lines = [lines]
        lh = size * 1.25
        total = lh * len(lines)
        if valign == "top":
            top = y
        elif valign == "bottom":
            top = y - total
        else:
            top = y - total / 2
        extra = ' paint-order="stroke" stroke="#ffffff" stroke-width="5" stroke-linejoin="round"' if halo else ""
        style = ' font-style="italic"' if italic else ""
        out = []
        for i, ln in enumerate(lines):
            by = top + size * 0.95 + i * lh
            out.append(
                f'<text x="{x:.1f}" y="{by:.1f}" font-family="{FONT}" font-size="{size}" '
                f'font-weight="{weight}" text-anchor="{anchor}" fill="{color}"{extra}{style}>{esc(ln)}</text>'
            )
        self.front.append("\n".join(out))

    # ---------- shapes ----------
    def entity(self, cx, cy, w, h, lines, size=14, dup=False, fill=FILL_ENTITY):
        s = Shape("rect", cx, cy, w, h)
        self.back.append(
            f'<rect x="{s.left+4:.1f}" y="{s.top+4:.1f}" width="{w}" height="{h}" fill="#c9d1da"/>'
            f'<rect x="{s.left:.1f}" y="{s.top:.1f}" width="{w}" height="{h}" fill="{fill}" stroke="{STROKE}" stroke-width="1.6"/>'
        )
        if dup:  # duplicated external entity marker
            self.back.append(
                f'<line x1="{s.left:.1f}" y1="{s.top+14:.1f}" x2="{s.left+14:.1f}" y2="{s.top:.1f}" stroke="{STROKE}" stroke-width="1.4"/>'
            )
        self.text(cx, cy, lines, size=size, weight="bold")
        return s

    def box(self, cx, cy, w, h, lines, size=13, fill="#ffffff", weight="normal", rx=4, sw=1.4):
        s = Shape("rect", cx, cy, w, h)
        self.back.append(
            f'<rect x="{s.left:.1f}" y="{s.top:.1f}" width="{w}" height="{h}" rx="{rx}" fill="{fill}" stroke="{STROKE}" stroke-width="{sw}"/>'
        )
        self.text(cx, cy, lines, size=size, weight=weight)
        return s

    def ellipse(self, cx, cy, rx, ry, lines, size=18):
        s = Shape("ellipse", cx, cy, rx * 2, ry * 2)
        self.back.append(
            f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" fill="{FILL_PROCESS}" stroke="{STROKE}" stroke-width="1.8"/>'
        )
        self.text(cx, cy, lines, size=size, weight="bold")
        return s

    def process(self, cx, cy, w, h, pid, lines, size=14):
        """Gane & Sarson process: rounded box with an ID band on top."""
        s = Shape("rect", cx, cy, w, h)
        band = 26
        self.back.append(
            f'<rect x="{s.left:.1f}" y="{s.top:.1f}" width="{w}" height="{h}" rx="12" fill="{FILL_PROCESS}" stroke="{STROKE}" stroke-width="1.8"/>'
            f'<line x1="{s.left:.1f}" y1="{s.top+band:.1f}" x2="{s.right:.1f}" y2="{s.top+band:.1f}" stroke="{STROKE}" stroke-width="1.2"/>'
        )
        self.text(cx, s.top + band / 2, pid, size=13, weight="bold")
        self.text(cx, s.top + band + (h - band) / 2, lines, size=size, weight="bold")
        return s

    def store(self, cx, cy, w, h, sid, name, size=13, dup=False):
        """Gane & Sarson data store: open-ended box with an ID cell."""
        s = Shape("rect", cx, cy, w, h)
        l, r, t, b = s.left, s.right, s.top, s.bottom
        idw = 40
        dup_line = (
            f'<line x1="{l+6:.1f}" y1="{t:.1f}" x2="{l+6:.1f}" y2="{b:.1f}" stroke="{STROKE}" stroke-width="1.2"/>'
            if dup else ""
        )
        self.back.append(
            f'<rect x="{l:.1f}" y="{t:.1f}" width="{w}" height="{h}" fill="{FILL_STORE}" stroke="none"/>'
            f'<path d="M{r:.1f},{t:.1f} H{l:.1f} V{b:.1f} H{r:.1f}" fill="none" stroke="{STROKE}" stroke-width="1.6"/>'
            f'<line x1="{l+idw:.1f}" y1="{t:.1f}" x2="{l+idw:.1f}" y2="{b:.1f}" stroke="{STROKE}" stroke-width="1.2"/>'
            + dup_line
        )
        self.text(l + idw / 2 + (3 if dup else 0), cy, sid, size=size, weight="bold")
        self.text(l + idw + 10, cy, name, size=size, anchor="start")
        return s

    # ---------- connectors ----------
    def line(self, pts, a=None, b=None, arrow="end", label=None, at=None,
             anchor="middle", valign="middle", size=12, dash=False, width=1.4):
        pts = [tuple(p) for p in pts]
        if a is not None:
            pts[0] = a.exit_point(pts[0], unit(pts[0], pts[1]))
        if b is not None:
            pts[-1] = b.exit_point(pts[-1], unit(pts[-1], pts[-2]))
        d = "M" + " L".join(f"{x:.1f},{y:.1f}" for x, y in pts)
        marks = ""
        if arrow in ("end", "both"):
            marks += ' marker-end="url(#arrow)"'
        if arrow in ("start", "both"):
            marks += ' marker-start="url(#arrowStart)"'
        dash_attr = ' stroke-dasharray="6 4"' if dash else ""
        self.back.append(
            f'<path d="{d}" fill="none" stroke="{STROKE}" stroke-width="{width}"{dash_attr}{marks}/>'
        )
        if label:
            if at is None:
                at = midpoint(pts)
            self.text(at[0], at[1], label, size=size, anchor=anchor, valign=valign, halo=True)
        return pts

    def svg(self):
        defs = (
            "<defs>"
            f'<marker id="arrow" viewBox="0 0 10 10" refX="9.5" refY="5" markerWidth="9" markerHeight="9" orient="auto">'
            f'<path d="M0,0 L10,5 L0,10 z" fill="{STROKE}"/></marker>'
            f'<marker id="arrowStart" viewBox="0 0 10 10" refX="0.5" refY="5" markerWidth="9" markerHeight="9" orient="auto">'
            f'<path d="M10,0 L0,5 L10,10 z" fill="{STROKE}"/></marker>'
            "</defs>"
        )
        return (
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{self.w}" height="{self.h}" '
            f'viewBox="0 0 {self.w} {self.h}">{defs}'
            f'<rect width="100%" height="100%" fill="#ffffff"/>'
            + "\n".join(self.back) + "\n" + "\n".join(self.front) + "</svg>"
        )

    def save(self, path):
        with open(path, "w", encoding="utf-8") as f:
            f.write(self.svg())


def midpoint(pts):
    segs = [(pts[i], pts[i + 1]) for i in range(len(pts) - 1)]
    total = sum(math.dist(a, b) for a, b in segs)
    half = total / 2
    for a, b in segs:
        L = math.dist(a, b)
        if half <= L:
            t = half / L if L else 0
            return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
        half -= L
    return pts[-1]
