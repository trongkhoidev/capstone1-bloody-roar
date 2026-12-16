from html import escape
from pathlib import Path
import re
import subprocess

out = Path(__file__).resolve().parent.parent
draft = out.parents[1] / "submit-document/drafts/khoi/3-ProductBacklog_SprintBacklog_BloodyRoar.md"
rows = re.findall(r'^\| Jira Sprint (\d+) \| [^|]+ \| (\d+) \| (\d+|Future cutoff) \|$',
                  draft.read_text(), re.M)
assert rows and [int(s) for s, _, _ in rows] == list(range(1, len(rows) + 1))
assert all(done == "Future cutoff" or 0 <= int(done) <= int(total) for _, total, done in rows)
last = max(int(total) for _, total, _ in rows)
ceiling = (last + 19) // 20 * 20
x = lambda index: 90 + 820 * index / (len(rows) - 1)
y = lambda count: 420 - 324 * count / ceiling
resolved = [(i, int(done)) for i, (_, _, done) in enumerate(rows) if done != "Future cutoff"]
scope = [(i, int(total)) for i, (_, total, _) in enumerate(rows)]


def text(px, py, label, size=14, align="start", weight="normal"):
    return (f'<text x="{px}" y="{py}" text-anchor="{align}" font-size="{size}" font-weight="{weight}">'
            f'{escape(str(label))}</text>')


def line(points, color, dash="", dots=False):
    path = " ".join(f"{x(i):.2f},{y(count):.2f}" for i, count in points)
    markers = "".join(f'<circle cx="{x(i)}" cy="{y(count)}" r="4" fill="{color}"/>'
                      for i, count in points) if dots else ""
    return (f'<polyline points="{path}" fill="none" stroke="{color}" stroke-width="3" '
            f'stroke-dasharray="{dash}"/>{markers}')


parts = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="575" font-family="Arial, sans-serif" fill="#23384f">',
    '<rect width="100%" height="100%" fill="white"/>',
    text(38, 46, "Bloody-Roar Jira sprint burn-up", 29, weight="bold"),
    text(38, 71, "Cumulative ticket count · Snapshot on 26 November 2026", 15),
]
for tick in range(0, ceiling + 1, 20):
    parts.append(f'<path d="M90 {y(tick)}H910" stroke="#dce4ed"/>')
    parts.append(text(78, y(tick) + 5, tick, align="end"))
for i, (sprint, _, _) in enumerate(rows):
    parts.append(text(x(i), 447, f"Sprint {sprint}", align="middle"))
parts.extend([
    line(scope[:resolved[-1][0] + 1], "#224f82", dots=True),
    line(scope[resolved[-1][0]:], "#224f82", "7 5", dots=True),
    line(resolved, "#187449", dots=True),
    '<path d="M90 482h31" stroke="#224f82" stroke-width="3"/>',
    text(131, 487, "Assigned scope"),
    '<path d="M340 482h31" stroke="#187449" stroke-width="3"/>',
    text(381, 487, "Resolved by scheduled sprint end"),
    '<path d="M693 482h31" stroke="#224f82" stroke-width="3" stroke-dasharray="7 5"/>',
    text(734, 487, "Scope at future cutoffs"),
    text(38, 532, "Historical scope is reconstructed from sprint assignments in this snapshot."),
    text(38, 554, "Future sprint completion values are omitted. Counts use Jira resolution dates."),
    "</svg>",
])
svg = out / "15-sprint-burn-up.svg"
svg.write_text("\n".join(parts))
subprocess.run(["rsvg-convert", "-z", "2", "-o", svg.with_suffix(".png"), svg], check=True)
