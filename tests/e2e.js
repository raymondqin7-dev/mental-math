/*
 * Browser tests. These open the real page in Chromium and use it the way a
 * person would: clicking, typing answers, waiting for clocks, reloading,
 * going offline, and shrinking the window to phone size.
 *
 * They need Playwright, which is not part of the app:
 *
 *     npm install --no-save playwright
 *     npx playwright install chromium
 *     node tests/e2e.js
 *
 * Answers are worked out here from what is on the screen (the problem text, or
 * the dice, shapes and lines in a picture), never by asking the app.
 * Set SHOTS=some/folder to also save screenshots there.
 */
"use strict";
const path = require("path");
const fs = require("fs");
const { start } = require("./server.js");

let chromium, devices;
try {
  ({ chromium, devices } = require("playwright"));
} catch (e) {
  console.error("Playwright is not installed. Run: npm install --no-save playwright && npx playwright install chromium");
  process.exit(2);
}

const PORT = Number(process.env.PORT || 8765);
const BASE = `http://localhost:${PORT}/`;
const SHOTS = process.env.SHOTS || "";
const ONLY = process.env.ONLY || ""; // run only the tests whose name contains this text
const MINUS = "\u2212", TIMES = "\u00d7", DIVIDE = "\u00f7";

let browser;
let passed = 0;
const failures = [];

function ok(cond, msg) {
  if (!cond) throw new Error(msg || "assertion failed");
}
function eq(a, b, msg) {
  if (a !== b) throw new Error(`${msg || "not equal"}: got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);
}
function near(a, b, tol, msg) {
  if (!(Math.abs(a - b) <= tol)) throw new Error(`${msg || "not close"}: got ${a}, expected ${b}`);
}

/* ---------- opening pages ---------- */

async function openPage(opts) {
  const o = opts || {};
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 1100, height: 850 } }, o.context));
  if (o.init) await ctx.addInitScript(o.init);
  const page = await ctx.newPage();
  const problems = [];
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    if (o.offline && /net::ERR|Failed to load resource/.test(m.text())) return; // expected while offline
    problems.push("console error: " + m.text());
  });
  page.on("pageerror", (e) => problems.push("page error: " + e.message));
  if (o.clock) await page.clock.install();
  await page.goto(o.url || BASE);
  return { ctx, page, problems };
}

async function test(name, fn) {
  if (ONLY && !name.includes(ONLY)) return;
  const opened = [];
  const open = async (opts) => {
    const o = await openPage(opts);
    opened.push(o);
    return o.page;
  };
  try {
    await fn(open, opened);
    opened.forEach((o) => ok(!o.problems.length, "the page reported: " + o.problems.join(" | ")));
    passed++;
    console.log("  ok    " + name);
  } catch (e) {
    failures.push(name + "\n      " + String(e.stack || e).split("\n").slice(0, 4).join("\n      "));
    console.log("  FAIL  " + name);
    if (SHOTS) {
      for (let i = 0; i < opened.length; i++) {
        await opened[i].page.screenshot({ path: path.join(SHOTS, `fail_${failures.length}_${i}.png`), fullPage: true }).catch(() => {});
      }
    }
  } finally {
    for (const o of opened) await o.ctx.close().catch(() => {});
  }
}

async function shot(page, name) {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + ".png"), fullPage: true });
}

/* ---------- reading the page ---------- */

const seen = (page, sel) => page.evaluate((s) => { const el = document.querySelector(s); return !!el && el.getClientRects().length > 0; }, sel);
const text = (page, sel) => page.evaluate((s) => document.querySelector(s).textContent, sel);
const value = (page, sel) => page.evaluate((s) => document.querySelector(s).value, sel);

async function view(page) {
  return page.evaluate(() => ["settings", "game", "end"].filter((v) => !document.getElementById(v + "View").hidden).join("+"));
}

// Everything on the round screen.
async function look(page) {
  return page.evaluate(() => {
    const el = (id) => document.getElementById(id);
    const vis = (id) => el(id).getClientRects().length > 0;
    return {
      // "3 / 7" is read as "3/7", and a raised exponent as "^5".
      text: vis("qText") ? el("qText").innerHTML.replace(/<sup>(\d+)<\/sup>/g, "^$1").replace(/ \/ /g, "/") : "",
      suffix: vis("qSuffix") ? el("qSuffix").textContent : "",
      prompt: vis("qPrompt") ? el("qPrompt").textContent : "",
      picture: vis("qPicture"),
      prefix: vis("qPrefix") ? el("qPrefix").textContent : "",
      slash: vis("singleBox") && !el("slashBtn").hidden, // the question takes a fraction
      slashSeen: vis("slashBtn"), // the on-screen / button is showing (touch screens only)
      single: vis("singleBox"),
      bounds: vis("boundsRow"),
      submit: vis("submitBtn") || vis("submitBtn2"),
      options: vis("mcRow") ? Array.from(document.querySelectorAll("#mcRow .optlabel")).map((e) => e.textContent) : null,
      hint: vis("hintLine") ? el("hintLine").textContent : "",
      last: el("lastLine").textContent,
      hud: Array.from(document.querySelectorAll("#hudLeft span")).map((e) => e.textContent),
      score: Number(el("hudRight").textContent.replace("Score: ", "").replace("\u2212", "-")),
      scoreText: el("hudRight").textContent,
      focus: document.activeElement ? document.activeElement.id : "",
      box: el("answer").value,
    };
  });
}

async function endScreen(page) {
  eq(await view(page), "end", "the end screen is showing");
  return page.evaluate(() => {
    const el = (id) => document.getElementById(id);
    return {
      score: el("endScore").textContent,
      detail: el("endDetail").textContent,
      note: el("endNote").hidden ? "" : el("endNote").textContent,
      rows: Array.from(document.querySelectorAll("#reviewBody tr")).map((tr) => Array.from(tr.children).map((td) => td.textContent)),
    };
  });
}

async function history(page) {
  return page.evaluate(() => ({
    stats: document.getElementById("histStats").textContent,
    note: document.getElementById("histNote").hidden ? "" : document.getElementById("histNote").textContent,
    dots: document.querySelectorAll("#histPlot circle").length,
    lines: document.querySelectorAll("#histPlot polyline").length,
    caption: (Array.from(document.querySelectorAll("#histPlot text")).pop() || { textContent: "" }).textContent,
    clear: document.getElementById("clearHistBtn").getClientRects().length > 0,
  }));
}

const presetState = (page) => page.evaluate(() => {
  const sel = document.getElementById("preset");
  return {
    names: Array.from(sel.options).map((o) => o.textContent),
    chosen: sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].textContent : null,
    canDelete: !document.getElementById("delPresetBtn").disabled,
  };
});

// The settings that show an error, in the order they appear: [{ field, message }].
// Every boxed setting must have a note, and every note a boxed setting.
const errorsShown = (page) => page.evaluate(() => {
  const boxed = Array.from(document.querySelectorAll("#settingsForm .invalid")).map((el) => el.dataset.field);
  const notes = Array.from(document.querySelectorAll("#settingsForm .errmsg.field")).map((el) => ({ field: el.dataset.for, message: el.textContent, shown: el.getClientRects().length > 0 }));
  if (boxed.join() !== notes.map((n) => n.field).join() || notes.some((n) => !n.shown)) throw new Error("boxes " + boxed.join() + " but notes " + JSON.stringify(notes));
  return notes.map((n) => ({ field: n.field, message: n.message }));
});

const noSideScroll = async (page, what) => {
  const r = await page.evaluate(() => ({ w: document.documentElement.scrollWidth, v: window.innerWidth }));
  ok(r.w <= r.v, `${what}: the page is wider than the screen (${r.w} > ${r.v})`);
};

/* ---------- changing settings ---------- */

const key = (k) => `[data-key="${k}"]`;
async function setBox(page, k, v) { await page.fill(key(k), String(v)); }
async function setRange(page, k, lo, hi) { await setBox(page, k + ".0", lo); await setBox(page, k + ".1", hi); }
async function setTick(page, k, on) { await page.setChecked(key(k), on); }
async function setChoice(page, k, v) { await page.selectOption(key(k), String(v)); }
async function tab(page, mode) { await page.click(`.tab[data-mode="${mode}"]`); }

async function startRound(page) {
  await page.click("#startBtn");
  eq(await view(page), "game", "the round started");
}

/* ---------- working out answers from the screen ---------- */

function bgcd(a, b) {
  if (a < 0n) a = -a;
  if (b < 0n) b = -b;
  while (b) [a, b] = [b, a % b];
  return a;
}
function R(n, d) {
  if (d === undefined) d = 1n;
  if (d < 0n) { n = -n; d = -d; }
  const g = bgcd(n, d) || 1n;
  return { n: n / g, d: d / g };
}
// The exact value of a problem such as "3/4 + 5/6" or "84 ÷ 7", worked out by the
// ordinary rules of arithmetic exactly as it is printed on the screen: brackets first,
// then × ÷ and the fraction bar from left to right, then + and −.
function exact(problem) {
  const s = problem.replace(/[\s,]/g, "");
  let i = 0;
  const fail = () => { throw new Error("can't read the problem: " + problem); };
  const number = () => {
    const m = /^\d+(\.\d+)?/.exec(s.slice(i));
    if (!m) fail();
    i += m[0].length;
    const p = m[0].split(".");
    return p.length === 2 ? R(BigInt(p[0] + p[1]), 10n ** BigInt(p[1].length)) : R(BigInt(p[0]));
  };
  const atom = () => {
    if (s[i] !== "(") return number();
    i++;
    const v = sum();
    if (s[i] !== ")") fail();
    i++;
    return v;
  };
  const product = () => {
    let acc = atom();
    while (s[i] === TIMES || s[i] === DIVIDE || s[i] === "/") {
      const op = s[i++];
      const v = atom();
      if (op !== TIMES && v.n === 0n) fail();
      acc = op === TIMES ? R(acc.n * v.n, acc.d * v.d) : R(acc.n * v.d, acc.d * v.n);
    }
    return acc;
  };
  const sum = () => {
    let acc = product();
    while (s[i] === "+" || s[i] === MINUS) {
      const op = s[i++];
      const v = product();
      acc = op === "+" ? R(acc.n * v.d + v.n * acc.d, acc.d * v.d) : R(acc.n * v.d - v.n * acc.d, acc.d * v.d);
    }
    return acc;
  };
  const v = sum();
  if (i !== s.length) fail();
  return v;
}
// A fraction written out as a decimal, or null if it never ends.
function asDecimal(r) {
  for (let p = 0; p <= 12; p++) {
    const scale = 10n ** BigInt(p);
    if ((r.n * scale) % r.d === 0n) {
      let s = String((r.n * scale) / r.d);
      if (p === 0) return s;
      while (s.length <= p) s = "0" + s;
      return s.slice(0, s.length - p) + "." + s.slice(s.length - p);
    }
  }
  return null;
}
const asFraction = (r, times) => (r.d === 1n && !times ? String(r.n) : `${r.n * BigInt(times || 1)}/${r.d * BigInt(times || 1)}`);
// What to type for an arithmetic problem.
function arithAnswer(q, variant) {
  const r = exact(q.text);
  if (!q.slash) return asDecimal(r);
  if (variant === 1) return asFraction(r, 3); // unsimplified
  if (variant === 2 && asDecimal(r) !== null) return asDecimal(r);
  return asFraction(r);
}
// n/d rounded half up to p places, as the digits after "0."
function rounded(n, d, p) {
  const k = (2n * BigInt(n) * 10n ** BigInt(p) + BigInt(d)) / (2n * BigInt(d));
  return String(k).padStart(p, "0");
}
// A fraction that rounds to the decimal shown, such as "0.375".
function fractionFor(dec) {
  const p = dec.length - 2;
  for (let b = 2; b <= 20000; b++) {
    const a = Math.round(Number(dec) * b);
    for (const n of [a - 1, a, a + 1]) if (n >= 1 && n < b && "0." + rounded(n, b, p) === dec) return [n, b];
  }
  throw new Error("no fraction found for " + dec);
}
// The value of an estimation problem such as "487 × 0.62", "(3/4)^5" or a long sum.
function approx(problem) {
  const num = (t) => {
    const m = /^(.*)\^(\d+)$/.exec(t);
    if (m) return Math.pow(num(m[1]), Number(m[2]));
    const f = /^\((\d+)\/(\d+)\)$/.exec(t);
    if (f) return Number(f[1]) / Number(f[2]);
    return Number(t.replace(/,/g, ""));
  };
  const tok = problem.split(" ");
  let acc = num(tok[0]);
  for (let i = 1; i < tok.length; i += 2) {
    const v = num(tok[i + 1]);
    if (tok[i] === "+") acc += v;
    else if (tok[i] === TIMES) acc *= v;
    else if (tok[i] === DIVIDE) acc /= v;
    else throw new Error("can't read the problem: " + problem);
  }
  return acc;
}

// Counts or measures the picture on screen and answers its question. Runs inside the page.
function pictureTruth() {
  const svg = document.querySelector("#qPicture svg");
  const prompt = document.getElementById("qPrompt").textContent;
  const all = Array.from(svg.children);
  let m;
  if (svg.querySelector(".die")) {
    const faces = [];
    all.forEach((k) => {
      if (k.classList.contains("die")) faces.push(0);
      else if (k.classList.contains("pip")) faces[faces.length - 1]++;
    });
    const sum = (list) => list.reduce((a, b) => a + b, 0);
    if ((m = /^How many dice show a (\d)\?$/.exec(prompt))) return { kind: "dice", value: faces.filter((f) => f === Number(m[1])).length, cells: faces.length };
    if (prompt === "What is the sum of all the dice?") return { kind: "dice", value: sum(faces), cells: faces.length };
    if ((m = /^Add up only the dice that show a (\d) or a (\d)\./.exec(prompt))) return { kind: "dice", value: sum(faces.filter((f) => f === Number(m[1]) || f === Number(m[2]))), cells: faces.length };
  }
  if (svg.querySelector(".coin")) {
    const letters = Array.from(svg.querySelectorAll(".coin-letter")).map((t) => t.textContent);
    if (prompt === "How many coins show heads (H)?") return { kind: "coins", value: letters.filter((t) => t === "H").length, cells: letters.length };
  }
  const shapes = Array.from(svg.querySelectorAll('[class^="shape-"]')).map((el) => ({
    c: el.getAttribute("class").slice(6),
    s: el.tagName === "circle" ? "circle" : el.tagName === "rect" ? "square" : "triangle",
  }));
  if (shapes.length) {
    const count = (fn) => ({ kind: "shapes", value: shapes.filter(fn).length, cells: shapes.length });
    if ((m = /^How many (circle|square|triangle)s are in the grid\?$/.exec(prompt))) return count((x) => x.s === m[1]);
    if ((m = /^How many (red|blue|gray) (circle|square|triangle)s are in the grid\?$/.exec(prompt))) return count((x) => x.c === m[1] && x.s === m[2]);
    if ((m = /^How many shapes are not (circle|square|triangle)s\?$/.exec(prompt))) return count((x) => x.s !== m[1]);
    if ((m = /^How many (red|blue|gray) shapes are in the grid\?$/.exec(prompt))) return count((x) => x.c === m[1]);
  }
  const line = svg.querySelector(".pic-path");
  if (line) {
    const pts = line.getAttribute("points").split(" ").map((p) => p.split(",").map(Number));
    let length = 0;
    for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    const bar = /^M([\d.]+) [\d.]+V[\d.]+M([\d.]+) [\d.]+H([\d.]+)M/.exec(svg.querySelector(".pic-bar").getAttribute("d"));
    const label = svg.querySelector(".pic-label").textContent.split(" ");
    m = /in (m|km|cm)\?$/.exec(prompt);
    if (!bar || !m || m[1] !== label[1]) return null;
    return { kind: "path", value: (length / (Number(bar[3]) - Number(bar[2]))) * Number(label[0].replace(/,/g, "")), turns: pts.length - 2 };
  }
  return null;
}

// The true answer of the estimation question on screen: { kind, value }.
async function estimTruth(page, q) {
  if (q.text) return { kind: q.text.includes("^") ? "power" : q.text.includes("+") ? "sum" : q.text.split(" ").length > 3 ? "product3" : "two", value: approx(q.text) };
  const t = await page.evaluate(pictureTruth);
  ok(t, "the picture question could be read: " + q.prompt);
  return t;
}

const short = (x) => (Number.isInteger(x) ? String(x) : String(Number(x.toPrecision(12))));

async function giveRange(page, lo, hi, how) {
  if (how === "keys") {
    // Type the lower bound, press Enter to move to the upper bound, type it, press Enter to submit.
    await page.keyboard.type(short(lo));
    await page.keyboard.press("Enter");
    eq(await page.evaluate(() => document.activeElement.id), "upper", "Enter moved to the upper bound");
    await page.keyboard.type(short(hi));
    await page.keyboard.press("Enter");
  } else {
    await page.fill("#lower", short(lo));
    await page.fill("#upper", short(hi));
    await page.click("#submitBtn2");
  }
}

/* ====================================================================
 * The tests
 * ==================================================================== */

async function main() {
  const server = await start(PORT);
  browser = await chromium.launch();
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

  await test("the page opens with the Zetamac default settings and no errors", async (open) => {
    const page = await open();
    eq(await page.title(), "Mental math practice");
    eq(await view(page), "settings");
    eq(await page.evaluate(() => Array.from(document.querySelectorAll(".tab")).map((t) => t.textContent + ":" + t.getAttribute("aria-selected")).join(", ")),
      "Arithmetic:true, Fractions to decimals:false, Estimation:false");
    const p = await presetState(page);
    eq(p.names.join("|"), "Zetamac default"); eq(p.chosen, "Zetamac default"); eq(p.canDelete, false);
    const vals = await page.evaluate(() => Array.from(document.querySelectorAll("#settingsForm [data-key]")).map((el) => el.dataset.key + "=" + (el.type === "checkbox" ? el.checked : el.value)).join(" "));
    eq(vals, "add=true addA.0=2 addA.1=100 addB.0=2 addB.1=100 sub=true mul=true mulA.0=2 mulA.1=12 mulB.0=2 mulB.1=100 div=true fractions=false decimals=false style=auto qtype=free scoring=10 time=120 count=0 perQ=0");
    eq(await page.evaluate(() => Array.from(document.querySelectorAll("#f-style option")).map((o) => o.textContent).join("|")), "Auto submit|Manual submit");
    eq((await history(page)).note, "No rounds yet for this preset.");
    await page.waitForFunction(() => document.getElementById("offlineNote").textContent.includes("saved for offline use"));
    eq(await page.evaluate(() => document.querySelectorAll("link[rel=icon]").length), 1);
    await shot(page, "01_settings_arith");
  });

  await test("Zetamac round: auto submit, wrong answers wait, the clock ends it, score is kept", async (open) => {
    const page = await open({ clock: true });
    await startRound(page);
    let q = await look(page);
    eq(q.hud.join("|"), "Seconds left: 120"); eq(q.scoreText, "Score: 0"); eq(q.focus, "answer", "the answer box is ready to type in");
    eq(q.suffix, "="); ok(q.single && !q.bounds && !q.submit && !q.options && !q.slash && !q.prefix && !q.hint && !q.last, "a plain Zetamac screen");
    const ops = {};
    for (let i = 0; i < 40; i++) {
      q = await look(page);
      ok(/^\d+ [+\u2212\u00d7\u00f7] \d+$/.test(q.text), "a whole number problem: " + q.text);
      ops[q.text.split(" ")[1]] = true;
      const r = exact(q.text);
      eq(r.d, 1n, "whole answer");
      if (i % 4 === 0) {
        await page.keyboard.type(String(r.n + 1n));
        const same = await look(page);
        eq(same.text, q.text, "a wrong answer does not move on"); eq(same.score, i); eq(same.box, String(r.n + 1n));
        await page.fill("#answer", "");
      }
      if (i === 3) {
        await page.keyboard.type("ab-c ");
        eq((await look(page)).box, "", "only digits can be typed");
      }
      await page.keyboard.type(String(r.n));
      const next = await look(page);
      eq(next.score, i + 1, "the right answer scores"); eq(next.box, "", "the box is emptied"); eq(next.focus, "answer", "the box keeps the cursor");
      ok(next.text !== q.text, "a new problem appears");
    }
    eq(Object.keys(ops).length, 4, "all four operations came up");
    await shot(page, "02_round_arith");
    await page.clock.fastForward(121000);
    let e = await endScreen(page);
    eq(e.score, "Score: 40"); eq(e.detail, "40 correct, 120 seconds"); eq(e.note, "");
    eq(e.rows.length, 41, "40 answers and the one left unanswered"); eq(e.rows[40][1], "not answered"); eq(e.rows[0][3], "1");
    ok(await seen(page, "#againBtn") && await seen(page, "#changeBtn"), "Try again and Change settings");
    await shot(page, "03_end_arith");

    await page.click("#againBtn");
    q = await look(page);
    eq(await view(page), "game"); eq(q.score, 0); eq(q.hud.join("|"), "Seconds left: 120"); eq(q.focus, "answer");
    await page.click("#endBtn");
    e = await endScreen(page);
    eq(e.score, "Score: 0"); ok(/ended early/.test(e.note), "an early end is not added to the history");

    await page.click("#changeBtn");
    eq(await view(page), "settings");
    const h = await history(page);
    eq(h.stats, "Best 40, average 40, 1 round"); eq(h.dots, 1); eq(h.lines, 0); eq(h.caption, "score, 1 round"); ok(h.clear);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("mm1:history:arith:zetamac")));
    eq(saved.length, 1); eq(saved[0].score, 40); eq(saved[0].secs, 120); eq(saved[0].right, 40);
    await shot(page, "04_history_one_round");
  });

  await test("the real clock counts down and ends the round", async (open) => {
    const page = await open();
    await setBox(page, "time", 2);
    await startRound(page);
    eq((await look(page)).hud.join("|"), "Seconds left: 2");
    await page.waitForFunction(() => document.getElementById("hudLeft").textContent === "Seconds left: 1", null, { timeout: 3000 });
    const q = await look(page);
    await page.keyboard.type(String(exact(q.text).n));
    await page.waitForFunction(() => !document.getElementById("endView").hidden, null, { timeout: 4000 });
    const e = await endScreen(page);
    eq(e.score, "Score: 1"); eq(e.detail, "1 correct, 2.0 seconds");
    ok(/not saved as a preset/.test(e.note), "edited settings have no history");
  });

  await test("Esc and the Reset button start the round again with the same settings", async (open) => {
    const page = await open({ clock: true });
    await page.keyboard.press("Escape"); // does nothing on the settings screen
    eq(await view(page), "settings");
    await startRound(page);
    for (let i = 0; i < 3; i++) await page.keyboard.type(String(exact((await look(page)).text).n));
    await page.clock.fastForward(30000);
    let q = await look(page);
    eq(q.score, 3); ok(/^Seconds left: (90|89|88)$/.test(q.hud[0]), "the clock moved: " + q.hud[0]);
    await page.keyboard.press("Escape");
    q = await look(page);
    eq(q.score, 0, "Esc resets the score"); eq(q.hud.join("|"), "Seconds left: 120"); eq(q.focus, "answer"); eq(await view(page), "game");
    await page.keyboard.type(String(exact(q.text).n));
    await page.keyboard.type(String(exact((await look(page)).text).n));
    eq((await look(page)).score, 2);
    await page.click("#resetBtn");
    q = await look(page);
    eq(q.score, 0, "Reset resets the score"); eq(q.hud.join("|"), "Seconds left: 120"); eq(q.focus, "answer", "ready to type after Reset");
    await page.keyboard.type(String(exact(q.text).n));
    eq((await look(page)).score, 1);
    // Typing still reaches the answer box after clicking somewhere else on the page.
    await page.click(".hud");
    await page.keyboard.type(String(exact((await look(page)).text).n));
    eq((await look(page)).score, 2, "typing goes to the answer box");
    // The history is untouched by rounds that were reset.
    eq(await page.evaluate(() => localStorage.getItem("mm1:history:arith:zetamac")), null);
  });

  await test("manual submit: Enter and the Submit button, 1 / \u22121 scoring, a set number of questions", async (open) => {
    const page = await open();
    eq(await page.evaluate(() => document.getElementById("f-scoring").disabled), true, "scoring is greyed out with auto submit");
    await setChoice(page, "style", "manual");
    eq(await page.evaluate(() => document.getElementById("f-scoring").disabled), false);
    await setChoice(page, "scoring", "1-1");
    await setBox(page, "time", 0);
    await setBox(page, "count", 6);
    await startRound(page);
    let q = await look(page);
    eq(q.hud.join("|"), "Question 1 of 6|Time: 0"); ok(q.submit && q.single, "a Submit button is shown");
    await page.keyboard.press("Enter"); // nothing typed: nothing happens
    q = await look(page);
    eq(q.hud[0], "Question 1 of 6"); eq(q.score, 0);
    const plan = [false, false, true, true, true, true]; // wrong, wrong, then four right
    const scores = [-1, -2, -1, 0, 1, 2];
    for (let i = 0; i < 6; i++) {
      q = await look(page);
      const right = exact(q.text).n;
      const typed = String(plan[i] ? right : right + 7n);
      await page.keyboard.type(typed);
      eq((await look(page)).text, q.text, "typing alone does not submit");
      if (i % 2) await page.click("#submitBtn"); else await page.keyboard.press("Enter");
      if (i < 5) {
        const next = await look(page);
        eq(next.score, scores[i]); eq(next.hud[0], `Question ${i + 2} of 6`); eq(next.focus, "answer", "the box keeps the cursor after " + (i % 2 ? "Submit" : "Enter"));
        eq(next.last, plan[i] ? `Previous: ${q.text} = ${right}. Correct.` : `Previous: ${q.text} = ${right}. You answered ${typed}.`);
        if (i === 1) eq(next.scoreText, "Score: \u22122", "a negative score is shown with a minus sign");
      }
    }
    const e = await endScreen(page);
    eq(e.score, "Score: 2"); ok(e.detail.startsWith("4 correct, 2 wrong, "), e.detail);
    eq(e.rows.length, 6); eq(e.rows.map((r) => r[3]).join(","), "\u22121,\u22121,1,1,1,1");
    await page.click("#review summary");
    await shot(page, "05_end_review");
  });

  await test("multiple choice: four different options, one right, by click and by number key", async (open) => {
    const page = await open();
    await setChoice(page, "qtype", "mc");
    eq(await page.evaluate(() => document.getElementById("f-style").disabled), true, "answer style is not used with multiple choice");
    eq(await page.evaluate(() => document.getElementById("f-scoring").disabled), false);
    await setChoice(page, "scoring", "1-1");
    await setBox(page, "time", 0);
    await setBox(page, "count", 12);
    await startRound(page);
    let expected = 0;
    for (let i = 0; i < 12; i++) {
      const q = await look(page);
      ok(q.options && q.options.length === 4, "four options"); eq(new Set(q.options).size, 4, "all different: " + q.options.join(", "));
      ok(!q.single && !q.submit && !q.bounds, "no answer box in multiple choice");
      const right = String(exact(q.text).n);
      const at = q.options.indexOf(right);
      ok(at >= 0 && q.options.lastIndexOf(right) === at, "the right answer is there exactly once");
      const wrongAt = (at + 1) % 4;
      if (i === 0 || i === 5) {
        // Other keys do nothing. In particular Enter and Space must not press the (hidden) Start button again.
        for (const k of ["5", "0", "Enter", "Space", "9"]) await page.keyboard.press(k);
        const same = await look(page);
        eq(same.hud[0], `Question ${i + 1} of 12`, "other keys do nothing"); eq(same.text, q.text, "the question did not change"); eq(same.score, expected);
        ok(!["startBtn", "againBtn"].includes(same.focus), "no hidden button has the cursor");
      }
      if (i % 4 === 0) { await page.click(`#mcRow .opt:nth-child(${at + 1})`); expected++; }
      else if (i % 4 === 1) { await page.keyboard.press(String(at + 1)); expected++; }
      else if (i % 4 === 2) { await page.click(`#mcRow .opt:nth-child(${wrongAt + 1})`); expected--; }
      else { await page.keyboard.press(String(wrongAt + 1)); expected--; }
      if (i < 11) {
        const next = await look(page);
        eq(next.score, expected); eq(next.hud[0], `Question ${i + 2} of 12`);
        ok(next.last.startsWith(`Previous: ${q.text} = ${right}.`), next.last);
      }
      if (i === 1) await shot(page, "06_round_multiple_choice");
    }
    const e = await endScreen(page);
    eq(e.score, "Score: 0"); ok(e.detail.startsWith("6 correct, 6 wrong, "), e.detail);
    // The same after Try again and after Reset.
    for (const btn of ["#againBtn", "#resetBtn"]) {
      await page.click(btn);
      const q = await look(page);
      await page.keyboard.press("Enter"); await page.keyboard.press("Space");
      const same = await look(page);
      eq(same.text, q.text, "Enter and Space do not restart the round after " + btn); eq(same.hud[0], "Question 1 of 12");
      await page.keyboard.press(String(q.options.indexOf(String(exact(q.text).n)) + 1));
      eq((await look(page)).score, 1);
    }
  });

  await test("fractions and decimals: typed answers, unsimplified fractions, the / button", async (open) => {
    const page = await open();
    await setTick(page, "fractions", true);
    await setTick(page, "decimals", true);
    await setBox(page, "time", 0);
    await setBox(page, "count", 150);
    await startRound(page);
    const kinds = { whole: 0, fraction: 0, decimal: 0 };
    for (let i = 0; i < 150; i++) {
      const q = await look(page);
      const isFrac = /\d\/\d/.test(q.text);
      const r = exact(q.text);
      eq(q.slash, isFrac, "a / can be typed for fraction problems only: " + q.text);
      eq(q.hint, isFrac ? "Fractions are typed like 7/4." : "");
      ok(r.n > 0n, "never a negative answer: " + q.text);
      kinds[isFrac ? "fraction" : q.text.includes(".") || r.d !== 1n ? "decimal" : "whole"]++;
      const typed = arithAnswer(q, i % 3);
      ok(typed !== null, "the answer can be typed: " + q.text);
      if (!isFrac && i % 5 === 0) {
        await page.keyboard.type("/");
        eq((await look(page)).box, "", "a / can't be typed into a whole number or decimal problem");
      }
      ok(!q.slashSeen, "with a mouse and keyboard there is no on-screen / button");
      if (isFrac && kinds.fraction === 2) await shot(page, "07_round_fraction_problem");
      if (q.text.includes("(") && !kinds.bracketShot) { kinds.bracketShot = true; await shot(page, "07_round_fraction_divides"); }
      await page.keyboard.type(typed);
      if (i < 149) {
        const next = await look(page);
        eq(next.score, i + 1, `"${typed}" is accepted for ${q.text}`); eq(next.box, "");
      }
    }
    ok(kinds.fraction >= 10 && kinds.decimal >= 10 && kinds.whole >= 60, "a mix of problems: " + JSON.stringify(kinds));
    const e = await endScreen(page);
    ok(/^Time: [\d.]+ seconds$/.test(e.score), "with a set number of questions and no clock, the time is the result: " + e.score);
    eq(e.detail, "150 correct");
  });

  await test("fractions to decimals: the 0. is printed, answers are rounded, wrong digits wait", async (open) => {
    const page = await open({ clock: true });
    await tab(page, "conv");
    const p = await presetState(page);
    eq(p.chosen, "4 places, denominators to 99");
    const vals = await page.evaluate(() => Array.from(document.querySelectorAll("#settingsForm [data-key]")).map((el) => el.dataset.key + "=" + (el.type === "checkbox" ? el.checked : el.value)).join(" "));
    eq(vals, "f2d=true d2f=false num.0=1 num.1=10 den.0=2 den.1=99 places=4 style=auto qtype=free scoring=10 time=120 count=0 perQ=0");
    eq(await page.evaluate(() => Array.from(document.querySelectorAll("#f-places option")).map((o) => o.textContent).join("")), "12345");
    await shot(page, "08_settings_conv");
    await startRound(page);
    for (let i = 0; i < 30; i++) {
      const q = await look(page);
      const m = /^(\d+)\/(\d+)$/.exec(q.text);
      ok(m, "a fraction: " + q.text);
      const n = Number(m[1]), d = Number(m[2]);
      ok(n >= 1 && n <= 10 && d >= 2 && d <= 99 && n < d, "inside the ranges, numerator below denominator: " + q.text);
      eq(q.prefix, "0.", "0. is printed in front of the box"); eq(q.hint, "Rounded to 4 decimal places."); ok(!q.slash);
      const digits = rounded(n, d, 4);
      if (i % 3 === 0) {
        const off = String((Number(digits) + 1) % 10000).padStart(4, "0");
        await page.keyboard.type(off);
        eq((await look(page)).text, q.text, "wrong digits do not move on");
        await page.fill("#answer", "");
      }
      if (i % 3 === 1) await page.keyboard.type("0." + digits); // typing the whole decimal works too
      else await page.keyboard.type(digits);
      eq((await look(page)).score, i + 1, `${q.text} = 0.${digits}`);
      if (i === 2) await shot(page, "09_round_conv");
    }
    await page.clock.fastForward(125000);
    const e = await endScreen(page);
    eq(e.score, "Score: 30"); ok(/^0\.\d{4}$/.test(e.rows[0][1]) && /^0\.\d{4}$/.test(e.rows[0][2]), "the review shows full decimals: " + e.rows[0].join(" | "));
    await page.click("#changeBtn");
    eq((await history(page)).stats, "Best 30, average 30, 1 round");

    // 2/3 at four places is 0.6667 (rounded), not 0.6666.
    await setRange(page, "num", 2, 2); await setRange(page, "den", 3, 3);
    await startRound(page);
    eq((await look(page)).text, "2/3");
    eq(await text(page, "#qText"), "2 / 3", "shown as 2 / 3");
    await page.keyboard.type("6666");
    eq((await look(page)).score, 0, "0.6666 is not accepted for 2/3");
    await page.fill("#answer", "");
    await page.keyboard.type("6667");
    eq((await look(page)).score, 1, "0.6667 is accepted for 2/3");
    await page.click("#endBtn"); await page.click("#changeBtn");

    // 1/4 at four places is 0.2500. Auto submit waits for all four digits, so the zeros
    // can't spill into the next question. With manual submit, 25 is enough.
    await setRange(page, "num", 1, 1); await setRange(page, "den", 4, 4);
    await startRound(page);
    eq((await look(page)).text, "1/4");
    await page.keyboard.type("25");
    eq((await look(page)).score, 0, "0.25 does not move on, the question asks for four places");
    await page.keyboard.type("00");
    let after = await look(page);
    eq(after.score, 1, "0.2500 moves on"); eq(after.box, "", "nothing spilled into the next box");
    await page.keyboard.type("0.2500");
    eq((await look(page)).score, 2, "typing the 0. as well is fine");
    await page.click("#endBtn"); await page.click("#changeBtn");
    await setChoice(page, "style", "manual"); await setBox(page, "time", 0); await setBox(page, "count", 2);
    await startRound(page);
    await page.keyboard.type("25"); await page.keyboard.press("Enter");
    after = await look(page);
    eq(after.score, 1, "0.25 is accepted with manual submit"); eq(after.last, "Previous: 1/4 = 0.2500. Correct.");
    await page.keyboard.type("24"); await page.keyboard.press("Enter");
    eq((await endScreen(page)).rows[1].join("|"), "1/4 =|0.24|0.2500|0");
    await page.click("#changeBtn");
    await setChoice(page, "style", "auto"); await setBox(page, "time", 120); await setBox(page, "count", 0);
    await setRange(page, "num", 2, 2); await setRange(page, "den", 3, 3);

    // Every number of decimal places.
    const want = { 1: "7", 2: "67", 3: "667", 4: "6667", 5: "66667" };
    for (const places of [1, 2, 3, 5]) {
      await setChoice(page, "places", places);
      await startRound(page);
      eq((await look(page)).hint, `Rounded to ${places} decimal ${places === 1 ? "place" : "places"}.`);
      await page.keyboard.type(want[places]);
      eq((await look(page)).score, 1, `2/3 at ${places} places`);
      await page.click("#endBtn"); await page.click("#changeBtn");
    }
  });

  await test("decimals to fractions: 6/16 counts for 0.375, and so does any fraction that rounds to it", async (open) => {
    const page = await open();
    await tab(page, "conv");
    await setTick(page, "d2f", true); await setTick(page, "f2d", false);
    await setRange(page, "num", 3, 3); await setRange(page, "den", 8, 8);
    await setChoice(page, "places", 3);
    await setBox(page, "time", 0);
    await startRound(page);
    let q = await look(page);
    eq(q.text, "0.375"); eq(q.prefix, "", "no 0. in front when the answer is a fraction"); ok(q.slash, "a / can be typed");
    eq(q.hint, "Answer with a fraction, such as 3/8.");
    const tries = [["3/7", false], ["6/16", true], ["3/8", true], ["8/3", false], ["375/1000", true], ["3/", false], ["0.375", false], ["9/24", true]];
    let score = 0;
    for (const [typed, good] of tries) {
      await page.fill("#answer", "");
      await page.keyboard.type(typed);
      if (good) score++;
      eq((await look(page)).score, score, `${typed} ${good ? "is" : "is not"} accepted for 0.375`);
    }
    await page.click("#endBtn"); await page.click("#changeBtn");

    // Manual submit: a wrong fraction is marked wrong and the answer is shown.
    await setChoice(page, "style", "manual");
    await setBox(page, "count", 2);
    await startRound(page);
    await page.keyboard.type("8/3"); await page.keyboard.press("Enter");
    q = await look(page);
    eq(q.score, 0); eq(q.last, "Previous: 0.375 = 3/8. You answered 8/3.");
    await page.keyboard.type("6/16"); await page.keyboard.press("Enter");
    const e = await endScreen(page);
    eq(e.score, "Score: 1"); eq(e.rows[1].join("|"), "0.375 =|6/16|3/8|1");

    // Both directions with the default ranges, answered from what is on screen.
    await page.click("#changeBtn");
    await setTick(page, "f2d", true);
    await setRange(page, "num", 1, 10); await setRange(page, "den", 1, 99); // a lowest denominator of 1 is allowed, it is just never used
    await setChoice(page, "places", 4); await setChoice(page, "style", "auto"); await setBox(page, "count", 60);
    await startRound(page);
    const dirs = { f2d: 0, d2f: 0 };
    for (let i = 0; i < 60; i++) {
      q = await look(page);
      if (q.prefix) {
        dirs.f2d++;
        const m = /^(\d+)\/(\d+)$/.exec(q.text);
        await page.keyboard.type(rounded(Number(m[1]), Number(m[2]), 4));
      } else {
        dirs.d2f++;
        ok(/^0\.\d{4}$/.test(q.text), "a decimal with four places: " + q.text);
        const f = fractionFor(q.text);
        await page.keyboard.type(i % 2 ? `${f[0]}/${f[1]}` : `${f[0] * 2}/${f[1] * 2}`);
      }
      if (i < 59) eq((await look(page)).score, i + 1, "accepted: " + q.text);
    }
    ok(dirs.f2d >= 15 && dirs.d2f >= 15, "both directions came up: " + JSON.stringify(dirs));
    eq((await endScreen(page)).detail, "60 correct");
  });

  await test("conversions in multiple choice: one option is right and all four differ", async (open) => {
    const page = await open();
    await tab(page, "conv");
    await setTick(page, "d2f", true);
    await setChoice(page, "qtype", "mc");
    await setBox(page, "time", 0); await setBox(page, "count", 40);
    await startRound(page);
    for (let i = 0; i < 40; i++) {
      const q = await look(page);
      eq(q.options.length, 4); eq(new Set(q.options).size, 4, "all different: " + q.options.join(", "));
      let at;
      if (/\//.test(q.text)) {
        const m = /^(\d+)\/(\d+)$/.exec(q.text);
        const right = "0." + rounded(Number(m[1]), Number(m[2]), 4);
        q.options.forEach((o) => ok(/^0\.\d{4}$/.test(o), "a four place decimal: " + o));
        at = q.options.indexOf(right);
        ok(at >= 0, `${right} is offered for ${q.text}`);
      } else {
        const fits = q.options.map((o) => { const p = o.split("/"); return "0." + rounded(Number(p[0]), Number(p[1]), 4) === q.text; });
        eq(fits.filter(Boolean).length, 1, `exactly one option equals ${q.text}: ${q.options.join(", ")}`);
        at = fits.indexOf(true);
      }
      await page.click(`#mcRow .opt:nth-child(${at + 1})`);
      if (i < 39) eq((await look(page)).score, i + 1);
    }
    ok((await endScreen(page)).detail.startsWith("40 correct, 0 wrong"));
  });

  await test("estimation, default preset: 18 questions, 60 seconds each, interval scoring", async (open) => {
    const page = await open({ clock: true });
    await tab(page, "estim");
    const p = await presetState(page);
    eq(p.chosen, "Intervals, 18 questions"); eq(p.names.join("|"), "Intervals, 18 questions");
    const vals = await page.evaluate(() => Array.from(document.querySelectorAll("#settingsForm [data-key]")).filter((el) => el.getClientRects().length).map((el) => el.dataset.key + "=" + (el.type === "checkbox" ? el.checked : el.value)).join(" "));
    eq(vals, "muldiv=true muldivDigits.0=2 muldivDigits.1=5 large=true largeDigits.0=6 largeDigits.1=12 power=true powerExp.0=2 powerExp.1=12 visual=true visualGrid.0=6 visualGrid.1=12 path=true pathTurns.0=3 pathTurns.1=10 pathScale.0=2 pathScale.1=100 style=manual qtype=free freeScoring=interval time=0 count=18 perQ=60");
    await shot(page, "10_settings_estim");
    await startRound(page);
    let q = await look(page);
    eq(q.hud.join("|"), "Question 1 of 18|Seconds left on this question: 60"); eq(q.scoreText, "Score: 0.00");
    ok(q.bounds && q.submit && !q.single, "a lower and an upper bound box"); eq(q.focus, "lower");
    eq(q.hint, "A range that holds the answer scores lower bound \u00f7 upper bound.");
    let expected = 0;
    for (let i = 0; i < 18; i++) {
      q = await look(page);
      const t = await estimTruth(page, q);
      eq(q.hud[0], `Question ${i + 1} of 18`);
      if (q.text) eq(q.suffix, "\u2248");
      if (i === 4) {
        // Let this one run out of time: it scores 0 and the round moves on.
        await page.clock.fastForward(60500);
        const next = await look(page);
        eq(next.hud[0], "Question 6 of 18"); ok(/Out of time\.$/.test(next.last), next.last);
        continue;
      }
      if (i === 7) {
        // A range that misses.
        await giveRange(page, t.value * 1.2, t.value * 2);
        ok(/missed\.$/.test((await look(page)).last), "a miss is reported");
        continue;
      }
      if (i === 9) {
        // Bounds the wrong way round are not accepted, and nothing is scored.
        await page.fill("#lower", short(t.value * 2)); await page.fill("#upper", short(t.value));
        await page.click("#submitBtn2");
        eq((await look(page)).hud[0], "Question 10 of 18", "a lower bound above the upper bound is not submitted");
        await page.fill("#upper", ""); await page.fill("#lower", "");
      }
      await giveRange(page, t.value * 0.9, t.value * 1.1, i % 2 ? "keys" : "click");
      expected += 9 / 11;
      if (i < 17) {
        const next = await look(page);
        near(next.score, expected, 0.011, "running score after " + (q.text || q.prompt));
        eq(next.focus, "lower", "the cursor is back in the lower bound");
      }
    }
    const e = await endScreen(page);
    eq(e.score, `Score: ${expected.toFixed(2)} out of 18`);
    ok(e.detail.startsWith("16 of 18 ranges held the answer, 1 out of time, "), e.detail);
    eq(e.rows.length, 18); eq(e.rows[4][1], "out of time"); eq(e.rows[7][3], "0.00"); eq(e.rows[0][3], "0.82");
    await shot(page, "11_end_estim");
    await page.click("#changeBtn");
    const h = await history(page);
    eq(h.stats, `Best ${expected.toFixed(2)}, average ${expected.toFixed(2)}, 1 round`);
  });

  await test("estimation: every kind of question and picture has the answer the screen shows", async (open) => {
    const page = await open({ context: { viewport: { width: 1100, height: 1000 } } });
    await tab(page, "estim");
    await setBox(page, "count", 140); await setBox(page, "perQ", 0);
    await startRound(page);
    const kinds = {};
    let expected = 0;
    for (let i = 0; i < 140; i++) {
      const q = await look(page);
      const t = await estimTruth(page, q);
      ok(t.value > 0 && isFinite(t.value), "a positive answer");
      if (!kinds[t.kind]) { kinds[t.kind] = 0; await shot(page, "12_estim_" + t.kind); }
      kinds[t.kind]++;
      const whole = ["dice", "coins", "shapes", "sum", "product3"].includes(t.kind) || (t.kind === "two" && Number.isInteger(t.value));
      if (whole) {
        // An exact count, given as a range of one number, must score exactly 1.
        await giveRange(page, t.value, t.value);
        expected += 1;
      } else {
        await giveRange(page, t.value * 0.999, t.value * 1.001);
        expected += 0.999 / 1.001;
      }
      if (i < 139) {
        const next = await look(page);
        near(next.score, expected, 0.011, `the answer on screen matched for: ${q.text || q.prompt}`);
        if (whole && q.text) ok(next.last.startsWith(`Previous: ${q.text} \u2248 ${t.value.toLocaleString("en-US")}.`), next.last);
      }
    }
    ["two", "product3", "sum", "power", "dice", "coins", "shapes", "path"].forEach((k) => ok(kinds[k] >= 1, "saw a question of kind " + k + ": " + JSON.stringify(kinds)));
    const e = await endScreen(page);
    eq(e.score, `Score: ${expected.toFixed(2)} out of 140`);
    ok(/not saved as a preset/.test(e.note));
  });

  await test("estimation: closeness scoring, auto submit with a tolerance, and multiple choice", async (open) => {
    const page = await open();
    await tab(page, "estim");
    // Closeness: exact scores 1, 10% off scores 0.5 with a 20% cutoff, 30% off scores 0.
    await setChoice(page, "freeScoring", "close");
    ok(await seen(page, "#cutRow") && !(await seen(page, "#tolRow")), "the cutoff box appears for closeness scoring");
    eq(await value(page, "#f-cutoff"), "20");
    await setBox(page, "count", 9); await setBox(page, "perQ", 0);
    await startRound(page);
    let expected = 0;
    for (let i = 0; i < 9; i++) {
      const q = await look(page);
      ok(q.single && q.submit && !q.bounds, "one answer box and a Submit button");
      eq(q.hint, "An exact answer scores 1. An answer 20% off or more scores 0.");
      const t = await estimTruth(page, q);
      const factor = [1, 1.1, 1.3, 0.95, 0.8, 1, 0.9, 1.05, 3][i];
      const gain = Math.max(0, 1 - Math.abs(factor - 1) / 0.2);
      if (i === 0) { await page.keyboard.press("Enter"); eq((await look(page)).hud[0], "Question 1 of 9", "an empty box is not submitted"); }
      await page.keyboard.type(short(t.value * factor));
      await page.keyboard.press("Enter");
      expected += gain;
      if (i < 8) near((await look(page)).score, expected, 0.011, `factor ${factor} on ${q.text || q.prompt}`);
    }
    let e = await endScreen(page);
    eq(e.score, `Score: ${expected.toFixed(2)} out of 9`); ok(e.detail.startsWith("9 answers, "), e.detail);
    await page.click("#changeBtn");

    // Auto submit: anything within the tolerance moves on at once.
    await setChoice(page, "style", "auto");
    ok(await seen(page, "#tolRow") && !(await seen(page, "#cutRow")) && !(await seen(page, "#f-freeScoring")), "the tolerance box appears for auto submit");
    eq(await value(page, "#f-tolerance"), "5");
    await setBox(page, "tolerance", 2.5);
    await setBox(page, "count", 25);
    await startRound(page);
    for (let i = 0; i < 25; i++) {
      const q = await look(page);
      eq(q.hint, "Any answer within 2.5% counts."); ok(q.single && !q.submit, "no Submit button with auto submit");
      const t = await estimTruth(page, q);
      await page.fill("#answer", short(t.value * 1.03));
      eq((await look(page)).hud[0], `Question ${i + 1} of 25`, "3% off is outside a 2.5% tolerance");
      await page.fill("#answer", short(t.value * 0.97));
      eq((await look(page)).hud[0], `Question ${i + 1} of 25`);
      await page.fill("#answer", short(t.value * (i % 2 ? 1.02 : 0.98)));
      if (i < 24) {
        const next = await look(page);
        eq(next.score, i + 1, "2% off is inside"); ok(next.last.startsWith("Previous"), "the exact answer is shown afterwards: " + next.last);
      }
    }
    e = await endScreen(page);
    ok(/^Time: /.test(e.score)); eq(e.detail, "25 correct");
    await page.click("#changeBtn");

    // Multiple choice: the right option is the one closest to the true answer.
    await setChoice(page, "qtype", "mc");
    ok(await seen(page, "#f-scoring") && !(await seen(page, "#tolRow")), "1 / 0 or 1 / -1 scoring for multiple choice");
    await setBox(page, "count", 40);
    await startRound(page);
    for (let i = 0; i < 40; i++) {
      const q = await look(page);
      eq(q.hint, "Pick the closest answer."); eq(q.options.length, 4); eq(new Set(q.options).size, 4);
      const t = await estimTruth(page, q);
      const gaps = q.options.map((o) => Math.abs(Number(o.replace(/,/g, "")) - t.value));
      const at = gaps.indexOf(Math.min.apply(null, gaps));
      eq(gaps.filter((g) => g === gaps[at]).length, 1, "one option is closest");
      if (i % 2) await page.keyboard.press(String(at + 1)); else await page.click(`#mcRow .opt:nth-child(${at + 1})`);
      if (i < 39) eq((await look(page)).score, i + 1, `the closest option is the right one for ${q.text || q.prompt}: ${q.options.join(" | ")}`);
      if (i === 0) await shot(page, "13_estim_multiple_choice");
    }
    ok((await endScreen(page)).detail.startsWith("40 correct, 0 wrong"));
  });

  await test("timer per question: time out, a right answer left in the box still counts", async (open) => {
    const page = await open({ clock: true });
    await setChoice(page, "style", "manual"); await setChoice(page, "scoring", "1-1");
    await setBox(page, "time", 0); await setBox(page, "count", 4); await setBox(page, "perQ", 5);
    await startRound(page);
    let q = await look(page);
    eq(q.hud.join("|"), "Question 1 of 4|Seconds left on this question: 5");
    await page.clock.fastForward(5100);
    let next = await look(page);
    eq(next.hud[0], "Question 2 of 4"); eq(next.score, 0); eq(next.last, `Previous: ${q.text} = ${exact(q.text).n}. Out of time.`);
    ok(/^Seconds left on this question: [45]$/.test(next.hud[1]), "a fresh timer: " + next.hud[1]);
    // A right answer typed but not submitted is counted when the timer runs out.
    q = next;
    await page.keyboard.type(String(exact(q.text).n));
    await page.clock.fastForward(5100);
    next = await look(page);
    eq(next.score, 1); eq(next.box, "", "the box is emptied for the next question"); ok(/Correct\.$/.test(next.last), next.last);
    // A wrong answer left in the box is not punished, even with 1 / -1 scoring.
    q = next;
    await page.keyboard.type(String(exact(q.text).n + 1n));
    await page.clock.fastForward(5100);
    next = await look(page);
    eq(next.score, 1); ok(/Out of time\.$/.test(next.last), next.last);
    await page.clock.fastForward(5100);
    const e = await endScreen(page);
    eq(e.score, "Score: 1"); ok(e.detail.startsWith("1 correct, 0 wrong, 3 out of time, "), e.detail);
    await page.click("#changeBtn");

    // A round clock and a question clock together.
    await setChoice(page, "style", "auto"); await setBox(page, "time", 12); await setBox(page, "count", 0);
    await startRound(page);
    eq((await look(page)).hud.join("|"), "Seconds left: 12|This question: 5");
    await page.clock.fastForward(5100);
    await page.clock.fastForward(5100);
    q = await look(page);
    ok(/^Seconds left: [12]$/.test(q.hud[0]), q.hud[0]);
    await page.clock.fastForward(2500);
    const e2 = await endScreen(page);
    eq(e2.detail, "0 correct, 2 out of time, 12.0 seconds");
  });

  await test("limits: no time limit and no question count runs until End", async (open) => {
    const page = await open({ clock: true });
    await setBox(page, "time", 0);
    await page.click("#savePresetBtn");
    await page.fill("#presetName", "Endless");
    await page.click("#saveOk");
    eq((await presetState(page)).chosen, "Endless");
    await startRound(page);
    eq((await look(page)).hud.join("|"), "Time: 0");
    for (let i = 0; i < 5; i++) await page.keyboard.type(String(exact((await look(page)).text).n));
    await page.clock.fastForward(3600000); // an hour later it is still running
    const q = await look(page);
    eq(await view(page), "game"); ok(/^Time: 36\d\d$/.test(q.hud[0]), q.hud[0]); eq(q.score, 5);
    await page.click("#endBtn");
    const e = await endScreen(page);
    eq(e.score, "Score: 5"); eq(e.note, "", "a round with no limits counts when it is ended");
    await page.click("#changeBtn");
    eq((await history(page)).stats, "Best 5, average 5, 1 round");
    // Ending it with nothing answered does not count.
    await startRound(page);
    await page.click("#endBtn");
    ok(/No questions were answered/.test((await endScreen(page)).note));
    await page.click("#changeBtn");
    eq((await history(page)).stats, "Best 5, average 5, 1 round");
  });

  await test("a set number of questions with auto submit keeps the time taken as the result", async (open) => {
    const page = await open({ clock: true });
    await setBox(page, "time", 0); await setBox(page, "count", 5);
    await page.click("#savePresetBtn"); await page.fill("#presetName", "Five quick"); await page.keyboard.press("Enter");
    eq((await presetState(page)).chosen, "Five quick");
    for (const wait of [3000, 1000]) {
      await startRound(page);
      for (let i = 0; i < 5; i++) {
        eq((await look(page)).hud[0], `Question ${i + 1} of 5`);
        await page.clock.fastForward(wait);
        await page.keyboard.type(String(exact((await look(page)).text).n));
      }
      const e = await endScreen(page);
      ok(/^Time: (15|5)\.\d seconds$/.test(e.score), e.score); eq(e.detail, "5 correct");
      await page.click("#changeBtn");
    }
    const h = await history(page);
    ok(/^Best 5\.\d s, average 10\.\d s, 2 rounds$/.test(h.stats), h.stats);
    eq(h.caption, "seconds (lower is better), 2 rounds"); eq(h.dots, 2); eq(h.lines, 1);
  });

  await test("invalid settings get a box and a short note, and the round does not start", async (open) => {
    const page = await open();
    const fields = async () => (await errorsShown(page)).map((e) => e.field).join(",");
    for (const k of ["add", "sub", "mul", "div"]) await setTick(page, k, false);
    await page.click("#startBtn");
    eq(await view(page), "settings", "the round did not start");
    let errs = await errorsShown(page);
    eq(errs.length, 1); eq(errs[0].field, "ops"); eq(errs[0].message, "Tick at least one operation.");
    const outline = () => page.evaluate(() => { const c = getComputedStyle(document.querySelector("#settingsForm .invalid")); return c.outlineStyle + " " + c.outlineColor + " / " + getComputedStyle(document.querySelector(".errmsg.field")).color; });
    eq(await outline(), "solid rgb(34, 34, 34) / rgb(34, 34, 34)", "a dark box in light mode");
    await shot(page, "14_invalid_light");
    await page.click("#darkBtn");
    eq(await outline(), "solid rgb(255, 255, 255) / rgb(255, 255, 255)", "a white box in dark mode");
    await shot(page, "15_invalid_dark");
    await page.click("#darkBtn");

    await setTick(page, "add", true);
    eq(await fields(), "", "the box goes away when a setting is changed");
    await setRange(page, "addA", 100, 2);
    await setBox(page, "addB.0", "");
    await setBox(page, "time", "abc");
    await setBox(page, "count", "1.5");
    await setBox(page, "perQ", "-3");
    await page.click("#startBtn");
    errs = await errorsShown(page);
    eq(errs.map((e) => e.field).join(","), "addA,addB,time,count,perQ");
    eq(errs.map((e) => e.message).join(" | "), "The first number can't be larger than the second. | Enter two whole numbers. | Enter a whole number from 0 to 86,400. | Enter a whole number from 0 to 10,000. | Enter a whole number from 0 to 3,600.");
    eq(await page.evaluate(() => document.activeElement.dataset.key), "addA.0", "the cursor goes to the first problem");
    await page.click("#savePresetBtn");
    ok(!(await seen(page, "#saveRow")), "invalid settings can't be saved as a preset");
    eq(await fields(), "addA,addB,time,count,perQ");
    await setRange(page, "addA", 2, 100); await setBox(page, "addB.0", 2);
    await setBox(page, "time", 86401);
    await setBox(page, "count", 0); await setBox(page, "perQ", 0);
    await page.keyboard.press("Enter"); // Enter in a settings box presses Start
    eq(await fields(), "time");
    await setBox(page, "time", 86400);
    await setTick(page, "div", true); await setRange(page, "mulA", 0, 0);
    await page.click("#startBtn");
    errs = await errorsShown(page);
    eq(errs.map((e) => e.field + ": " + e.message).join(), "mulA: Division needs this range to go above 0.");
    await setRange(page, "mulA", 0, 3);
    await startRound(page);
    for (let i = 0; i < 40; i++) {
      const q = await look(page);
      ok(!new RegExp(`${DIVIDE} 0$`).test(q.text), "never divides by zero: " + q.text);
      await page.keyboard.type(String(exact(q.text).n));
    }
    eq((await look(page)).score, 40);
    await page.click("#endBtn"); await page.click("#changeBtn");

    // Fractions to decimals.
    await tab(page, "conv");
    await setTick(page, "f2d", false);
    await setRange(page, "num", 5, 10); await setRange(page, "den", 2, 4);
    await page.click("#startBtn");
    errs = await errorsShown(page);
    eq(errs.map((e) => e.field).join(","), "dirs,den");
    eq(errs[1].message, "No fraction fits. The numerator has to be smaller than the denominator.");
    await setTick(page, "f2d", true);
    await setRange(page, "num", 1, 1); await setRange(page, "den", 50, 99); await setChoice(page, "places", 1);
    await page.click("#startBtn");
    eq((await errorsShown(page)).map((e) => e.message).join(), "Every fraction in these ranges rounds to 0 or 1 at this many decimal places.");
    await setRange(page, "num", 0, 5);
    await page.click("#startBtn");
    eq((await errorsShown(page)).map((e) => e.field + ": " + e.message).join(), "num: Use whole numbers from 1 to 9,999.");
    await setRange(page, "num", 1, 1); await setChoice(page, "places", 2);
    await startRound(page);
    await page.click("#endBtn"); await page.click("#changeBtn");

    // Estimation.
    await tab(page, "estim");
    for (const k of ["muldiv", "large", "power", "visual", "path"]) await setTick(page, k, false);
    await setChoice(page, "style", "auto"); await setBox(page, "tolerance", 0);
    await page.click("#startBtn");
    errs = await errorsShown(page);
    eq(errs.map((e) => e.field + ": " + e.message).join(" | "), "types: Tick at least one question type. | tolerance: Enter a tolerance above 0, up to 50.");
    await setTick(page, "visual", true); await setRange(page, "visualGrid", 1, 30);
    await setTick(page, "path", true); await setRange(page, "pathTurns", 5, 2);
    await setBox(page, "tolerance", "5%");
    await page.click("#startBtn");
    eq(await fields(), "visualGrid,pathTurns,tolerance");
    await setRange(page, "visualGrid", 2, 20); await setRange(page, "pathTurns", 1, 20); await setRange(page, "pathScale", 1, 100000);
    await setBox(page, "tolerance", "7.5");
    await startRound(page);
    eq((await look(page)).hint, "Any answer within 7.5% counts.");
  });

  await test("presets: save, switch, separate histories, reload, clear, delete", async (open) => {
    const page = await open({ clock: true });
    const playRound = async (answers) => {
      await startRound(page);
      for (let i = 0; i < answers; i++) await page.keyboard.type(String(exact((await look(page)).text).n));
      await page.clock.fastForward(31000);
      await endScreen(page);
      await page.click("#changeBtn");
    };
    await setBox(page, "time", 60);
    let p = await presetState(page);
    eq(p.chosen, "Custom (not saved)"); eq(p.names.join("|"), "Zetamac default|Custom (not saved)"); eq(p.canDelete, false);
    ok(/not saved as a preset/.test((await history(page)).note));
    await setBox(page, "time", 120);
    p = await presetState(page);
    eq(p.chosen, "Zetamac default", "matching a preset again selects it"); eq(p.names.join("|"), "Zetamac default");

    await setBox(page, "time", 30); await setTick(page, "div", false);
    await page.click("#savePresetBtn");
    ok(await seen(page, "#saveRow")); eq(await page.evaluate(() => document.activeElement.id), "presetName");
    await page.click("#saveOk");
    eq(await text(page, "#presetMsg"), "Type a name for the preset.");
    await page.fill("#presetName", "zetamac default"); await page.click("#saveOk");
    eq(await text(page, "#presetMsg"), "A preset with this name already exists.");
    await page.fill("#presetName", "x".repeat(60));
    eq((await value(page, "#presetName")).length, 40, "names stop at 40 characters");
    await page.fill("#presetName", "  Half   minute <b>&</b> ");
    await page.keyboard.press("Enter"); // Enter saves the preset and does not start a round
    eq(await view(page), "settings");
    p = await presetState(page);
    eq(p.names.join("|"), "Zetamac default|Half minute <b>&</b>"); eq(p.chosen, "Half minute <b>&</b>"); eq(p.canDelete, true);
    ok(!(await seen(page, "#saveRow")));
    eq((await history(page)).note, "No rounds yet for this preset.");
    await shot(page, "16_preset_saved");

    await playRound(2);
    eq((await history(page)).stats, "Best 2, average 2, 1 round");
    await page.selectOption("#preset", { label: "Zetamac default" });
    eq(await value(page, key("time")), "120"); eq(await page.isChecked(key("div")), true);
    eq((await history(page)).note, "No rounds yet for this preset.", "each preset has its own history");
    await page.selectOption("#preset", { label: "Half minute <b>&</b>" });
    eq(await value(page, key("time")), "30"); eq(await page.isChecked(key("div")), false);
    await playRound(5);
    await playRound(0);
    let h = await history(page);
    eq(h.stats, "Best 5, average 2.3, 3 rounds"); eq(h.dots, 3); eq(h.lines, 1); eq(h.caption, "score, 3 rounds");
    await shot(page, "17_history_plot");

    // Presets belong to one tab.
    await tab(page, "conv");
    eq((await presetState(page)).names.join("|"), "4 places, denominators to 99");
    await tab(page, "arith");
    eq((await presetState(page)).chosen, "Half minute <b>&</b>");

    await page.reload();
    p = await presetState(page);
    eq(p.chosen, "Half minute <b>&</b>", "still selected after a reload"); eq(await value(page, key("time")), "30");
    eq((await history(page)).stats, "Best 5, average 2.3, 3 rounds");

    // A second preset, to check that deleting one leaves the other alone.
    await setTick(page, "mul", false);
    await page.click("#savePresetBtn"); await page.fill("#presetName", "Adding only"); await page.click("#saveCancel");
    ok(!(await seen(page, "#saveRow")), "Cancel closes the name box");
    eq((await presetState(page)).names.length, 3, "nothing was saved");
    await page.click("#savePresetBtn"); await page.fill("#presetName", "Adding only"); await page.click("#saveOk");
    await playRound(7);
    eq((await history(page)).stats, "Best 7, average 7, 1 round");

    await page.click("#clearHistBtn");
    eq(await text(page, "#clearHistBtn"), "Press again to clear");
    eq((await history(page)).stats, "Best 7, average 7, 1 round", "one press does not clear");
    await page.click("#clearHistBtn");
    eq((await history(page)).note, "No rounds yet for this preset.");

    await page.selectOption("#preset", { label: "Half minute <b>&</b>" });
    const id = await value(page, "#preset");
    await page.click("#delPresetBtn");
    eq(await text(page, "#delPresetBtn"), "Press again to delete it and its history");
    eq((await presetState(page)).names.length, 3, "one press does not delete");
    await page.click("#delPresetBtn");
    p = await presetState(page);
    eq(p.names.join("|"), "Zetamac default|Adding only"); eq(p.chosen, "Zetamac default"); eq(p.canDelete, false);
    eq(await page.evaluate((k) => localStorage.getItem(k), "mm1:history:arith:" + id), null, "its history is gone too");
    await page.reload();
    eq((await presetState(page)).names.join("|"), "Zetamac default|Adding only");
  });

  await test("dark mode is dark gray, and it and the open tab are remembered", async (open) => {
    const page = await open();
    const colors = () => page.evaluate(() => [getComputedStyle(document.body).backgroundColor, getComputedStyle(document.querySelector(".panel")).backgroundColor, getComputedStyle(document.body).color].join(" "));
    eq(await colors(), "rgb(255, 255, 255) rgb(221, 221, 221) rgb(34, 34, 34)");
    eq(await text(page, "#darkBtn"), "Dark mode");
    await page.click("#darkBtn");
    eq(await colors(), "rgb(47, 47, 47) rgb(61, 61, 61) rgb(238, 238, 238)", "dark gray, not black");
    eq(await text(page, "#darkBtn"), "Light mode");
    await tab(page, "estim");
    await shot(page, "18_dark_estim");
    await page.reload();
    eq(await colors(), "rgb(47, 47, 47) rgb(61, 61, 61) rgb(238, 238, 238)", "still dark after a reload");
    eq(await page.getAttribute('.tab[data-mode="estim"]', "aria-selected"), "true", "the tab is remembered");
    await setBox(page, "count", 3); await setBox(page, "perQ", 0); await setTick(page, "muldiv", false); await setTick(page, "large", false); await setTick(page, "power", false); await setTick(page, "path", false);
    await startRound(page);
    await shot(page, "19_dark_round_picture");
    eq(await page.evaluate(() => getComputedStyle(document.querySelector("#qPicture .pic-bg")).fill), "rgb(71, 71, 71)", "pictures follow dark mode");
    await page.click("#endBtn");
    await shot(page, "20_dark_end");
    await page.click("#changeBtn");
    await page.click("#darkBtn");
    eq(await colors(), "rgb(255, 255, 255) rgb(221, 221, 221) rgb(34, 34, 34)");
    await page.reload();
    eq(await colors(), "rgb(255, 255, 255) rgb(221, 221, 221) rgb(34, 34, 34)", "light again after a reload");
    // The unsaved settings on screen are remembered too.
    eq(await value(page, key("count")), "3"); eq((await presetState(page)).chosen, "Custom (not saved)");
  });

  for (const [w, h] of [[1440, 900], [1100, 640]]) {
    await test(`computer layout, ${w} by ${h} window: the round is large and in the middle of the window`, async (open) => {
      const page = await open({ context: { viewport: { width: w, height: h } } });
      ok(await page.evaluate(() => matchMedia("(pointer: fine)").matches), "a mouse, not a touch screen");
      const measure = () => page.evaluate(() => {
        const box = (el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height, width: r.width }; };
        const shown = (el) => el && el.getClientRects().length > 0;
        const el = (id) => document.getElementById(id);
        // Everything that makes up the question and its answer: the text, the boxes, the Submit button, the options.
        const parts = ["qText", "qSuffix", "singleBox", "boundsRow", "mcRow", "qPrompt", "qPicture"].map(el).filter(shown).map(box);
        const panel = el("gameView").hidden ? document.querySelector(".end") : el("gamePanel");
        return {
          group: { top: Math.min(...parts.map((p) => p.top)), bottom: Math.max(...parts.map((p) => p.bottom)) },
          line: shown(el("qText")) && shown(el("singleBox")) ? { left: box(el("qText")).left, right: box(el("singleBox")).right } : null,
          panel: box(panel),
          font: parseFloat(getComputedStyle(el("qLine")).fontSize),
          answer: shown(el("answer")) ? box(el("answer")) : null,
          answerFont: parseFloat(getComputedStyle(el("answer")).fontSize),
          lower: shown(el("lower")) ? box(el("lower")) : null,
          picture: shown(el("qPicture")) ? box(document.querySelector("#qPicture svg")) : null,
          scroll: document.documentElement.scrollHeight - window.innerHeight,
          sideScroll: document.documentElement.scrollWidth - window.innerWidth,
          inside: [panel.scrollHeight - panel.clientHeight, panel.scrollWidth - panel.clientWidth],
        };
      });
      const centered = (g, what) => {
        near((g.panel.top + g.panel.bottom) / 2, h / 2, 1.5, what + ": the gray box is half way down the window");
        near((g.panel.left + g.panel.right) / 2, w / 2, 1.5, what + ": and half way across");
        ok(g.panel.top >= 24 - 1 && g.panel.bottom <= h - 24 + 1, what + ": the gray box keeps clear of the window's edges: " + JSON.stringify(g.panel));
        ok(g.scroll <= 0 && g.sideScroll <= 0, what + ": nothing to scroll: " + JSON.stringify([g.scroll, g.sideScroll]));
        ok(g.inside[0] <= 0 && g.inside[1] <= 0, what + ": and nothing to scroll inside the gray box: " + JSON.stringify(g.inside));
      };
      // The question is exactly half way down the window whenever the gray box has not grown to the window's height.
      // Where it has, each band takes just the room it needs, and the question may sit a little off the middle.
      const middle = (g, what) => near((g.group.top + g.group.bottom) / 2, h / 2, g.panel.height < h - 49 ? 1.5 : 70, what);

      // 1. Arithmetic with fractions, manual submit: notes come and go under the question.
      await setTick(page, "fractions", true); await setTick(page, "decimals", true);
      await setChoice(page, "style", "manual");
      await setBox(page, "time", 0); await setBox(page, "count", 40);
      await startRound(page);
      const tops = new Set();
      const notes = new Set();
      for (let i = 0; i < 40; i++) {
        const q = await look(page);
        const g = await measure();
        centered(g, q.text);
        near((g.group.top + g.group.bottom) / 2, h / 2, 1.5, "the question and answer box are half way down the window: " + q.text);
        near((g.line.left + g.line.right) / 2, w / 2, 1.5, "and centered across it: " + q.text);
        ok(g.font >= 44 && g.answerFont >= 40 && g.answer.height >= 68 && g.answer.width >= 240, "large type and a large answer box: " + JSON.stringify([g.font, g.answerFont, g.answer.height, g.answer.width]));
        ok(g.panel.height >= Math.min(480, h - 48) - 1 && g.panel.width >= Math.min(1000, w - 40) - 1, "a large gray box: " + JSON.stringify(g.panel));
        tops.add(Math.round(g.answer.top));
        notes.add((q.hint ? "hint" : "no hint") + (q.last ? ", previous" : ", no previous"));
        if (i === 3) await shot(page, `c_${w}_arith`);
        await page.keyboard.type(arithAnswer(q, 0));
        await page.keyboard.press("Enter");
      }
      ok(notes.size >= 3, "the notes under the question came and went: " + Array.from(notes).join(" | "));
      eq(tops.size, 1, "the answer box never moved: " + Array.from(tops).join(", "));
      eq((await endScreen(page)).detail.startsWith("40 correct"), true);
      let g = await measure();
      centered(g, "the result");
      ok(g.panel.height >= Math.min(480, h - 48) - 1, "the result box is as large as the round was");
      eq(await page.evaluate(() => getComputedStyle(document.getElementById("endScore")).fontSize), "44px", "a large score");
      await shot(page, `c_${w}_end`);

      // 2. Fractions to decimals, auto submit.
      await page.click("#changeBtn");
      await tab(page, "conv");
      await startRound(page);
      g = await measure();
      centered(g, "fraction to decimal");
      near((g.group.top + g.group.bottom) / 2, h / 2, 1.5, "fraction to decimal: the question is half way down the window");
      ok(g.font >= 44 && g.answer.height >= 68, "fraction to decimal is large too");
      await shot(page, `c_${w}_conv`);
      await page.keyboard.press("Escape");

      // 3. Estimation: text questions with two bounds, then pictures, then multiple choice.
      await page.click("#endBtn"); await page.click("#changeBtn");
      await tab(page, "estim");
      await setBox(page, "count", 30); await setBox(page, "perQ", 0);
      await startRound(page);
      const kinds = {};
      const sorts = { picture: 0, text: 0 };
      for (let i = 0; i < 30; i++) {
        const q = await look(page);
        const t = await estimTruth(page, q);
        g = await measure();
        centered(g, t.kind);
        sorts[q.picture ? "picture" : "text"]++;
        // In a short window, the boxes under a picture give some of their height to the picture.
        ok(g.lower.height >= (q.picture && h <= 720 ? 46 : 56) && g.lower.width >= 180, "large boxes for the bounds: " + JSON.stringify(g.lower));
        if (q.picture) ok(g.picture.height >= Math.min(300, h - 410) && g.picture.bottom < g.lower.top, "a large picture above the boxes: " + JSON.stringify(g.picture));
        else middle(g, "the question and its boxes are half way down the window: " + q.text);
        if (!kinds[t.kind]) { kinds[t.kind] = true; await shot(page, `c_${w}_estim_${t.kind}`); }
        await giveRange(page, t.value * 0.9, t.value * 1.1, "keys");
      }
      // The questions are drawn at random, so this asks only for what thirty of them all but certainly bring.
      ok(Object.keys(kinds).length >= 3 && sorts.picture >= 2 && sorts.text >= 2, "questions with and without pictures were seen: " + Object.keys(kinds).join(", ") + " " + JSON.stringify(sorts));
      await endScreen(page);
      await page.click("#changeBtn");
      await setChoice(page, "qtype", "mc"); await setBox(page, "count", 24);
      await startRound(page);
      const seen = { picture: 0, text: 0 };
      for (let i = 0; i < 24; i++) {
        const q = await look(page);
        g = await measure();
        centered(g, "multiple choice");
        if (!q.picture) middle(g, "multiple choice: the question and its options are half way down the window: " + q.text);
        const sizes = await page.evaluate(() => Array.from(document.querySelectorAll("#mcRow .opt")).map((b) => Math.round(b.getBoundingClientRect().height)));
        ok(sizes.length === 4 && sizes.every((x) => x >= 50), "large option buttons: " + sizes.join(", "));
        const sort = q.picture ? "picture" : "text";
        if (!seen[sort]++) await shot(page, `c_${w}_estim_multiple_choice_${sort}`);
        await page.keyboard.press("1");
      }
      ok(seen.picture >= 1 && seen.text >= 1, "multiple choice came with and without pictures: " + JSON.stringify(seen));
      await endScreen(page);
    });
  }

  await test("computer layout, half-width window: a picture gives up height so that the round still fits", async (open) => {
    const w = 720;
    let h = 760;
    const page = await open({ context: { viewport: { width: w, height: h } } });
    ok(await page.evaluate(() => matchMedia("(pointer: fine)").matches), "a mouse, not a touch screen");
    const measure = () => page.evaluate(() => {
      const box = (el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height }; };
      const shown = (el) => el && el.getClientRects().length > 0;
      const panel = document.getElementById("gamePanel");
      const svg = document.querySelector("#qPicture svg");
      return {
        window: [window.innerWidth, window.innerHeight],
        panel: box(panel),
        inside: panel.scrollHeight - panel.clientHeight,
        page: [document.documentElement.scrollHeight - window.innerHeight, document.documentElement.scrollWidth - window.innerWidth],
        picture: svg ? box(svg) : null,
        fitted: svg ? svg.style.maxHeight : "", // set by the page when the picture had to give up height
        answers: ["lower", "upper", "answer", "submitBtn", "submitBtn2"].map((id) => document.getElementById(id)).filter(shown).map(box)
          .concat(Array.from(document.querySelectorAll("#mcRow .opt")).map(box)),
        options: Array.from(document.querySelectorAll("#mcRow .opt")).map(box),
        reset: box(document.getElementById("resetBtn")),
      };
    });
    const fits = (g, what) => {
      eq(g.window.join(" by "), w + " by " + h, what + ": the window");
      near((g.panel.top + g.panel.bottom) / 2, h / 2, 1.5, what + ": the gray box is half way down the window");
      ok(g.panel.top >= 24 - 1 && g.panel.bottom <= h - 24 + 1 && g.panel.left >= 0 && g.panel.right <= w, what + ": and inside it: " + JSON.stringify(g.panel));
      ok(g.page[0] <= 0 && g.page[1] <= 0, what + ": the page has nothing to scroll: " + g.page);
      ok(g.inside <= 0, what + ": and neither has the gray box: " + g.inside);
      ok(g.reset.bottom <= g.panel.bottom && g.answers.every((a) => a.left >= g.panel.left && a.right <= g.panel.right && a.bottom <= g.panel.bottom), what + ": the boxes and buttons are all inside the gray box");
      if (g.picture) {
        ok(g.picture.height >= 200 - 0.5, what + ": the picture is still large enough to read: " + g.picture.height);
        ok(g.picture.top >= g.panel.top && g.answers.length > 0 && g.answers.every((a) => a.top >= g.picture.bottom), what + ": and the answer goes under it");
      }
    };

    // Every kind of estimation question, with two bounds. In a window this narrow the bounds and Submit take two lines.
    await tab(page, "estim");
    await setBox(page, "count", 20); await setBox(page, "perQ", 0);
    await startRound(page);
    const seen = { picture: 0, text: 0 };
    for (let i = 0; i < 20; i++) {
      const q = await look(page);
      const sort = q.picture ? "picture" : "text";
      fits(await measure(), "two bounds, " + (q.picture ? q.prompt : q.text));
      if (!seen[sort]++) await shot(page, "c_half_bounds_" + sort);
      await page.fill("#lower", "1"); await page.fill("#upper", "2");
      await page.keyboard.press("Enter");
    }
    ok(seen.picture >= 1 && seen.text >= 1, "questions with and without pictures were seen: " + JSON.stringify(seen));
    await endScreen(page);

    // Path pictures with multiple choice: the picture is wider than it is tall, and the options go two by two.
    await page.click("#changeBtn");
    for (const kind of ["muldiv", "large", "power", "visual"]) await setTick(page, kind, false);
    await setChoice(page, "qtype", "mc"); await setBox(page, "count", 6);
    await startRound(page);
    let g;
    for (let i = 0; i < 5; i++) {
      g = await measure();
      fits(g, "multiple choice under a picture");
      ok(/^\d+px$/.test(g.fitted) && g.picture.height < 340, "the picture gave up some of its height: " + JSON.stringify([g.fitted, g.picture.height]));
      eq(g.options.length, 4);
      ok(g.options[0].top === g.options[1].top && g.options[2].top === g.options[3].top && g.options[2].top > g.options[0].bottom, "the options go two by two");
      near(g.options[0].right - g.options[0].left, g.options[3].right - g.options[3].left, 0.5, "and are equally wide");
      if (i === 0) await shot(page, "c_half_multiple_choice_picture");
      await page.keyboard.press("2");
    }
    // The last question stays on screen while the window changes size.
    const before = (await measure()).picture.height;
    h = 620;
    await page.setViewportSize({ width: w, height: h });
    await page.waitForFunction((height) => window.innerHeight === height && document.querySelector("#qPicture svg").getBoundingClientRect().height < height / 2, h);
    g = await measure();
    fits(g, "after the window was made shorter");
    ok(g.picture.height < before - 40, "the picture shrank with the window: " + JSON.stringify([before, g.picture.height]));
    await shot(page, "c_half_shorter");
    h = 900;
    await page.setViewportSize({ width: w, height: h });
    await page.waitForFunction((height) => window.innerHeight === height && document.querySelector("#qPicture svg").style.maxHeight === "", h);
    g = await measure();
    fits(g, "after the window was made taller");
    ok(g.fitted === "" && g.picture.height > before + 20, "the picture is back at its full size: " + JSON.stringify([before, g.picture.height, g.fitted]));
    await page.keyboard.press("1");
    await endScreen(page);
  });

  await test("computer layout, small window: a question too tall for the window scrolls inside its box", async (open) => {
    const w = 640, h = 400; // too short for any multiple choice question
    const page = await open({ context: { viewport: { width: w, height: h } } });
    ok(await page.evaluate(() => matchMedia("(pointer: fine)").matches), "a mouse, not a touch screen");
    await tab(page, "estim");
    for (const kind of ["muldiv", "power", "visual", "path"]) await setTick(page, kind, false);
    await setRange(page, "largeDigits", 12, 15); // the longest questions there are
    await setChoice(page, "qtype", "mc");
    await setBox(page, "count", 8); await setBox(page, "perQ", 0);
    await startRound(page);
    const measure = () => page.evaluate(() => {
      const panel = document.getElementById("gamePanel");
      const r = panel.getBoundingClientRect();
      const reset = document.getElementById("resetBtn").getBoundingClientRect();
      return {
        top: r.top, bottom: r.bottom, left: r.left, right: r.right,
        inside: panel.scrollHeight - panel.clientHeight,
        at: panel.scrollTop,
        page: [document.documentElement.scrollHeight - window.innerHeight, document.documentElement.scrollWidth - window.innerWidth, window.scrollY],
        sideways: panel.scrollWidth - panel.clientWidth,
        resetInView: reset.top >= r.top && reset.bottom <= r.bottom,
        options: Array.from(document.querySelectorAll("#mcRow .opt")).map((b) => { const o = b.getBoundingClientRect(); return o.left >= r.left && o.right <= r.right; }),
      };
    });
    for (let i = 0; i < 8; i++) {
      const q = await look(page);
      let g = await measure();
      eq(g.at, 0, "a new question starts at the top of its box: " + q.text);
      near((g.top + g.bottom) / 2, h / 2, 1.5, "the gray box is still half way down the window");
      ok(g.top >= 24 - 1 && g.bottom <= h - 24 + 1 && g.left >= 0 && g.right <= w, "and inside it: " + JSON.stringify(g));
      eq(g.page.join(","), "0,0,0", "the page itself has nothing to scroll");
      ok(g.inside > 0, "the question is taller than the box, so the box scrolls: " + g.inside);
      ok(g.sideways <= 0 && g.options.length === 4 && g.options.every(Boolean), "nothing runs off the side of the box: " + JSON.stringify(g));
      if (i === 0) await shot(page, "c_small_top");
      // Scrolling the box brings the rest into view.
      await page.mouse.move(w / 2, h / 2);
      await page.mouse.wheel(0, 2000);
      await page.waitForFunction((inside) => document.getElementById("gamePanel").scrollTop >= inside - 1, g.inside);
      g = await measure();
      ok(g.resetInView, "the buttons under the question can be reached: " + JSON.stringify(g));
      eq(g.page.join(","), "0,0,0", "and the page still has not moved");
      if (i === 0) await shot(page, "c_small_scrolled");
      await page.keyboard.press(String(1 + (i % 4)));
    }
    await endScreen(page);
    const end = await page.evaluate(() => { const r = document.querySelector(".end").getBoundingClientRect(); return [r.top, r.bottom, document.documentElement.scrollHeight - window.innerHeight]; });
    near((end[0] + end[1]) / 2, h / 2, 1.5, "the result is in the middle of the small window");
    eq(end[2], 0, "and fits it");
  });

  for (const device of [
    { name: "iPhone 13", context: devices["iPhone 13"] },
    { name: "Pixel 5", context: devices["Pixel 5"] },
    { name: "small phone (320 wide)", context: { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } },
  ]) {
    await test(`phone layout, ${device.name}: nothing runs off the side, buttons are big enough`, async (open) => {
      const page = await open({ context: device.context });
      const tag = device.name.replace(/[^a-z0-9]+/gi, "_");
      ok(await page.evaluate(() => matchMedia("(pointer: coarse)").matches), "a touch screen");
      const bigEnough = async (what) => {
        const small = await page.evaluate(() => Array.from(document.querySelectorAll(".btn, .tab, select, input.num, #answer, #lower, #upper"))
          .filter((el) => el.getClientRects().length && el.getBoundingClientRect().height < 36)
          .map((el) => (el.id || el.className) + " " + Math.round(el.getBoundingClientRect().height)));
        eq(small.join(", "), "", what + ": things too small to tap");
      };
      for (const mode of ["arith", "conv", "estim"]) {
        await page.tap(`.tab[data-mode="${mode}"]`);
        await noSideScroll(page, mode + " settings");
        await bigEnough(mode + " settings");
        await shot(page, `p_${tag}_settings_${mode}`);
      }
      ok(!(await seen(page, ".keyhint")), "no keyboard hints on a touch screen");

      // An invalid setting.
      await page.tap('.tab[data-mode="arith"]');
      await setBox(page, "time", "x");
      await page.tap("#startBtn");
      eq((await errorsShown(page)).length, 1);
      await noSideScroll(page, "settings with an error");
      await setBox(page, "time", 0); await setBox(page, "count", 30);
      await setTick(page, "fractions", true); await setTick(page, "decimals", true);
      await setChoice(page, "style", "manual");
      await page.tap("#startBtn");
      eq(await view(page), "game");
      eq(await page.getAttribute("#answer", "inputmode"), "decimal", "the number keypad is asked for");
      // The large, centered round is for computers. A phone keeps the compact one at the top, clear of the keypad.
      const place = await page.evaluate(() => ({
        font: getComputedStyle(document.getElementById("qLine")).fontSize,
        box: Math.round(document.getElementById("answer").getBoundingClientRect().height),
        top: Math.round(document.getElementById("gamePanel").getBoundingClientRect().top),
        answerBottom: Math.round(document.getElementById("answer").getBoundingClientRect().bottom),
      }));
      eq(place.font, "26px", "the phone size of the question"); eq(place.box, 46, "the phone size of the answer box");
      ok(place.top <= 16 && place.answerBottom <= 220, "the round is at the top of the screen: " + JSON.stringify(place));
      let usedSlash = false;
      for (let i = 0; i < 30; i++) {
        const q = await look(page);
        eq(q.focus, "answer", "the answer box has the cursor (keeps the keypad open)");
        const typed = arithAnswer(q, 0);
        eq(q.slashSeen, q.slash, "the on-screen / button shows for fraction problems");
        if (q.slash && typed.includes("/")) {
          const parts = typed.split("/");
          await page.keyboard.type(parts[0]);
          await page.tap("#slashBtn");
          await page.keyboard.type(parts[1]);
          eq((await look(page)).box, typed, "the / button typed a /");
          if (!usedSlash) await shot(page, `p_${tag}_round_fraction`);
          usedSlash = true;
        } else await page.keyboard.type(typed);
        await noSideScroll(page, "round: " + q.text);
        await bigEnough("round");
        await page.tap("#submitBtn");
        if (i < 29) eq((await look(page)).score, i + 1, "Submit by tap");
      }
      ok(usedSlash, "a fraction problem came up");
      await endScreen(page);
      await page.tap("#review summary");
      await noSideScroll(page, "end screen with the review open");
      await bigEnough("end screen");
      await shot(page, `p_${tag}_end`);
      await page.tap("#changeBtn");

      // Estimation with pictures, long sums and multiple choice.
      await page.tap('.tab[data-mode="estim"]');
      await setBox(page, "count", 40); await setBox(page, "perQ", 0);
      await setRange(page, "visualGrid", 2, 20); await setRange(page, "largeDigits", 4, 15); await setRange(page, "pathTurns", 1, 20);
      await page.tap("#startBtn");
      const shots = {};
      let expected = 0;
      for (let i = 0; i < 40; i++) {
        const q = await look(page);
        const t = await estimTruth(page, q);
        await noSideScroll(page, "estimation round: " + (q.text || q.prompt));
        if (q.picture) {
          const box = await page.evaluate(() => { const svg = document.querySelector("#qPicture svg"); const r = svg.getBoundingClientRect(); return { l: r.left, r: r.right, w: r.width, h: r.height, vw: window.innerWidth, vh: window.innerHeight, fitted: svg.style.maxHeight }; });
          ok(box.l >= 0 && box.r <= box.vw + 0.5 && box.w > 100, "the picture fits across the screen");
          ok(box.h <= box.vh * 0.5 + 1, "the picture is at most half the screen tall");
          eq(box.fitted, "", "on a phone the page scrolls, so the picture is not made smaller to fit");
        }
        if (!shots[t.kind]) { shots[t.kind] = true; await shot(page, `p_${tag}_estim_${t.kind}`); }
        // With a picture the keyboard is put away. With a number question the lower bound is ready to type in.
        if (q.picture) {
          ok(!["lower", "upper", "answer"].includes(q.focus), "no box has the cursor while a picture is shown, so the keyboard stays away");
          if (!shots.keyboardTried) {
            // A tablet with a real keyboard: typing still lands in the first box.
            shots.keyboardTried = true;
            await page.keyboard.type("7");
            eq(await page.evaluate(() => document.activeElement.id + "=" + document.getElementById("lower").value), "lower=7", "a key press goes to the lower bound");
            await page.fill("#lower", "");
            await page.evaluate(() => document.activeElement.blur());
          }
        } else eq(q.focus, "lower");
        eq(await page.evaluate(() => window.scrollY), 0, "each question starts at the top of the page");
        const line = await page.evaluate(() => ["lower", "upper", "submitBtn2"].map((id) => { const r = document.getElementById(id).getBoundingClientRect(); return [Math.round(r.bottom), Math.round(r.left), Math.round(r.right)]; }));
        ok(Math.abs(line[0][0] - line[1][0]) <= 1 && Math.abs(line[1][0] - line[2][0]) <= 1, "both bounds and Submit are on one line: " + JSON.stringify(line));
        ok(line[0][2] <= line[1][1] && line[1][2] <= line[2][1] && line[0][2] - line[0][1] >= 80, "they do not overlap and the boxes are wide enough: " + JSON.stringify(line));
        await page.tap("#lower");
        eq(await page.evaluate(() => document.activeElement.id), "lower", "tapping the box selects it");
        await page.keyboard.type(short(t.value * 0.8));
        await page.tap("#upper");
        await page.keyboard.type(short(t.value * 1.25));
        await page.tap("#submitBtn2");
        expected += 0.64;
        if (i < 39) near((await look(page)).score, expected, 0.011, "scored: " + (q.text || q.prompt));
      }
      await endScreen(page);
      await page.tap("#review summary");
      await noSideScroll(page, "estimation end screen with the review open");
      await page.tap("#changeBtn");
      await setChoice(page, "qtype", "mc");
      await page.tap("#startBtn");
      for (let i = 0; i < 12; i++) {
        await noSideScroll(page, "multiple choice");
        await bigEnough("multiple choice");
        if (i === 0) await shot(page, `p_${tag}_estim_multiple_choice`);
        await page.tap("#mcRow .opt:nth-child(1)");
      }
      eq((await look(page)).hud[0], "Question 13 of 40");
      await page.tap("#darkBtn").catch(() => {}); // the dark mode button is on the settings screen only
      await page.tap("#endBtn");
      await page.tap("#changeBtn");
      await page.tap("#darkBtn");
      await noSideScroll(page, "dark settings");
      await shot(page, `p_${tag}_dark`);
    });
  }

  // GitHub Pages serves the site from a sub-folder, so the same is tried at /mental-math/.
  for (const [where, base] of [["at the top of a site", BASE], ["in a sub-folder, as on GitHub Pages", BASE + "mental-math/"]])
  await test(`offline, ${where}: after one visit the page opens and works with no connection`, async (open, opened) => {
    const page = await open({ offline: true, url: base });
    await page.waitForFunction(() => document.getElementById("offlineNote").textContent.includes("saved for offline use"));
    eq(await page.evaluate(() => navigator.serviceWorker.ready.then((r) => r.scope)), base, "the saved copy covers this folder only");
    const saved = await page.evaluate(async () => {
      for (let i = 0; i < 100; i++) {
        const names = await caches.keys();
        if (names.length) {
          const keys = await (await caches.open(names[0])).keys();
          if (keys.length >= 11) return keys.map((k) => k.url).sort();
        }
        await new Promise((r) => setTimeout(r, 50));
      }
      return [];
    });
    eq(saved.length, 11, "all 11 files of the app are saved: " + saved.join(" "));
    ok(saved.every((u) => u.startsWith(base)), "and all of them are inside this folder: " + saved.join(" "));
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null || navigator.serviceWorker.ready.then(() => true));
    const ctx = opened[0].ctx;
    await ctx.setOffline(true);
    await page.reload();
    eq(await page.title(), "Mental math practice", "the page opened offline");
    eq(await view(page), "settings");
    await tab(page, "estim");
    await setTick(page, "muldiv", false); await setTick(page, "large", false); await setTick(page, "power", false);
    await setBox(page, "count", 4); await setBox(page, "perQ", 0);
    await startRound(page);
    for (let i = 0; i < 4; i++) {
      const t = await estimTruth(page, await look(page));
      await giveRange(page, t.value * 0.9999, t.value * 1.0001);
    }
    ok(/^Score: (4\.00|3\.99|3\.98) out of 4$/.test((await endScreen(page)).score), "pictures and scoring work offline");
    // A second page of the app opens offline too, and by its file name.
    const page2 = await ctx.newPage();
    await page2.goto(base + "index.html");
    eq(await page2.title(), "Mental math practice");
    await page2.click('.tab[data-mode="arith"]');
    await page2.click("#startBtn");
    await page2.keyboard.type(String(exact(await page2.evaluate(() => document.getElementById("qText").textContent)).n));
    eq(await page2.evaluate(() => document.getElementById("hudRight").textContent), "Score: 1");
    await page2.close();
    await ctx.setOffline(false);
    await page.reload();
    eq(await page.title(), "Mental math practice", "and it opens again when back online");
  });

  await test("the page also works opened straight from the folder (file://)", async (open) => {
    const page = await open({ url: "file://" + path.join(__dirname, "..", "index.html") });
    eq(await view(page), "settings");
    await setBox(page, "count", 3); await setBox(page, "time", 0);
    await startRound(page);
    for (let i = 0; i < 3; i++) await page.keyboard.type(String(exact((await look(page)).text).n));
    eq((await endScreen(page)).detail, "3 correct");
    eq(await text(page, "#offlineNote"), "", "no offline copy is made from a file");
  });

  await test("storage that is blocked or holds damaged data does not break the page", async (open) => {
    // 1. The browser refuses every write (as some private windows do).
    let page = await open({ init: () => { Storage.prototype.setItem = function () { throw new Error("blocked"); }; } });
    eq(await view(page), "settings");
    await page.click("#darkBtn");
    eq(await page.evaluate(() => document.documentElement.getAttribute("data-theme")), "dark");
    await setBox(page, "time", 0); await setBox(page, "count", 2);
    await page.click("#savePresetBtn"); await page.fill("#presetName", "Kept in memory"); await page.click("#saveOk");
    eq((await presetState(page)).chosen, "Kept in memory", "presets still work for this visit");
    await startRound(page);
    for (let i = 0; i < 2; i++) await page.keyboard.type(String(exact((await look(page)).text).n));
    await endScreen(page);
    await page.click("#changeBtn");
    eq((await history(page)).dots, 1, "the history still works for this visit");

    // 2. Storage is not available at all.
    page = await open({ init: () => { Object.defineProperty(window, "localStorage", { get() { throw new Error("denied"); } }); } });
    eq(await view(page), "settings");
    await startRound(page);
    await page.keyboard.type(String(exact((await look(page)).text).n));
    eq((await look(page)).score, 1);

    // 3. Saved data is damaged.
    page = await open({
      init: () => {
        if (sessionStorage.getItem("seeded")) return;
        sessionStorage.setItem("seeded", "1");
        localStorage.setItem("mm1:prefs", "{not json");
        localStorage.setItem("mm1:presets:arith", JSON.stringify([{ id: "c1", name: "Odd <i>one</i>", settings: { time: "soon", addA: 7, style: "telepathy" } }, 5, null, { name: "no id" }]));
        localStorage.setItem("mm1:current:arith", JSON.stringify({ presetId: "missing", baseId: "also missing", settings: { addA: [9, 3], count: "many" } }));
        localStorage.setItem("mm1:current:conv", "[1,2,3]");
        localStorage.setItem("mm1:presets:conv", "\"text\"");
        localStorage.setItem("mm1:current:estim", JSON.stringify({ presetId: "intervals18", settings: null }));
        localStorage.setItem("mm1:history:arith:c1", JSON.stringify([{ score: 4, secs: 10 }, "junk", { score: "x" }, { score: 6, secs: 12 }]));
        localStorage.setItem("mm1:history:arith:zetamac", "{}");
      },
    });
    eq(await view(page), "settings");
    let p = await presetState(page);
    eq(p.names.join("|"), "Zetamac default|Odd <i>one</i>|Custom (not saved)"); eq(p.chosen, "Custom (not saved)");
    eq(await value(page, key("addA.0")), "9"); eq(await value(page, key("count")), "many");
    await page.click("#startBtn");
    eq((await errorsShown(page)).map((e) => e.field).join(","), "addA,count", "damaged settings are caught by the normal checks");
    await page.selectOption("#preset", { label: "Odd <i>one</i>" });
    eq(await value(page, key("time")), "soon"); eq(await value(page, key("addA.0")), "2"); eq(await value(page, "#f-style"), "auto");
    eq((await history(page)).stats, "Best 6, average 5, 2 rounds", "readable history entries are kept");
    await page.selectOption("#preset", { label: "Zetamac default" });
    eq((await history(page)).note, "No rounds yet for this preset.");
    await startRound(page);
    await tabsStillWork(page);
  });

  async function tabsStillWork(page) {
    await page.click("#endBtn"); await page.click("#changeBtn");
    await tab(page, "conv");
    eq((await presetState(page)).chosen, "4 places, denominators to 99");
    await tab(page, "estim");
    eq((await presetState(page)).chosen, "Intervals, 18 questions");
    await startRound(page);
  }

  await test("a long round stays quick: 400 problems answered in a row", async (open) => {
    const page = await open();
    await setTick(page, "fractions", true); await setTick(page, "decimals", true);
    await setBox(page, "time", 0); await setBox(page, "count", 400);
    await startRound(page);
    const started = Date.now();
    for (let i = 0; i < 400; i++) {
      const q = await look(page);
      await page.fill("#answer", arithAnswer(q, i % 3));
      if (i < 399 && i % 50 === 49) eq((await look(page)).score, i + 1);
    }
    const e = await endScreen(page);
    eq(e.detail, "400 correct"); eq(e.rows.length, 400);
    ok(Date.now() - started < 60000, "400 problems took " + (Date.now() - started) + " ms");
  });

  await browser.close();
  server.close();
  console.log(`\n${passed} passed, ${failures.length} failed`);
  failures.forEach((f) => console.log("\nFAILED: " + f));
  process.exit(failures.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
