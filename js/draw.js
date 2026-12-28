/*
 * draw.js
 * Draws the pictures: grids of dice, shapes and coins, path drawings, and the
 * history plot. Each function returns SVG markup as text. The colors come from
 * style.css, so the pictures follow light and dark mode.
 */
(function (root) {
  "use strict";
  const MM = (root.MM = root.MM || {});
  const U = MM.util;

  const CELL = 30; // size of one grid cell
  const GAP = 7; // space between cells
  const PAD = 8; // space around the grid

  // Which of the nine pip positions (3 by 3, left to right, top to bottom) each face uses.
  const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

  function open(w, h, label) {
    const shown = Math.min(520, Math.round(w * 1.25));
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" class="pic" style="max-width:${shown}px" role="img" aria-label="${U.esc(label)}">` +
      `<rect class="pic-bg" x="0.5" y="0.5" width="${w - 1}" height="${h - 1}"/>`;
  }

  function grid(pic, label, cell) {
    const w = 2 * PAD + pic.cols * CELL + (pic.cols - 1) * GAP;
    const h = 2 * PAD + pic.rows * CELL + (pic.rows - 1) * GAP;
    let out = open(w, h, label);
    for (let r = 0; r < pic.rows; r++) {
      for (let c = 0; c < pic.cols; c++) {
        out += cell(pic.cells[r * pic.cols + c], PAD + c * (CELL + GAP), PAD + r * (CELL + GAP));
      }
    }
    return out + "</svg>";
  }

  function die(face, x, y) {
    let out = `<rect class="die" x="${x + 0.5}" y="${y + 0.5}" width="${CELL - 1}" height="${CELL - 1}" rx="3"/>`;
    PIPS[face].forEach((p) => {
      out += `<circle class="pip" cx="${x + 7.5 + (p % 3) * 7.5}" cy="${y + 7.5 + Math.floor(p / 3) * 7.5}" r="2.6"/>`;
    });
    return out;
  }

  function shape(cell, x, y) {
    const cx = x + CELL / 2;
    const cy = y + CELL / 2;
    const cls = `class="shape-${cell.c}"`;
    if (cell.s === "circle") return `<circle ${cls} cx="${cx}" cy="${cy}" r="11"/>`;
    if (cell.s === "square") return `<rect ${cls} x="${cx - 10.5}" y="${cy - 10.5}" width="21" height="21"/>`;
    return `<polygon ${cls} points="${cx},${cy - 12} ${cx - 12.5},${cy + 10} ${cx + 12.5},${cy + 10}"/>`;
  }

  function coin(side, x, y) {
    const cx = x + CELL / 2;
    const cy = y + CELL / 2;
    return `<circle class="coin" cx="${cx}" cy="${cy}" r="13"/>` +
      `<text class="coin-letter" x="${cx}" y="${cy + 5}" text-anchor="middle">${side === "H" ? "H" : "T"}</text>`;
  }

  function path(pic) {
    const pts = pic.points.map((p) => p[0] + "," + p[1]).join(" ");
    const a = pic.points[0];
    const b = pic.points[pic.points.length - 1];
    const bar = pic.bar;
    return open(pic.w, pic.h, "A line from a green dot to a red dot, with a scale bar underneath") +
      `<polyline class="pic-path" points="${pts}"/>` +
      `<circle class="pic-start" cx="${a[0]}" cy="${a[1]}" r="6"/>` +
      `<circle class="pic-end" cx="${b[0]}" cy="${b[1]}" r="6"/>` +
      `<path class="pic-bar" d="M${bar.x} ${bar.y - 6}V${bar.y + 6}M${bar.x} ${bar.y}H${bar.x + bar.len}M${bar.x + bar.len} ${bar.y - 6}V${bar.y + 6}"/>` +
      `<text class="pic-label" x="${bar.x + bar.len / 2}" y="${bar.y - 11}" text-anchor="middle">${U.esc(pic.label)}</text>` +
      "</svg>";
  }

  // Turns the picture data of a question into SVG.
  function picture(pic) {
    if (pic.type === "dice") return grid(pic, `A grid of dice, ${pic.rows} rows by ${pic.cols} columns`, die);
    if (pic.type === "shapes") return grid(pic, `A grid of colored shapes, ${pic.rows} rows by ${pic.cols} columns`, shape);
    if (pic.type === "coins") return grid(pic, `A grid of coins showing H or T, ${pic.rows} rows by ${pic.cols} columns`, coin);
    return path(pic);
  }

  /* ---------- history plot ---------- */

  // A round step size (1, 2 or 5 times a power of ten) that splits `span` into about four parts.
  function niceStep(span) {
    const raw = span / 4;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const n = raw / mag;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * mag;
  }

  // A gray line plot of past results, drawn `width` pixels wide.
  // values: the numbers to plot, oldest first. caption: the small text in the corner.
  function historyPlot(values, width, caption) {
    const W = Math.max(240, Math.round(width));
    const H = 160;
    const left = 44, right = 14, top = 12, bottom = 26;
    const n = values.length;
    const maxV = Math.max.apply(null, values);
    const minV = Math.min.apply(null, values);
    const step = niceStep(Math.max(maxV - Math.min(0, minV), 1e-9));
    const lo = minV < 0 ? Math.floor(minV / step) * step : 0;
    let hi = Math.ceil(maxV / step) * step;
    if (hi <= lo) hi = lo + step;
    const x = (i) => (n === 1 ? (left + W - right) / 2 : left + ((W - left - right) * i) / (n - 1));
    const y = (v) => top + (H - top - bottom) * (1 - (v - lo) / (hi - lo));
    const r1 = (v) => Math.round(v * 10) / 10;

    let out = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" class="plot" role="img" aria-label="${U.esc(caption)}">` +
      `<rect class="plot-bg" x="0.5" y="0.5" width="${W - 1}" height="${H - 1}"/>`;
    [lo, (lo + hi) / 2, hi].forEach((v) => {
      out += `<line class="plot-grid" x1="${left}" x2="${W - right}" y1="${r1(y(v))}" y2="${r1(y(v))}"/>` +
        `<text class="plot-text" x="${left - 6}" y="${r1(y(v)) + 4}" text-anchor="end">${U.fmtSig(v, 3)}</text>`;
    });
    if (n > 1) out += `<polyline class="plot-line" points="${values.map((v, i) => r1(x(i)) + "," + r1(y(v))).join(" ")}"/>`;
    values.forEach((v, i) => {
      out += `<circle class="plot-dot" cx="${r1(x(i))}" cy="${r1(y(v))}" r="3"><title>${U.fmtSig(v, 4)}</title></circle>`;
    });
    out += `<text class="plot-text" x="${W - right}" y="${H - 8}" text-anchor="end">${U.esc(caption)}</text></svg>`;
    return out;
  }

  MM.draw = { picture, historyPlot };

  if (typeof module !== "undefined" && module.exports) module.exports = MM;
})(typeof window !== "undefined" ? window : globalThis);
