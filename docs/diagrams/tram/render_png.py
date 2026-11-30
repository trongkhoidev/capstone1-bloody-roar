"""Render every *.svg in this folder to a 2x PNG with headless Chrome."""
import glob
import os
import re
import subprocess
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
CHROME_CANDIDATES = [
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
]
chrome = next(p for p in CHROME_CANDIDATES if os.path.exists(p))

for svg in sorted(glob.glob(os.path.join(HERE, "*.svg"))):
    text = open(svg, encoding="utf-8").read()
    w, h = map(int, re.search(r'width="(\d+)" height="(\d+)"', text).groups())
    page = os.path.join(tempfile.gettempdir(), "diagram_render.html")
    with open(page, "w", encoding="utf-8") as f:
        f.write(f'<!doctype html><html><body style="margin:0;background:#fff">{text}</body></html>')
    png = svg[:-4] + ".png"
    subprocess.run([
        chrome, "--headless=new", "--disable-gpu", "--hide-scrollbars",
        "--force-device-scale-factor=2", f"--window-size={w},{h}",
        f"--screenshot={png}", "file:///" + page.replace("\\", "/"),
    ], check=True, capture_output=True)
    print("rendered", os.path.basename(png))
