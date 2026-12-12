from itertools import count
from pathlib import Path
import re
from subprocess import check_output
import xml.etree.ElementTree as ET


def convert(source):
    svg = ET.fromstring(check_output(["plantuml", "-tsvg", "-pipe"], input=source.read_bytes()))
    _, _, width, height = map(float, svg.attrib["viewBox"].split())
    document = ET.Element("mxfile", host="app.diagrams.net")
    page = ET.SubElement(document, "diagram", name=source.stem, id=source.stem)
    model = ET.SubElement(page, "mxGraphModel", grid="0", page="1",
                          pageScale="1", pageWidth=str(width), pageHeight=str(height))
    root = ET.SubElement(model, "root")
    ET.SubElement(root, "mxCell", id="0")
    ET.SubElement(root, "mxCell", id="1", parent="0")
    ids = count(2)
    placed_rects = set()

    def cell(kind, value="", style=""):
        return ET.SubElement(root, "mxCell", {"id": str(next(ids)), "parent": "1",
                                             kind: "1", "value": value, "style": style})

    def vertex(x, y, w, h, value, style):
        item = cell("vertex", value, style)
        ET.SubElement(item, "mxGeometry", x=str(x), y=str(y), width=str(w),
                      height=str(h), attrib={"as": "geometry"})

    def edge(points, style, arrow=False):
        item = cell("edge", style=f"edgeStyle=none;rounded=0;{style}"
                                  + ("endArrow=classic;endFill=1;" if arrow else "endArrow=none;"))
        geometry = ET.SubElement(item, "mxGeometry", relative="1", attrib={"as": "geometry"})
        for (x, y), name in ((points[0], "sourcePoint"), (points[-1], "targetPoint")):
            ET.SubElement(geometry, "mxPoint", x=str(x), y=str(y), attrib={"as": name})
        if len(points) > 2:
            bends = ET.SubElement(geometry, "Array", attrib={"as": "points"})
            for x, y in points[1:-1]:
                ET.SubElement(bends, "mxPoint", x=str(x), y=str(y))

    def stroke(element):
        css = dict(rule.split(":", 1) for rule in element.get("style", "").split(";") if ":" in rule)
        color = css.get("stroke", "#181818")
        width = css.get("stroke-width", "1")
        dash = "dashed=1;" if "stroke-dasharray" in css else ""
        return f"strokeColor={color};strokeWidth={width};{dash}"

    def line(element):
        return [(float(element.get(f"x{i}")), float(element.get(f"y{i}"))) for i in (1, 2)]

    def text_elements(group):
        for element in group.findall("{*}text"):
            draw(element)

    def draw(element):
        tag = element.tag.split("}")[-1]
        fill = element.get("fill", "none")
        if tag == "g":
            kind = element.get("class", "")
            if kind == "message":
                segments = element.findall("{*}line")
                head = points(element.find("{*}polygon").get("points"))[1]
                start, end = line(segments[0])
                if len(segments) > 1:
                    route = [start, end, line(segments[1])[1], head]
                else:
                    route = [max((start, end), key=lambda point: abs(point[0] - head[0])), head]
                edge(route, stroke(segments[0]), arrow=True)
                text_elements(element)
            elif kind.startswith("participant participant-head") and element.find("{*}rect") is None:
                label = element.find("{*}text")
                x = float(label.get("x")) + float(label.get("textLength")) / 2
                y = float(label.get("y"))
                shape = "umlActor" if element.find("{*}ellipse") is not None else "cylinder3"
                vertex(x - 27, y - 114, 54, 87, "", f"shape={shape};fillColor=#E2E2F0;strokeColor=#181818;")
                text_elements(element)
            else:
                for child in element:
                    draw(child)
        elif tag == "text":
            x, y, size = (float(element.get(key)) for key in ("x", "y", "font-size"))
            length = float(element.get("textLength", "8")) + 12
            bold = "fontStyle=1;" if element.get("font-weight") == "700" else ""
            vertex(x, y - size, length, size * 1.25, "".join(element.itertext()),
                   f"text;html=0;align=left;spacing=0;fontSize={size};{bold}")
        elif tag == "line":
            edge(line(element), stroke(element))
        elif tag == "rect" and element.get("fill-opacity") != "0":
            bounds = tuple(float(element.get(key)) for key in ("x", "y", "width", "height"))
            if (bounds, fill) not in placed_rects:
                placed_rects.add((bounds, fill))
                vertex(*bounds, "", f"rounded={int(bool(element.get('rx')))};fillColor={fill};{stroke(element)}")
        elif tag == "path" and fill in ("#FEFFDD", "#EEE"):
            xs, ys = zip(*points(element.get("d")))
            w, h = max(xs) - min(xs), max(ys) - min(ys)
            is_note = fill == "#FEFFDD"
            if not is_note or w > 24:
                shape = "shape=note;size=20;" if is_note else ""
                vertex(min(xs), min(ys), w, h, "", f"{shape}fillColor={fill};{stroke(element)}")

    def points(value):
        numbers = list(map(float, re.findall(r"-?\d+(?:\.\d+)?", value)))
        return list(zip(numbers[::2], numbers[1::2]))

    for item in svg.find("{*}g"):
        draw(item)
    ET.ElementTree(document).write(source.with_suffix(".drawio"), encoding="utf-8")


if __name__ == "__main__":
    for file in sorted(Path(__file__).resolve().parent.parent.glob("*-seq-*.puml")):
        convert(file)
