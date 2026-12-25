const themes = {
  system: ["#123B69", "#123B69", "#FFFFFF"],
  person: ["#EAF6EF", "#36714F", "#17492D"],
  external: ["#F2F4F7", "#647489", "#24354A"],
  container: ["#DCECFD", "#3E73AE", "#174876"],
  database: ["#DCECFD", "#3E73AE", "#174876"],
  component: ["#EDF4FC", "#587DA8", "#1F4B78"],
  target: ["#F6F8FB", "#7A8798", "#45566A"],
};

const esc = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const lines = (value) => value ? value.split("\n") : [];
const label = (x, y, value, { size = 14, fill = "#23384F", weight = 400, anchor = "middle", halo = false } = {}) =>
  lines(value).map((line, i) => `<text x="${x}" y="${y + size * 1.25 * i}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${halo ? ' style="paint-order:stroke;stroke:#fff;stroke-width:6;stroke-linejoin:round"' : ""}>${esc(line)}</text>`).join("");

const vertex = (id, value, style, x, y, w, h) =>
  `<mxCell id="${id}" value="${esc(value)}" style="${esc(style)}" vertex="1" parent="1"><mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry"/></mxCell>`;

const dashes = { dependency: "8 5", queued: "8 3 2 3", polling: "12 4 2 4", event: "3 4", optional: "8 5", mount: "2 4" };
const lineStyle = (kind) => dashes[kind] ? ` stroke-dasharray="${dashes[kind]}"` : "";
const arrow = (kind) => kind === "dependency" ? "open-arrow" : "arrow";

function shape(x, y, w, h, fill, stroke, symbol) {
  if (symbol === "ellipse") {
    return `<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}" fill="${fill}" stroke="${stroke}" stroke-width="1.7"/>`;
  }
  const extra = {
    package: `<path d="M${x} ${y}v-10h${Math.min(w / 3, 120)}v10z" fill="${fill}" stroke="${stroke}"/>`,
    deployment: `<path d="M${x} ${y}l10 -10h${w}l-10 10z M${x + w} ${y}l10 -10v${h}l-10 10z" fill="#E4EDF7" stroke="${stroke}"/>`,
    component: `<path d="M${x + w - 25} ${y + 9}h15v17h-15z M${x + w - 28} ${y + 12}h8v4h-8z M${x + w - 28} ${y + 19}h8v4h-8z" fill="${fill}" stroke="${stroke}"/>`,
  }[symbol] ?? "";
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${symbol ? 0 : 10}" fill="${fill}" stroke="${stroke}" stroke-width="1.7"/>${extra}`;
}

const mxShape = {
  ellipse: "ellipse;perimeter=ellipsePerimeter;",
  entity: "rounded=0;",
  package: "shape=folder;tabWidth=70;tabHeight=10;",
  deployment: "shape=cube;size=10;direction=south;",
  component: "shape=component;jettyWidth=8;jettyHeight=4;",
};

export async function render({ file, width, height, title, subtitle, boundary, groups = [], nodes, edges, ports, legend = [], footer }) {
  const elements = { ...Object.fromEntries(groups.map((group, i) => [group.id ?? `group-${i}`, group])), ...nodes };
  const body = [label(32, 43, title, { size: 30, weight: 700, anchor: "start" }), label(33, 69, subtitle, { size: 15, anchor: "start" })];
  const cells = ['<mxCell id="0"/><mxCell id="1" parent="0"/>', vertex("title", title, "text;align=left;fontSize=30;fontStyle=1;fontColor=#23384F;", 32, 11, width - 64, 40), vertex("subtitle", subtitle, "text;align=left;fontSize=15;fontColor=#23384F;", 33, 52, width - 66, 22)];
  if (boundary) {
    const { x, y, w, h, name } = boundary;
    body.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="13" fill="#FCFDFF" stroke="#7996B6" stroke-width="1.6" stroke-dasharray="7 5"/>`,
      label(x + 17, y + 27, name, { size: 16, weight: 700, anchor: "start" }));
    cells.push(vertex("boundary", name, "rounded=1;arcSize=3;dashed=1;strokeColor=#7996B6;fillColor=#FCFDFF;align=left;verticalAlign=top;spacing=14;fontSize=16;fontStyle=1;", x, y, w, h));
  }

  for (const [index, { id, x, y, w, h, name, type, symbol }] of groups.entries()) {
    body.push(shape(x, y, w, h, "#F7FAFE", "#7996B6", symbol),
      label(x + 15, y + 24, name, { size: 16, weight: 700, anchor: "start" }),
      label(x + 15, y + 42, type, { size: 12.5, anchor: "start" }));
    const value = `<b>${esc(name)}</b>${type ? `<br>${esc(type)}` : ""}`;
    const style = mxShape[symbol] ?? "rounded=1;arcSize=3;";
    cells.push(vertex(id ?? `group-${index}`, value, `${style}html=1;strokeColor=#7996B6;fillColor=#F7FAFE;align=left;verticalAlign=top;spacing=14;fontSize=15;`, x, y, w, h));
  }

  for (const [index, [source, target, points, , , , kind]] of edges.entries()) {
    const start = points[0];
    const end = points.at(-1);
    const from = elements[source];
    const to = elements[target];
    const port = (point, box, prefix) =>
      `${prefix}X=${(point[0] - box.x) / box.w};${prefix}Y=${(point[1] - box.y) / box.h};${prefix}Perimeter=0;`;
    const path = points.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join(" ");
    body.push(`<path d="${path}" fill="none" stroke="#526781" stroke-width="1.55"${lineStyle(kind)} marker-end="url(#${arrow(kind)})"/>`);
    const waypoints = points.slice(1, -1).map(([x, y]) => `<mxPoint x="${x}" y="${y}"/>`).join("");
    const dash = dashes[kind] ? `dashed=1;dashPattern=${dashes[kind]};` : "";
    const head = kind === "dependency" ? "endArrow=open;endFill=0;" : "endArrow=block;endFill=1;";
    const style = `${head}${dash}strokeColor=#526781;rounded=0;${port(start, from, "exit")}${port(end, to, "entry")}`;
    cells.push(`<mxCell id="edge-${index}" style="${style}" edge="1" parent="1" source="${source}" target="${target}"><mxGeometry relative="1" as="geometry"><Array as="points">${waypoints}</Array></mxGeometry></mxCell>`);
  }

  for (const [id, n] of Object.entries(nodes)) {
    const { x, y, w, h, kind, name, type, detail, symbol } = n;
    const [fill, stroke, ink] = themes[kind];
    const titleSize = kind === "system" ? 31 : 17;
    const typeSize = kind === "system" ? 15 : 12;
    const detailSize = kind === "system" ? 17 : 13;
    const contentHeight = titleSize + lines(type).length * typeSize * 1.25 + lines(detail).length * detailSize * 1.25 + 9;
    const top = y + (h - contentHeight) / 2 + titleSize - 2;
    const dashed = kind === "target" ? ' stroke-dasharray="7 5"' : "";
    body.push(symbol
      ? shape(x, y, w, h, fill, stroke, symbol)
      : `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${fill}" stroke="${stroke}" stroke-width="1.7"${dashed}/>`);
    if (kind === "database") {
      body.push(`<path d="M${x + 1} ${y + 5} Q${x + w / 2} ${y + 19} ${x + w - 1} ${y + 5}" fill="none" stroke="${stroke}" stroke-width="1.3"/>`);
    }
    body.push(label(x + w / 2, top, name, { size: titleSize, weight: 700, fill: ink }),
      label(x + w / 2, top + typeSize + 5, type, { size: typeSize, fill: ink }),
      label(x + w / 2, top + lines(type).length * typeSize * 1.25 + detailSize + 8, detail, { size: detailSize, fill: ink }));
    const html = `<b style="font-size:${titleSize}px">${esc(name)}</b><br><span style="font-size:${typeSize}px">${esc(type).replace(/\n/g, "<br>")}</span><br><span style="font-size:${detailSize}px">${esc(detail).replace(/\n/g, "<br>")}</span>`;
    const nativeShape = mxShape[symbol] ?? (kind === "database" ? "shape=cylinder3;boundedLbl=1;size=9;" : "rounded=1;arcSize=12;");
    cells.push(vertex(id, html, `${nativeShape}html=1;whiteSpace=wrap;fillColor=${fill};strokeColor=${stroke};fontColor=${ink};strokeWidth=1.7;${kind === "target" ? "dashed=1;" : ""}`, x, y, w, h));
  }

  const renderedPorts = new Set();
  for (const [index, [source, target, points, description, [x, y] = [], tech]] of edges.entries()) {
    if (ports) {
      for (const [id, [px, py]] of [[source, points[0]], [target, points.at(-1)]]) {
        if (elements[id].kind === "person" || renderedPorts.has(`${px},${py}`)) continue;
        renderedPorts.add(`${px},${py}`);
        body.push(`<rect x="${px - 3.5}" y="${py - 3.5}" width="7" height="7" fill="white" stroke="#526781"/>`);
        cells.push(vertex(`port-${renderedPorts.size}`, "", "fillColor=#FFFFFF;strokeColor=#526781;", px - 3.5, py - 3.5, 7, 7));
      }
    }
    if (!description && !tech) continue;
    const value = tech ? `${description}\n[${tech}]` : description;
    const labelWidth = Math.max(...lines(value).map((line) => line.length)) * 7 + 10;
    body.push(label(x, y, description, { size: 13, halo: true }),
      label(x, y + lines(description).length * 16.25, tech ? `[${tech}]` : "", { size: 11, fill: "#405A74", halo: true }));
    cells.push(vertex(`label-${index}`, esc(value).replace(/\n/g, "<br>"), "text;html=1;align=center;fontSize=13;fontColor=#23384F;labelBackgroundColor=#FFFFFF;", x - labelWidth / 2, y - 15, labelWidth, lines(value).length * 16));
  }

  for (const [index, [kind, value]] of legend.entries()) {
    const x = 32 + index * ((width - 64) / legend.length);
    const y = height - 87;
    body.push(`<path d="M${x} ${y}h39" fill="none" stroke="#526781" stroke-width="1.55"${lineStyle(kind)} marker-end="url(#${arrow(kind)})"/>`,
      label(x + 51, y + 4, value, { size: 13, anchor: "start" }));
    cells.push(vertex(`legend-${index}`, value, "text;align=left;fontSize=13;fontColor=#23384F;", x + 51, y - 11, (width - 64) / legend.length - 58, 22));
    const dash = dashes[kind] ? `dashed=1;dashPattern=${dashes[kind]};` : "";
    const head = kind === "dependency" ? "endArrow=open;endFill=0;" : "endArrow=block;endFill=1;";
    cells.push(`<mxCell id="legend-line-${index}" style="${head}${dash}strokeColor=#526781;rounded=0;" edge="1" parent="1"><mxGeometry relative="1" as="geometry"><mxPoint x="${x}" y="${y}" as="sourcePoint"/><mxPoint x="${x + 39}" y="${y}" as="targetPoint"/></mxGeometry></mxCell>`);
  }

  if (footer) {
    const y = height - 28 - (lines(footer).length - 1) * 17.5;
    body.push(label(32, y, footer, { size: 14, anchor: "start" }));
    cells.push(vertex("footer", esc(footer).replace(/\n/g, "<br>"), "text;html=1;align=left;fontSize=14;fontColor=#23384F;", 32, y - 15, width - 64, lines(footer).length * 18));
  }

  const dir = new URL("../", import.meta.url).pathname;
  const openArrow = edges.some((edge) => edge[6] === "dependency")
    ? '<marker id="open-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M1 1 L9 5 L1 9" fill="none" stroke="#526781" stroke-width="1.35"/></marker>'
    : "";
  await Bun.write(`${dir}${file}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Arial, Helvetica, sans-serif"><defs><marker id="arrow" viewBox="0 0 10 10" refX="9.5" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0 L10 5 L0 10z" fill="#526781"/></marker>${openArrow}</defs><rect width="100%" height="100%" fill="white"/>${body.join("")}</svg>`);
  await Bun.write(`${dir}${file}.drawio`, `<mxfile host="app.diagrams.net"><diagram name="${esc(title)}" id="${file}"><mxGraphModel grid="0" page="1" pageScale="1" pageWidth="${width}" pageHeight="${height}"><root>${cells.join("")}</root></mxGraphModel></diagram></mxfile>\n`);
  const png = Bun.spawnSync(["rsvg-convert", "-z", "2", "-o", `${dir}${file}.png`, `${dir}${file}.svg`]);
  if (png.exitCode !== 0) throw new Error(png.stderr.toString());
}
