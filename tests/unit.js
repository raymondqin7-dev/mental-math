/*
 * Unit tests for the logic in js/ (everything except the page wiring in app.js).
 * No packages needed:
 *
 *     node tests/unit.js            run with the default seed
 *     SEED=7 node tests/unit.js     run the random checks with another seed
 *
 * Answers are re-computed here with a separate exact calculator (BigInt), so a
 * mistake in the app's own arithmetic can't hide.
 */
"use strict";
const path = require("path");
["util", "questions", "settings", "engine", "store", "draw"].forEach((f) => require(path.join(__dirname, "..", "js", f + ".js")));
const MM = globalThis.MM;
const U = MM.util, Q = MM.questions, S = MM.settings, E = MM.engine, store = MM.store, draw = MM.draw;

const SEED = Number(process.env.SEED || 20261228);
const N = Number(process.env.N || 20000);

let passed = 0;
const failures = [];
function test(name, fn) {
  U.setRng(U.seeded(SEED + passed + failures.length));
  try {
    fn();
    passed++;
  } catch (e) {
    failures.push(`${name}\n      ${e && e.stack ? e.stack.split("\n").slice(0, 3).join("\n      ") : e}`);
  }
}
function ok(cond, msg) {
  if (!cond) throw new Error(msg || "assertion failed");
}
function eq(a, b, msg) {
  if (a !== b) throw new Error(`${msg || "not equal"}: got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);
}
function near(a, b, rel, msg) {
  if (!(Math.abs(a - b) <= rel * Math.max(Math.abs(a), Math.abs(b), 1e-300))) throw new Error(`${msg || "not close"}: got ${a}, expected ${b}`);
}

/* ---------- a separate exact calculator ---------- */
const MINUS = "\u2212", TIMES = "\u00d7", DIVIDE = "\u00f7", APPROX = "\u2248";
function bgcd(a, b) {
  if (a < 0n) a = -a;
  if (b < 0n) b = -b;
  while (b) [a, b] = [b, a % b];
  return a;
}
function B(n, d) {
  if (d === undefined) d = 1n;
  if (d < 0n) { n = -n; d = -d; }
  const g = bgcd(n, d) || 1n;
  return { n: n / g, d: d / g };
}
// Works a problem out by the ordinary rules of arithmetic, exactly as it is printed:
// brackets first, then × ÷ and the fraction bar from left to right, then + and −.
// So a problem only passes if its printed form can't be read as a different sum.
function evalText(text) {
  const s = text.replace(/[\s,]/g, "");
  let i = 0;
  const fail = () => { throw new Error("can't read the problem: " + text); };
  const number = () => {
    const m = /^\d+(\.\d+)?/.exec(s.slice(i));
    if (!m) fail();
    i += m[0].length;
    const p = m[0].split(".");
    return p.length === 2 ? B(BigInt(p[0] + p[1]), 10n ** BigInt(p[1].length)) : B(BigInt(p[0]));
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
      acc = op === TIMES ? B(acc.n * v.n, acc.d * v.d) : B(acc.n * v.d, acc.d * v.n);
    }
    return acc;
  };
  const sum = () => {
    let acc = product();
    while (s[i] === "+" || s[i] === MINUS) {
      const op = s[i++];
      const v = product();
      acc = op === "+" ? B(acc.n * v.d + v.n * acc.d, acc.d * v.d) : B(acc.n * v.d - v.n * acc.d, acc.d * v.d);
    }
    return acc;
  };
  const v = sum();
  if (i !== s.length) fail();
  return v;
}
const sameB = (b, f) => b.n === BigInt(f.n) && b.d === BigInt(f.d);
// n/d rounded half up to p places, as a whole number of units in the last place.
const roundB = (n, d, p) => Number((2n * BigInt(n) * 10n ** BigInt(p) + BigInt(d)) / (2n * BigInt(d)));

function arithSettings(over) { return Object.assign(S.defaults("arith"), over); }
function convSettings(over) { return Object.assign(S.defaults("conv"), over); }
function estimSettings(over) { return Object.assign(S.defaults("estim"), over); }
const onlyKind = (kind, over) => estimSettings(Object.assign({ muldiv: false, large: false, power: false, visual: false, path: false }, { [kind]: true }, over));

/* ====================================================================
 * util.js
 * ==================================================================== */

test("gcd and lcm", () => {
  eq(U.gcd(12, 18), 6); eq(U.gcd(0, 5), 5); eq(U.gcd(7, 0), 7); eq(U.gcd(-12, 18), 6); eq(U.gcd(17, 5), 1);
  eq(U.lcm(4, 6), 12); eq(U.lcm(7, 5), 35); eq(U.lcm(12, 12), 12);
});

test("fractions reduce and compare", () => {
  const f = U.frac(6, 16);
  eq(f.n, 3); eq(f.d, 8);
  ok(U.fEq(U.frac(6, 16), U.frac(3, 8)));
  ok(!U.fEq(U.frac(1, 3), U.frac(1, 4)));
  eq(U.fStr(U.frac(8, 4)), "2"); eq(U.fStr(U.frac(17, 12)), "17/12");
  const z = U.frac(0, 7); eq(z.n, 0); eq(z.d, 1);
  const neg = U.frac(3, -6); eq(neg.n, -1); eq(neg.d, 2);
});

test("fraction arithmetic matches the exact calculator", () => {
  for (let i = 0; i < 5000; i++) {
    const a = U.frac(U.randInt(1, 200), U.randInt(1, 200)), b = U.frac(U.randInt(1, 200), U.randInt(1, 200));
    const A = B(BigInt(a.n), BigInt(a.d)), Bb = B(BigInt(b.n), BigInt(b.d));
    ok(sameB(B(A.n * Bb.d + Bb.n * A.d, A.d * Bb.d), U.fAdd(a, b)), "add");
    ok(sameB(B(A.n * Bb.d - Bb.n * A.d, A.d * Bb.d), U.fSub(a, b)), "sub");
    ok(sameB(B(A.n * Bb.n, A.d * Bb.d), U.fMul(a, b)), "mul");
    ok(sameB(B(A.n * Bb.d, A.d * Bb.n), U.fDiv(a, b)), "div");
  }
});

test("fixedStr and decStr", () => {
  eq(U.fixedStr(4286, 4), "0.4286"); eq(U.fixedStr(5, 2), "0.05"); eq(U.fixedStr(1234, 2), "12.34");
  eq(U.fixedStr(12, 0), "12"); eq(U.fixedStr(50000, 5), "0.50000"); eq(U.fixedStr(7, 1), "0.7");
  eq(U.decStr(U.frac(1, 8)), "0.125"); eq(U.decStr(U.frac(535, 100)), "5.35"); eq(U.decStr(U.frac(12, 1)), "12");
  eq(U.decStr(U.frac(1, 3)), null); eq(U.decStr(U.frac(9, 10)), "0.9"); eq(U.decStr(U.frac(1, 400)), "0.0025");
});

test("parseExact reads whole numbers, decimals and fractions", () => {
  const cases = {
    "12": "12", "012": "12", "12.5": "25/2", ".5": "1/2", "5.": "5", "0.50": "1/2", "6/16": "3/8", "3/8": "3/8",
    "1,024": "1024", " 7 ": "7", "0": "0", "0.0": "0", "10/5": "2", "0/5": "0", "00000000000000001": "1",
    "": null, "3/": null, "/4": null, "3/0": null, ".": null, "1.2.3": null, "-3": null, "1e3": null, "abc": null,
    "3/4/5": null, "1.5/2": null, "3 /": null, "1234567890123456": null, "1/1234567890123456": null, "+5": null,
  };
  Object.keys(cases).forEach((text) => {
    const v = U.parseExact(text);
    eq(v ? U.fStr(v) : null, cases[text], `parseExact(${JSON.stringify(text)})`);
  });
  eq(U.parseExact(null), null); eq(U.parseExact(undefined), null);
});

test("parseNumber reads plain positive numbers", () => {
  eq(U.parseNumber("3,000,000"), 3000000); eq(U.parseNumber("0.13"), 0.13); eq(U.parseNumber(".5"), 0.5);
  eq(U.parseNumber("5."), 5); eq(U.parseNumber(" 42 "), 42); eq(U.parseNumber("0"), 0);
  ["", "1e6", "-1", "1/2", "abc", ".", "1.2.3", null, undefined].forEach((t) => eq(U.parseNumber(t), null, `parseNumber(${t})`));
});

test("number formatting", () => {
  eq(U.fmtSig(183.33, 4), "183.3"); eq(U.fmtSig(3033810, 4), "3,034,000"); eq(U.fmtSig(0.1317, 4), "0.1317");
  eq(U.fmtSig(0.000977, 2), "0.00098"); eq(U.fmtSig(17, 2), "17"); eq(U.fmtSig(120, 2), "120");
  eq(U.fmtSig(1e12, 2), "1,000,000,000,000"); eq(U.fmtSig(9.996, 3), "10"); eq(U.fmtSig(0, 3), "0");
  eq(U.fmtSig(1000, 4), "1,000"); eq(U.fmtSig(999.96, 4), "1,000"); eq(U.fmtSig(0.5, 2), "0.5"); eq(U.fmtSig(25.6, 4), "25.6");
  eq(U.fmtInt(1234567), "1,234,567"); eq(U.fmtInt(999), "999"); eq(U.commas("1234.5678"), "1,234.5678");
  eq(U.fmtScore(3, false), "3"); eq(U.fmtScore(-2, false), MINUS + "2"); eq(U.fmtScore(1.9166, true), "1.92"); eq(U.fmtScore(0, true), "0.00");
  eq(U.fmtSecs(43.21), "43.2"); eq(U.fmtSecs(120), "120"); eq(U.fmtNum(3000000), "3,000,000"); eq(U.fmtNum(0.0000001), "0.0000001");
  eq(U.roundSig(124, 2), 120); eq(U.roundSig(0.1317, 2), 0.13); eq(U.digits(1000), 4); eq(U.digits(999), 3);
  eq(U.esc(`<a href="x">&'</a>`), "&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;");
});

test("random helpers stay in range and can be repeated", () => {
  const a = U.seeded(5), b = U.seeded(5);
  for (let i = 0; i < 100; i++) eq(a(), b());
  const seen = {};
  for (let i = 0; i < 5000; i++) { const v = U.randInt(3, 7); ok(v >= 3 && v <= 7 && Math.floor(v) === v); seen[v] = true; }
  eq(Object.keys(seen).length, 5);
  eq(U.randInt(4, 4), 4);
  const s = U.shuffle([1, 2, 3, 4, 5, 6]);
  eq(s.slice().sort().join(), "1,2,3,4,5,6");
  const counts = [0, 0, 0];
  for (let i = 0; i < 30000; i++) counts[U.weighted([1, 2, 7])]++;
  near(counts[0] / 30000, 0.1, 0.15); near(counts[2] / 30000, 0.7, 0.05);
});

/* ====================================================================
 * Mental math
 * ==================================================================== */

function checkIntQuestion(q, s) {
  ok(/^\d+ [+\u2212\u00d7\u00f7] \d+$/.test(q.text), "format: " + q.text);
  ok(sameB(evalText(q.text), q.answer), "answer of " + q.text);
  ok(q.answer.d === 1 && q.answer.n >= 0, "whole, not negative: " + q.text);
  const t = q.text.split(" "), x = Number(t[0]), y = Number(t[2]), ans = q.answer.n;
  const inR = (v, r) => v >= r[0] && v <= r[1];
  if (q.op === "add") ok(inR(x, s.addA) && inR(y, s.addB), "add ranges " + q.text);
  if (q.op === "sub") ok(inR(y, s.addA) && inR(ans, s.addB), "sub ranges " + q.text);
  if (q.op === "mul") ok(inR(x, s.mulA) && inR(y, s.mulB), "mul ranges " + q.text);
  if (q.op === "div") ok(y !== 0 && (inR(y, s.mulA) || s.mulA[1] === 0) && inR(ans, s.mulB), "div ranges " + q.text);
}

// The answer plus 1, written the way this kind of problem is answered (a wrong answer to try).
function plusOne(q) {
  const x = U.fAdd(q.answer, U.frac(1, 1));
  return q.slash ? U.fStr(x) : U.decStr(x);
}

function checkArithAnswerHandling(q) {
  const good = Q.check(q, q.answerText);
  ok(good.valid && good.correct, "accepts its own answer: " + q.text + " = " + q.answerText);
  ok(!Q.check(q, "").valid, "empty is not an answer");
  const wrong = plusOne(q);
  const bad = Q.check(q, wrong);
  ok(bad.valid && !bad.correct, "rejects " + wrong + " for " + q.text);
  const loose = `${q.answer.n * 3}/${q.answer.d * 3}`;
  if (q.kind === "frac") {
    // An unsimplified fraction with the same value is accepted too.
    ok(Q.check(q, loose).correct, "accepts unsimplified " + loose + " for " + q.text);
  } else {
    // Whole number and decimal problems don't take fractions, so "84/7" can't be typed for 84 divided by 7.
    ok(!Q.check(q, loose).valid, "does not take a fraction for " + q.text);
    if (q.op === "div") ok(!Q.check(q, q.text.replace(` ${DIVIDE} `, "/")).valid, "retyping the division is not an answer: " + q.text);
  }
}

test("mental math: Zetamac default problems are correct and inside the ranges", () => {
  const s = arithSettings({});
  const ops = {};
  for (let i = 0; i < N; i++) {
    const q = Q.generate("arith", s);
    eq(q.kind, "int");
    checkIntQuestion(q, s);
    if (i < 3000) checkArithAnswerHandling(q);
    ops[q.op] = (ops[q.op] || 0) + 1;
  }
  ["add", "sub", "mul", "div"].forEach((o) => near(ops[o] / N, 0.25, 0.08, "share of " + o));
});

test("mental math: only the ticked operations appear", () => {
  [["add"], ["sub"], ["mul"], ["div"], ["add", "div"], ["sub", "mul"]].forEach((on) => {
    const s = arithSettings({ add: false, sub: false, mul: false, div: false });
    on.forEach((o) => { s[o] = true; });
    const seen = {};
    for (let i = 0; i < 3000; i++) { const q = Q.generate("arith", s); checkIntQuestion(q, s); seen[q.op] = true; }
    eq(Object.keys(seen).sort().join(), on.slice().sort().join());
  });
});

test("mental math: unusual ranges (single values, zeros, very large)", () => {
  const configs = [
    { addA: [5, 5], addB: [7, 7], mulA: [3, 3], mulB: [9, 9] },
    { addA: [0, 0], addB: [0, 0], mulA: [0, 3], mulB: [0, 0] },
    { addA: [0, 1000000], addB: [0, 1000000], mulA: [0, 1000000], mulB: [0, 1000000] },
    { addA: [999999, 1000000], addB: [1, 1], mulA: [1, 1], mulB: [1000000, 1000000] },
    { addA: [0, 1], addB: [0, 1], mulA: [0, 1], mulB: [0, 1] },
  ];
  configs.forEach((c) => {
    const s = arithSettings(c);
    for (let i = 0; i < 4000; i++) {
      const q = Q.generate("arith", s);
      checkIntQuestion(q, s);
      ok(Q.check(q, q.answerText).correct);
      ok(q.answer.n <= Number.MAX_SAFE_INTEGER);
    }
  });
  // A division range of only 0 can't be divided by, so 1 is used instead of crashing.
  const z = arithSettings({ add: false, sub: false, mul: false, div: true, mulA: [0, 0], mulB: [4, 4] });
  for (let i = 0; i < 50; i++) eq(Q.generate("arith", z).text, `4 ${DIVIDE} 1`);
});

test("mental math: fraction problems are correct, positive and typed answers are judged exactly", () => {
  const s = arithSettings({ fractions: true });
  let count = 0;
  const ops = {};
  const divisors = {};
  for (let i = 0; i < N * 2; i++) {
    const q = Q.generate("arith", s);
    if (q.kind !== "frac") continue;
    count++;
    ops[q.op] = true;
    ok(sameB(evalText(q.text), q.answer), "answer of " + q.text);
    ok(q.answer.n > 0 && q.answer.d > 0, "positive: " + q.text);
    eq(q.answerText, U.fStr(q.answer));
    ok(q.slash === true, "fraction problems offer the / button");
    checkArithAnswerHandling(q);
    const dec = U.decStr(q.answer);
    if (dec !== null) ok(Q.check(q, dec).correct, "accepts the exact decimal " + dec);
    const tokens = q.text.split(" ");
    eq(tokens.length, 3, "two numbers and a sign: " + q.text);
    tokens.filter((t) => t.includes("/")).forEach((t, k) => {
      // A fraction that divides is in brackets, and nothing else is.
      const dividing = q.op === "div" && t === tokens[2];
      eq(/^\(.*\)$/.test(t), dividing, "brackets only around a fraction that divides: " + q.text);
      const p = t.replace(/[()]/g, "").split("/").map(Number);
      ok(p.length === 2 && p[1] >= 2 && p[1] <= 12 && U.gcd(p[0], p[1]) === 1, "operand is a reduced fraction: " + t);
    });
    if (q.op === "div") divisors[q.text.endsWith(")") ? "fraction" : "whole"] = true;
  }
  ok(count > N * 0.5, "plenty of fraction problems");
  eq(Object.keys(ops).sort().join(), "add,div,mul,sub");
  eq(Object.keys(divisors).sort().join(), "fraction,whole", "division by fractions and by whole numbers both come up");
});

test("mental math: decimal problems are correct, positive and never end in a zero", () => {
  const s = arithSettings({ decimals: true });
  let count = 0;
  const ops = {};
  for (let i = 0; i < N * 2; i++) {
    const q = Q.generate("arith", s);
    if (q.kind !== "dec") continue;
    count++;
    ops[q.op] = true;
    ok(sameB(evalText(q.text), q.answer), "answer of " + q.text);
    ok(q.answer.n > 0, "positive: " + q.text);
    ok(/^\d+(\.\d+)?$/.test(q.answerText), "answer is a decimal: " + q.answerText);
    ok(sameB(evalText(q.answerText), q.answer), "answer text matches: " + q.text);
    ok(!/\.\d*0$/.test(q.answerText), "no trailing zero in " + q.answerText);
    ok(q.text.includes(".") || q.answerText.includes("."), "has a decimal in the problem or the answer: " + q.text);
    ok(!q.slash, "no / button for decimal problems");
    checkArithAnswerHandling(q);
    ok(Q.check(q, q.answerText.includes(".") ? q.answerText + "0" : q.answerText + ".0").correct, "trailing zero accepted");
  }
  ok(count > N * 0.5);
  eq(Object.keys(ops).sort().join(), "add,div,mul,sub");
});

test("mental math: fractions and decimals make up 35% of problems, fixed", () => {
  const share = (over) => {
    const s = arithSettings(over), c = { int: 0, frac: 0, dec: 0 };
    for (let i = 0; i < N * 2; i++) c[Q.generate("arith", s).kind]++;
    return { int: c.int / (N * 2), frac: c.frac / (N * 2), dec: c.dec / (N * 2) };
  };
  let r = share({});
  eq(r.frac, 0); eq(r.dec, 0);
  r = share({ fractions: true });
  near(r.frac, 0.35, 0.05); eq(r.dec, 0);
  r = share({ decimals: true });
  near(r.dec, 0.35, 0.05); eq(r.frac, 0);
  r = share({ fractions: true, decimals: true });
  near(r.frac + r.dec, 0.35, 0.05); near(r.frac, 0.175, 0.08); near(r.dec, 0.175, 0.08);
  r = share({ fractions: true, decimals: true, add: false, sub: false, mul: false });
  near(r.int, 0.65, 0.04);
});

function checkOptions(q, opts) {
  eq(opts.length, 4, "four options");
  eq(new Set(opts.map((o) => o.label)).size, 4, "labels differ: " + opts.map((o) => o.label).join(" | "));
  eq(opts.filter((o) => o.correct).length, 1, "exactly one correct");
}

test("multiple choice, mental math: four different options, one correct, wrong ones really wrong", () => {
  const configs = [
    {}, { fractions: true, decimals: true }, { addA: [0, 0], addB: [0, 0], mulA: [0, 1], mulB: [0, 1] },
    { addA: [0, 3], addB: [0, 3], mulA: [1, 2], mulB: [1, 2] }, { addA: [0, 1000000], addB: [0, 1000000], mulA: [0, 1000000], mulB: [0, 1000000] },
  ];
  const position = [0, 0, 0, 0];
  configs.forEach((c) => {
    const s = arithSettings(c);
    for (let i = 0; i < 6000; i++) {
      const q = Q.generate("arith", s), opts = Q.options(q);
      checkOptions(q, opts);
      const values = opts.map((o) => {
        const v = U.parseExact(o.label);
        ok(v && v.n >= 0, "option is a number, not negative: " + o.label);
        eq(o.correct, U.fEq(v, q.answer), "correct flag matches the value for " + q.text + " -> " + o.label);
        ok(Q.check(q, o.label).correct === o.correct, "typing an option gives the same verdict");
        return U.fStr(v);
      });
      eq(new Set(values).size, 4, "values differ: " + values.join(" | "));
      eq(opts.find((o) => o.correct).label, q.answerText);
      position[opts.findIndex((o) => o.correct)]++;
    }
  });
  const total = position.reduce((a, b) => a + b, 0);
  position.forEach((p) => near(p / total, 0.25, 0.08, "the correct option is not always in the same place"));
});

/* ====================================================================
 * Fractions to decimals
 * ==================================================================== */

test("rounding: matches exact half-up rounding", () => {
  eq(Q.roundFrac(2, 3, 4), 6667); eq(Q.roundFrac(1, 3, 4), 3333); eq(Q.roundFrac(1, 8, 2), 13); eq(Q.roundFrac(1, 2, 1), 5);
  eq(Q.roundFrac(1, 7, 3), 143); eq(Q.roundFrac(97, 99, 1), 10); eq(Q.roundFrac(1, 99, 1), 0); eq(Q.roundFrac(1, 16, 3), 63);
  eq(Q.roundFrac(5, 6, 4), 8333); eq(Q.roundFrac(6, 7, 5), 85714); eq(Q.roundFrac(1, 20, 1), 1); eq(Q.roundFrac(1, 21, 1), 0);
  for (let p = 1; p <= 5; p++) for (let d = 2; d <= 70; d++) for (let n = 1; n < d; n++) eq(Q.roundFrac(n, d, p), roundB(n, d, p), `${n}/${d} at ${p}`);
  for (let i = 0; i < 20000; i++) {
    const d = U.randInt(2, 9999), n = U.randInt(1, d - 1), p = U.randInt(1, 5);
    eq(Q.roundFrac(n, d, p), roundB(n, d, p), `${n}/${d} at ${p}`);
  }
});

test("conversions: the numerators allowed for a denominator match a brute-force search", () => {
  for (let p = 1; p <= 5; p++) {
    for (let trial = 0; trial < 60; trial++) {
      const a = U.randInt(1, 30), b = a + U.randInt(0, 40);
      const s = convSettings({ places: p, num: [a, b], den: [1, 120] });
      for (let d = 1; d <= 120; d++) {
        const brute = [];
        for (let n = a; n <= b; n++) if (n < d && roundB(n, d, p) >= 1 && roundB(n, d, p) <= 10 ** p - 1) brute.push(n);
        const r = d >= 2 ? Q.convRange(d, s) : null;
        if (!brute.length) ok(r === null, `d=${d} should have none`);
        else {
          ok(r, `d=${d} should have some`);
          eq(r[0], brute[0]); eq(r[1], brute[brute.length - 1]);
          eq(brute.length, r[1] - r[0] + 1, "no gaps");
        }
      }
    }
  }
  ok(Q.convOk(1, 2, 1)); ok(!Q.convOk(2, 2, 3)); ok(!Q.convOk(3, 2, 3)); ok(!Q.convOk(0, 5, 3)); ok(!Q.convOk(97, 99, 1)); ok(!Q.convOk(1, 99, 1)); ok(Q.convOk(97, 99, 2));
});

test("conversions: can tell when no fraction fits the ranges", () => {
  ok(Q.convFeasible(convSettings({})));
  ok(!Q.convFeasible(convSettings({ num: [5, 10], den: [2, 4] })));
  ok(!Q.convFeasible(convSettings({ num: [5, 10], den: [1, 5] })));
  ok(Q.convFeasible(convSettings({ num: [5, 10], den: [1, 6] })));
  ok(!Q.convFeasible(convSettings({ num: [1, 1], den: [50, 99], places: 1 })));
  ok(Q.convFeasible(convSettings({ num: [1, 1], den: [50, 99], places: 2 })));
  ok(!Q.convFeasible(convSettings({ num: [9998, 9999], den: [9999, 9999], places: 3 })));
  ok(Q.convFeasible(convSettings({ num: [9998, 9999], den: [9999, 9999], places: 4 })));
  ok(!Q.convFeasible(convSettings({ num: [1, 1], den: [1, 1] })));
});

function checkConvQuestion(q, s) {
  ok(q.n >= s.num[0] && q.n <= s.num[1], "numerator in range");
  ok(q.d >= s.den[0] && q.d <= s.den[1], "denominator in range");
  ok(q.n < q.d, "numerator below denominator");
  const k = roundB(q.n, q.d, s.places), top = 10 ** s.places - 1;
  eq(q.target, k, "rounded value");
  ok(k >= 1 && k <= top, "does not round to 0 or 1");
  const dec = U.fixedStr(k, s.places);
  ok(new RegExp(`^0\\.\\d{${s.places}}$`).test(dec));
  if (q.kind === "f2d") {
    eq(q.text, `${q.n}/${q.d}`); eq(q.answerText, dec); eq(q.prefix, "0.");
    const digits = dec.slice(2);
    ok(Q.check(q, digits).correct, "accepts the digits " + digits);
    ok(Q.check(q, dec).correct, "accepts the full decimal");
    ok(Q.check(q, dec.slice(1)).correct, "accepts it without the leading 0");
    const short = digits.replace(/0+$/, "");
    if (short) ok(Q.check(q, short).correct, "accepts it without trailing zeros");
    ok(Q.check(q, digits + "0").correct, "accepts an extra zero");
    // "full" is only true when exactly the asked number of places was typed.
    ok(Q.check(q, digits).full && Q.check(q, dec).full && Q.check(q, dec.slice(1)).full, "all places typed");
    ok(!Q.check(q, digits + "0").full && !Q.check(q, digits.slice(0, -1)).full && !Q.check(q, "").full, "too many or too few places");
    const other = U.fixedStr(k === top ? k - 1 : k + 1, s.places).slice(2);
    const bad = Q.check(q, other);
    ok(bad.valid && !bad.correct, "rejects a neighbour");
    ok(!Q.check(q, "").valid && !Q.check(q, "abc").valid && !Q.check(q, "1/2").valid, "not answers");
    if (digits[0] !== "0") ok(!Q.check(q, "0" + digits).correct, "a zero in front changes the value");
  } else {
    eq(q.text, dec); eq(q.answerText, U.fStr(U.frac(q.n, q.d))); ok(q.slash);
    [1, 2, 3, 7].forEach((m) => ok(Q.check(q, `${q.n * m}/${q.d * m}`).correct, "accepts the fraction times " + m));
    ok(Q.check(q, q.answerText).correct, "accepts the reduced fraction");
    for (let i = 0; i < 4; i++) {
      const b = U.randInt(2, 200), a = U.randInt(1, b);
      eq(Q.check(q, `${a}/${b}`).correct, roundB(a, b, s.places) === k, `judges ${a}/${b} against ${dec}`);
    }
    ok(!Q.check(q, dec).valid, "typing the decimal back is not an answer");
    ok(!Q.check(q, "3/").valid && !Q.check(q, "3/0").valid && !Q.check(q, "").valid && !Q.check(q, "/3").valid && !Q.check(q, "12").valid);
    ok(!Q.check(q, `${q.d}/${q.n}`).correct, "upside down is wrong");
  }
}

test("conversions: default preset questions (4 places, numerators 1 to 10, denominators to 99)", () => {
  const s = convSettings({});
  const dens = {};
  for (let i = 0; i < N; i++) {
    const q = Q.generate("conv", s);
    eq(q.kind, "f2d");
    checkConvQuestion(q, s);
    dens[q.d] = true;
  }
  ok(Object.keys(dens).length > 90, "uses the whole denominator range");
});

test("conversions: every number of decimal places, both directions, many ranges", () => {
  const ranges = [
    { num: [1, 10], den: [1, 99] }, { num: [1, 1], den: [2, 2] }, { num: [1, 19], den: [2, 20] }, { num: [1, 9999], den: [1, 9999] },
    { num: [1, 2], den: [2, 9999] }, { num: [50, 60], den: [55, 70] }, { num: [9998, 9998], den: [9999, 9999] }, { num: [1, 1], den: [50, 99] },
    { num: [3, 3], den: [1, 4] },
  ];
  for (let p = 1; p <= 5; p++) {
    ranges.forEach((rg) => {
      const s = convSettings(Object.assign({ places: p, f2d: true, d2f: true }, rg));
      if (!Q.convFeasible(s)) return;
      const kinds = {};
      for (let i = 0; i < 1500; i++) {
        const q = Q.generate("conv", s);
        kinds[q.kind] = true;
        checkConvQuestion(q, s);
      }
      eq(Object.keys(kinds).sort().join(), "d2f,f2d");
    });
  }
  const only = convSettings({ f2d: false, d2f: true });
  for (let i = 0; i < 500; i++) eq(Q.generate("conv", only).kind, "d2f");
});

test("multiple choice, conversions: four different options and only one of them is right", () => {
  const ranges = [{ num: [1, 10], den: [2, 99] }, { num: [1, 1], den: [2, 2] }, { num: [1, 19], den: [2, 20] }, { num: [1, 9999], den: [2, 9999] }, { num: [1, 3], den: [2, 4] }];
  for (let p = 1; p <= 5; p++) {
    ranges.forEach((rg) => {
      const s = convSettings(Object.assign({ places: p, f2d: true, d2f: true }, rg));
      for (let i = 0; i < 1500; i++) {
        const q = Q.generate("conv", s), opts = Q.options(q);
        checkOptions(q, opts);
        eq(opts.find((o) => o.correct).label, q.answerText);
        if (q.kind === "f2d") {
          opts.forEach((o) => {
            ok(new RegExp(`^0\\.\\d{${p}}$`).test(o.label), "a decimal with the right places: " + o.label);
            const v = Number(o.label);
            ok(v > 0 && v < 1);
            eq(Q.check(q, o.label).correct, o.correct);
          });
        } else {
          const keys = opts.map((o) => {
            const m = /^(\d+)\/(\d+)$/.exec(o.label);
            ok(m && Number(m[1]) < Number(m[2]), "a fraction below 1: " + o.label);
            const k = roundB(Number(m[1]), Number(m[2]), p);
            eq(k === q.target, o.correct, `${o.label} against ${q.text}`);
            eq(Q.check(q, o.label).correct, o.correct);
            return k;
          });
          eq(new Set(keys).size, 4, "no two options round to the same decimal");
        }
      }
    });
  }
});

/* ====================================================================
 * Estimation
 * ==================================================================== */

test("estimation: multiplication and division", () => {
  [[2, 4], [1, 1], [8, 8], [1, 8], [3, 3]].forEach((dg) => {
    const s = onlyKind("muldiv", { muldivDigits: dg });
    const seen = {};
    for (let i = 0; i < 6000; i++) {
      const q = Q.generate("estim", s);
      eq(q.kind, "muldiv"); eq(q.suffix, APPROX); eq(q.input, "number");
      const m = /^([\d,.]+) ([\u00d7\u00f7]) ([\d,.]+)$/.exec(q.text);
      ok(m, "format: " + q.text);
      const x = Number(m[1].replace(/,/g, "")), y = Number(m[3].replace(/,/g, ""));
      near(q.answer, m[2] === TIMES ? x * y : x / y, 1e-9, q.text);
      ok(q.answer >= 0.01 && isFinite(q.answer), "no tiny answers: " + q.text);
      [m[1], m[3]].forEach((t) => {
        const plain = t.replace(/,/g, "");
        const digits = plain.replace(".", "").replace(/^0+/, "").length;
        ok(digits >= 1 && digits <= dg[1], "digits of " + t);
        if (!plain.includes(".")) ok(plain.length >= dg[0] && plain.length <= dg[1], "whole operand digits " + t);
        else ok(/[1-9]$/.test(plain), "a decimal operand is a real decimal: " + t);
        ok(!/\.\d*0$/.test(plain) && !/\.$/.test(plain), "tidy decimal " + t);
        eq(U.commas(plain), t, "commas in " + t);
      });
      if (m[2] === DIVIDE && !m[1].includes(".") && !m[3].includes(".")) ok(x >= y, "divides the larger by the smaller: " + q.text);
      seen[m[2]] = true;
      near(Number(q.answerText.replace(/,/g, "")), q.answer, 1e-3, "answer text");
      if (Number.isInteger(q.answer)) eq(q.answerText, U.fmtInt(q.answer), "a whole answer is shown exactly: " + q.text);
      if (q.answer >= 1000) ok(!q.answerText.includes("."), "no decimals on a large answer: " + q.answerText);
    }
    eq(Object.keys(seen).length, 2);
  });
});

test("estimation: large numbers have the requested number of digits and exact answers", () => {
  [[6, 12], [4, 4], [15, 15], [4, 15], [9, 9], [5, 6]].forEach((dg) => {
    const s = onlyKind("large", { largeDigits: dg });
    const seen = {};
    for (let i = 0; i < 6000; i++) {
      const q = Q.generate("estim", s);
      eq(q.kind, "large");
      const len = String(q.answer).length;
      ok(len >= dg[0] && len <= dg[1], `${q.text} = ${q.answer} has ${len} digits, wanted ${dg}`);
      ok(Number.isSafeInteger(q.answer));
      const v = evalText(q.text);
      ok(v.d === 1n && v.n === BigInt(q.answer), "exact answer of " + q.text);
      eq(q.answerText, U.fmtInt(q.answer));
      seen[q.text.includes("+") ? "sum" : "product"] = true;
      q.text.split(/ [+\u00d7] /).forEach((t) => eq(U.commas(t.replace(/,/g, "")), t));
    }
    eq(Object.keys(seen).sort().join(), "product,sum");
  });
});

test("estimation: powers of whole numbers, decimals and fractions", () => {
  [[2, 12], [2, 2], [30, 30], [2, 30], [7, 7]].forEach((ex) => {
    const s = onlyKind("power", { powerExp: ex });
    const seen = {};
    for (let i = 0; i < 6000; i++) {
      const q = Q.generate("estim", s);
      eq(q.kind, "power");
      let m = /^\((\d)\/(\d)\)\^(\d+)$/.exec(q.text), base, e, type;
      if (m) { base = Number(m[1]) / Number(m[2]); e = Number(m[3]); type = "fraction"; ok(Number(m[1]) !== Number(m[2]) && Number(m[2]) >= 2); }
      else {
        m = /^(\d+(?:\.\d+)?)\^(\d+)$/.exec(q.text);
        ok(m, "format: " + q.text);
        base = Number(m[1]); e = Number(m[2]); type = m[1].includes(".") ? "decimal" : "whole";
        ok(base !== 1);
      }
      ok(e >= ex[0] && e <= ex[1], "exponent in range: " + q.text);
      near(q.answer, Math.pow(base, e), 1e-9, q.text);
      ok(q.answer >= 0.001 && q.answer <= 1e12, "sensible size: " + q.text + " = " + q.answer);
      ok(q.html.includes(`<sup>${e}</sup>`) && !q.html.includes("^"));
      if (type === "whole") { ok(q.integer && Number.isInteger(q.answer)); eq(q.answerText, U.fmtInt(q.answer)); }
      seen[type] = true;
    }
    ok(seen.decimal && seen.fraction, "variety at " + ex);
    if (ex[0] <= 12) ok(seen.whole, "whole number bases at " + ex);
  });
});

function recount(q) {
  const p = q.picture, c = p.cells;
  let m;
  if ((m = /^How many dice show a (\d)\?$/.exec(q.prompt))) return c.filter((v) => v === Number(m[1])).length;
  if (q.prompt === "What is the sum of all the dice?") return c.reduce((a, b) => a + b, 0);
  if ((m = /^Add up only the dice that show a (\d) or a (\d)\. What is the total\?$/.exec(q.prompt))) return c.filter((v) => v === Number(m[1]) || v === Number(m[2])).reduce((a, b) => a + b, 0);
  if ((m = /^How many (circle|square|triangle)s are in the grid\?$/.exec(q.prompt))) return c.filter((v) => v.s === m[1]).length;
  if ((m = /^How many (red|blue|gray) (circle|square|triangle)s are in the grid\?$/.exec(q.prompt))) return c.filter((v) => v.c === m[1] && v.s === m[2]).length;
  if ((m = /^How many shapes are not (circle|square|triangle)s\?$/.exec(q.prompt))) return c.filter((v) => v.s !== m[1]).length;
  if ((m = /^How many (red|blue|gray) shapes are in the grid\?$/.exec(q.prompt))) return c.filter((v) => v.c === m[1]).length;
  if (q.prompt === "How many coins show heads (H)?") return c.filter((v) => v === "H").length;
  throw new Error("unknown prompt: " + q.prompt);
}

test("estimation: visual questions match a recount of the picture", () => {
  [[6, 12], [2, 2], [20, 20], [2, 20], [3, 4]].forEach((g) => {
    const s = onlyKind("visual", { visualGrid: g });
    const types = {}, prompts = {};
    for (let i = 0; i < 2500; i++) {
      const q = Q.generate("estim", s), p = q.picture;
      eq(q.kind, "visual");
      ok(p.rows >= g[0] && p.rows <= g[1] && p.cols >= g[0] && p.cols <= g[1], "grid size in range");
      eq(p.cells.length, p.rows * p.cols);
      eq(q.answer, recount(q), q.prompt);
      ok(q.answer >= 1 && Number.isInteger(q.answer) && q.integer);
      ok(!q.text, "no equation");
      if (p.type === "dice") p.cells.forEach((v) => ok(v >= 1 && v <= 6));
      if (p.type === "coins") p.cells.forEach((v) => ok(v === "H" || v === "T"));
      if (p.type === "shapes") p.cells.forEach((v) => ok(["circle", "square", "triangle"].includes(v.s) && ["red", "blue", "gray"].includes(v.c)));
      types[p.type] = true;
      prompts[q.prompt.replace(/\d|red|blue|gray|circles|squares|triangles/g, "_")] = true;
      const svg = draw.picture(p);
      ok(svg.startsWith("<svg") && svg.endsWith("</svg>") && !svg.includes("NaN") && !svg.includes("undefined"));
      if (i < 200) {
        if (p.type === "dice") { eq((svg.match(/class="die"/g) || []).length, p.cells.length); eq((svg.match(/class="pip"/g) || []).length, p.cells.reduce((a, b) => a + b, 0)); }
        if (p.type === "coins") { eq((svg.match(/class="coin"/g) || []).length, p.cells.length); eq((svg.match(/>H</g) || []).length, p.cells.filter((v) => v === "H").length); }
        if (p.type === "shapes") {
          eq((svg.match(/class="shape-/g) || []).length, p.cells.length);
          eq((svg.match(/<polygon/g) || []).length, p.cells.filter((v) => v.s === "triangle").length);
          eq((svg.match(/class="shape-red"/g) || []).length, p.cells.filter((v) => v.c === "red").length);
        }
      }
    }
    eq(Object.keys(types).sort().join(), "coins,dice,shapes");
    if (g[1] > 4) eq(Object.keys(prompts).length, 8, "all eight kinds of question appear");
  });
});

// True if two straight lines (each given as x1, y1, x2, y2, and each level or upright) touch or cross.
function touches(a, b) {
  const ax0 = Math.min(a[0], a[2]), ax1 = Math.max(a[0], a[2]), ay0 = Math.min(a[1], a[3]), ay1 = Math.max(a[1], a[3]);
  const bx0 = Math.min(b[0], b[2]), bx1 = Math.max(b[0], b[2]), by0 = Math.min(b[1], b[3]), by1 = Math.max(b[1], b[3]);
  return ax0 <= bx1 && ax1 >= bx0 && ay0 <= by1 && ay1 >= by0;
}

test("estimation: path questions have the right turns, never cross, and the answer matches the drawing", () => {
  const configs = [
    { pathTurns: [3, 10], pathScale: [2, 100] }, { pathTurns: [1, 1], pathScale: [3, 3] }, { pathTurns: [20, 20], pathScale: [7, 9] },
    { pathTurns: [1, 20], pathScale: [1, 100000] }, { pathTurns: [12, 16], pathScale: [100, 100] },
  ];
  configs.forEach((c) => {
    const s = onlyKind("path", c);
    const units = {};
    for (let i = 0; i < 1500; i++) {
      const q = Q.generate("estim", s), p = q.picture, pts = p.points;
      eq(q.kind, "path"); eq(p.type, "path");
      const turns = pts.length - 2;
      ok(turns >= c.pathTurns[0] && turns <= c.pathTurns[1], "turns in range: " + turns);
      eq(q.turns, turns);
      const segs = [];
      let total = 0;
      for (let k = 1; k < pts.length; k++) {
        const dx = pts[k][0] - pts[k - 1][0], dy = pts[k][1] - pts[k - 1][1];
        ok((dx === 0) !== (dy === 0), "each line is level or upright, and has length");
        if (k > 1) {
          const prev = segs[segs.length - 1];
          ok((prev[0] === prev[2]) !== (dx === 0), "every corner is a right angle");
        }
        segs.push([pts[k - 1][0], pts[k - 1][1], pts[k][0], pts[k][1]]);
        total += Math.abs(dx) + Math.abs(dy);
      }
      pts.forEach((pt) => ok(pt[0] >= Q.PATH.x0 && pt[0] <= Q.PATH.x1 && pt[1] >= Q.PATH.y0 && pt[1] <= Q.PATH.y1, "inside the picture"));
      for (let a = 0; a < segs.length; a++) for (let b = a + 2; b < segs.length; b++) ok(!touches(segs[a], segs[b]), `lines ${a} and ${b} touch`);
      eq(Q.pathLength(pts), total);
      ok(Number.isInteger(q.scale) && q.scale >= c.pathScale[0] && q.scale <= c.pathScale[1], "scale in range: " + q.scale);
      ok(p.bar.len >= 50 && p.bar.len <= 110 && p.bar.y - 24 > Q.PATH.y1 + 6 && p.bar.x > 0 && p.bar.x + p.bar.len < p.w && p.bar.y + 6 < p.h, "the scale bar and its label sit under the path, inside the picture");
      near(q.answer, (total / p.bar.len) * q.scale, 1e-12);
      ok(q.answer > 0);
      eq(p.label, `${U.fmtInt(q.scale)} ${q.unit}`);
      eq(q.prompt, `How long is the line from the green dot to the red dot, in ${q.unit}?`);
      units[q.unit] = true;
      const svg = draw.picture(p);
      ok(svg.includes("<polyline") && svg.includes(p.label) && !svg.includes("NaN"));
      eq(svg.match(/points="([^"]+)"/)[1].split(" ").length, pts.length);
    }
    eq(Object.keys(units).sort().join(), "cm,km,m");
  });
});

test("estimation: round scale bar values are preferred when the range has them", () => {
  const s = onlyKind("path", { pathScale: [2, 100] });
  const seen = {};
  for (let i = 0; i < 2000; i++) seen[Q.generate("estim", s).scale] = true;
  eq(Object.keys(seen).map(Number).sort((a, b) => a - b).join(), "2,5,10,20,25,50,100");
});

test("estimation: only the ticked question types appear, and all of them do", () => {
  const all = estimSettings({});
  const seen = {};
  for (let i = 0; i < 4000; i++) seen[Q.generate("estim", all).kind] = true;
  eq(Object.keys(seen).sort().join(), "large,muldiv,path,power,visual");
  const two = estimSettings({ muldiv: false, large: false, power: false });
  const seen2 = {};
  for (let i = 0; i < 2000; i++) seen2[Q.generate("estim", two).kind] = true;
  eq(Object.keys(seen2).sort().join(), "path,visual");
});

test("multiple choice, estimation: the correct option is the closest to the true answer", () => {
  const configs = [estimSettings({}), onlyKind("visual", { visualGrid: [2, 3] }), onlyKind("power", { powerExp: [2, 30] }), onlyKind("muldiv", { muldivDigits: [1, 1] }), onlyKind("large", { largeDigits: [4, 15] })];
  configs.forEach((s) => {
    for (let i = 0; i < 6000; i++) {
      const q = Q.generate("estim", s), opts = Q.options(q);
      checkOptions(q, opts);
      const values = opts.map((o) => {
        const v = Number(o.label.replace(/,/g, ""));
        ok(isFinite(v) && v > 0, "a positive number: " + o.label);
        return v;
      });
      eq(new Set(values).size, 4, "values differ");
      const gaps = values.map((v) => Math.abs(v - q.answer));
      const best = opts.findIndex((o) => o.correct);
      gaps.forEach((g, k) => { if (k !== best) ok(g > gaps[best], `${opts[k].label} is not closer than ${opts[best].label} to ${q.answer}`); });
      ok(gaps[best] <= 0.051 * q.answer, "the correct option is within about 5%");
    }
  });
});

test("estimation scoring: intervals, closeness and tolerance", () => {
  eq(Q.scoreInterval(300, 420, 337), 300 / 420);
  eq(Q.scoreInterval(337, 420, 337), 337 / 420); eq(Q.scoreInterval(300, 337, 337), 300 / 337); eq(Q.scoreInterval(17, 17, 17), 1);
  eq(Q.scoreInterval(338, 420, 337), 0); eq(Q.scoreInterval(300, 336, 337), 0);
  eq(Q.scoreInterval(0, 420, 337), 0, "a lower bound of 0 scores 0");
  eq(Q.scoreInterval(420, 300, 337), 0); eq(Q.scoreInterval(0, 0, 5), 0);
  eq(Q.scoreInterval(30, 60, 42), 0.5);
  eq(Q.scoreClose(100, 100, 20), 1); near(Q.scoreClose(110, 100, 20), 0.5, 1e-12); near(Q.scoreClose(95, 100, 20), 0.75, 1e-12);
  eq(Q.scoreClose(120, 100, 20), 0); eq(Q.scoreClose(130, 100, 20), 0); eq(Q.scoreClose(0, 100, 20), 0); near(Q.scoreClose(90, 100, 20), 0.5, 1e-12);
  near(Q.scoreClose(105, 100, 10), 0.5, 1e-12);
  ok(Q.withinTol(105, 100, 5)); ok(Q.withinTol(95, 100, 5)); ok(!Q.withinTol(94.9, 100, 5)); ok(!Q.withinTol(105.1, 100, 5));
  ok(Q.withinTol(100, 100, 0.1)); ok(!Q.withinTol(null, 100, 5)); ok(!Q.withinTol(undefined, 100, 5));
  ok(Q.withinTol(17, 17, 5)); ok(!Q.withinTol(18, 17, 5)); ok(Q.withinTol(0.3, 0.296, 5));
});

/* ====================================================================
 * settings.js
 * ==================================================================== */

test("settings: defaults and built-in presets are valid and match what was agreed", () => {
  S.MODES.forEach((mode) => {
    eq(S.validate(mode, S.defaults(mode)).length, 0, mode + " defaults");
    S.builtins[mode].forEach((p) => { eq(S.validate(mode, p.settings).length, 0); eq(JSON.stringify(S.sanitize(mode, p.settings)), JSON.stringify(p.settings)); });
  });
  const a = S.defaults("arith");
  eq(JSON.stringify([a.addA, a.addB, a.mulA, a.mulB, a.time]), "[[2,100],[2,100],[2,12],[2,100],120]");
  ok(a.add && a.sub && a.mul && a.div && !a.fractions && !a.decimals && a.style === "auto" && a.qtype === "free");
  eq(S.builtins.arith[0].name, "Zetamac default");
  const c = S.defaults("conv");
  eq(JSON.stringify([c.num, c.den, c.places]), "[[1,10],[2,99],4]"); ok(c.f2d && !c.d2f);
  const e = S.defaults("estim");
  eq(e.count, 18); eq(e.perQ, 60); eq(e.time, 0); eq(S.flow("estim", e), "interval");
  ok(e.muldiv && e.large && e.power && e.visual && e.path);
  eq(S.builtins.estim[0].name, "Intervals, 18 questions");
});

test("settings: sanitize repairs anything read back from storage", () => {
  const d = S.defaults("arith");
  eq(JSON.stringify(S.sanitize("arith", null)), JSON.stringify(d));
  eq(JSON.stringify(S.sanitize("arith", "junk")), JSON.stringify(d));
  eq(JSON.stringify(S.sanitize("arith", {})), JSON.stringify(d));
  const s = S.sanitize("arith", { add: "yes", addA: [1], addB: [3, "x"], mulA: "no", style: "weird", qtype: "mc", time: "12a", count: null, extra: 5, scoring: "1-1", perQ: NaN });
  eq(s.add, true); eq(JSON.stringify(s.addA), "[2,100]"); eq(JSON.stringify(s.addB), '[3,"x"]'); eq(JSON.stringify(s.mulA), "[2,12]");
  eq(s.style, "auto"); eq(s.qtype, "mc"); eq(s.time, "12a"); eq(s.count, 0); eq(s.extra, undefined); eq(s.scoring, "1-1"); eq(s.perQ, 0);
  eq(Object.keys(s).join(), Object.keys(d).join(), "same keys in the same order");
  const e = S.sanitize("estim", { freeScoring: "close", tolerance: 2.5, cutoff: "abc" });
  eq(e.freeScoring, "close"); eq(e.tolerance, 2.5); eq(e.cutoff, "abc");
  [7, 0, "3", 2.5, null].forEach((v) => eq(S.sanitize("conv", { places: v }).places, 4, "decimal places " + v));
  eq(S.sanitize("conv", { places: 2 }).places, 2);
});

test("settings: invalid values are reported on the right field", () => {
  const fieldsOf = (mode, over) => S.validate(mode, Object.assign(S.defaults(mode), over)).map((e) => e.field).sort().join();
  // mental math
  eq(fieldsOf("arith", { add: false, sub: false, mul: false, div: false }), "ops");
  eq(fieldsOf("arith", { addA: ["", 100] }), "addA"); eq(fieldsOf("arith", { addA: [100, 2] }), "addA"); eq(fieldsOf("arith", { addB: [2.5, 3] }), "addB");
  eq(fieldsOf("arith", { addA: [2, 1000001] }), "addA"); eq(fieldsOf("arith", { addA: [-1, 5] }), "addA"); eq(fieldsOf("arith", { addA: ["2", 5] }), "addA");
  eq(fieldsOf("arith", { addA: [5, 5] }), ""); eq(fieldsOf("arith", { addA: [0, 0] }), "");
  eq(fieldsOf("arith", { mulA: [0, 0] }), "mulA", "division can't use a range of only 0");
  eq(fieldsOf("arith", { mulA: [0, 0], div: false }), "");
  eq(fieldsOf("arith", { mulA: [0, 5] }), "");
  eq(fieldsOf("arith", { addA: ["x", "y"], add: false, sub: false }), "", "unused ranges are not checked");
  eq(fieldsOf("arith", { mulB: [9, 3], mul: false, div: false }), "");
  eq(fieldsOf("arith", { addA: [9, 3], addB: ["", ""], mulA: [3, 2], mulB: ["a", 1] }), "addA,addB,mulA,mulB");
  // limits (shared by every mode)
  [-1, "abc", 1.5, 86401, "", null].forEach((v) => eq(fieldsOf("arith", { time: v }), "time", "time " + v));
  [0, 1, 86400].forEach((v) => eq(fieldsOf("conv", { time: v }), ""));
  eq(fieldsOf("estim", { count: 10001 }), "count"); eq(fieldsOf("estim", { count: 0, time: 0, perQ: 0 }), "", "no limits at all is allowed");
  eq(fieldsOf("conv", { perQ: "x" }), "perQ"); eq(fieldsOf("conv", { perQ: 3601 }), "perQ"); eq(fieldsOf("conv", { time: "", count: "", perQ: "" }), "count,perQ,time");
  // conversions
  eq(fieldsOf("conv", { f2d: false, d2f: false }), "dirs");
  eq(fieldsOf("conv", { num: [5, 10], den: [2, 4] }), "den"); eq(fieldsOf("conv", { num: [0, 10] }), "num"); eq(fieldsOf("conv", { den: [2, 10000] }), "den");
  eq(fieldsOf("conv", { den: [1, 99] }), "", "a denominator range starting at 1 is fine");
  eq(fieldsOf("conv", { places: 6 }), "places"); eq(fieldsOf("conv", { places: 0 }), "places");
  eq(fieldsOf("conv", { num: [1, 1], den: [50, 99], places: 1 }), "den"); eq(fieldsOf("conv", { num: [1, 1], den: [50, 99], places: 2 }), "");
  eq(fieldsOf("conv", { num: [9, 3], den: [2, 4] }), "num", "the fit is only checked once the ranges are valid");
  const msg = (mode, over) => S.validate(mode, Object.assign(S.defaults(mode), over))[0].message;
  ok(/smaller than the denominator/.test(msg("conv", { num: [5, 10], den: [2, 4] })));
  ok(/rounds to 0 or 1/.test(msg("conv", { num: [1, 1], den: [50, 99], places: 1 })));
  ok(/can't be larger/.test(msg("arith", { addA: [100, 2] }))); ok(/whole numbers/.test(msg("arith", { addA: ["", 2] })));
  // estimation
  eq(fieldsOf("estim", { muldiv: false, large: false, power: false, visual: false, path: false }), "types");
  eq(fieldsOf("estim", { muldivDigits: [0, 3] }), "muldivDigits"); eq(fieldsOf("estim", { muldivDigits: [1, 9] }), "muldivDigits");
  eq(fieldsOf("estim", { largeDigits: [3, 12] }), "largeDigits"); eq(fieldsOf("estim", { largeDigits: [6, 16] }), "largeDigits");
  eq(fieldsOf("estim", { powerExp: [1, 5] }), "powerExp"); eq(fieldsOf("estim", { powerExp: [2, 31] }), "powerExp");
  eq(fieldsOf("estim", { visualGrid: [1, 5] }), "visualGrid"); eq(fieldsOf("estim", { visualGrid: [6, 21] }), "visualGrid");
  eq(fieldsOf("estim", { pathTurns: [0, 3] }), "pathTurns"); eq(fieldsOf("estim", { pathTurns: [3, 21] }), "pathTurns");
  eq(fieldsOf("estim", { pathScale: [0, 5] }), "pathScale"); eq(fieldsOf("estim", { pathScale: [5, 100001] }), "pathScale");
  eq(fieldsOf("estim", { pathTurns: [9, 2], path: false }), "", "unticked types are not checked");
  [0, 51, "x", -5, ""].forEach((v) => eq(fieldsOf("estim", { style: "auto", tolerance: v }), "tolerance", "tolerance " + v));
  [0.1, 5, 50, 2.5].forEach((v) => eq(fieldsOf("estim", { style: "auto", tolerance: v }), ""));
  eq(fieldsOf("estim", { tolerance: "x" }), "", "tolerance only matters with auto submit");
  eq(fieldsOf("estim", { style: "auto", qtype: "mc", tolerance: "x" }), "");
  [0, "x", -1, 1001].forEach((v) => eq(fieldsOf("estim", { freeScoring: "close", cutoff: v }), "cutoff"));
  eq(fieldsOf("estim", { freeScoring: "close", cutoff: 20 }), ""); eq(fieldsOf("estim", { cutoff: "x" }), "", "cutoff only matters with closeness scoring");
});

test("settings: how answers are taken, and what the history plots", () => {
  const f = (mode, over) => S.flow(mode, Object.assign(S.defaults(mode), over));
  eq(f("arith", {}), "auto"); eq(f("arith", { style: "manual" }), "manual"); eq(f("arith", { qtype: "mc" }), "mc"); eq(f("arith", { style: "manual", qtype: "mc" }), "mc");
  eq(f("conv", { style: "manual" }), "manual");
  eq(f("estim", {}), "interval"); eq(f("estim", { freeScoring: "close" }), "close"); eq(f("estim", { style: "auto" }), "auto"); eq(f("estim", { qtype: "mc", style: "auto" }), "mc");
  const m = (mode, over) => S.metric(mode, Object.assign(S.defaults(mode), over));
  eq(m("arith", {}), "score"); eq(m("arith", { time: 0, count: 20 }), "time"); eq(m("arith", { time: 60, count: 20 }), "score");
  eq(m("arith", { time: 0, count: 20, perQ: 5 }), "score"); eq(m("arith", { time: 0, count: 20, style: "manual" }), "score"); eq(m("arith", { time: 0, count: 0 }), "score");
  eq(m("estim", {}), "score"); eq(m("estim", { style: "auto", perQ: 0 }), "time");
});

/* ====================================================================
 * engine.js
 * ==================================================================== */

// The text a person would type for the current question.
function rightAnswer(r) {
  const q = r.q;
  if (q.input === "digits") return q.answerText.slice(2);
  if (q.input === "number") return String(q.answer);
  return q.answerText;
}
function wrongAnswer(r) {
  const q = r.q;
  if (q.input === "exact") return plusOne(q);
  if (q.input === "digits") return U.fixedStr(q.target === 1 ? 2 : q.target - 1, q.places).slice(2);
  if (q.input === "fraction") return `${q.d}/${q.n}`;
  return String(q.answer * 3);
}

test("round: auto submit moves on only when the answer is right, and ends when time is up", () => {
  const s = arithSettings({ time: 120 });
  const r = E.create("arith", s, 1000);
  eq(r.flow, "auto"); ok(r.q && !r.finished && r.options === null);
  let t = 1000;
  for (let i = 0; i < 40; i++) {
    const before = r.q.text;
    ok(!r.type(wrongAnswer(r), t), "a wrong answer does nothing");
    ok(!r.type("", t)); ok(!r.type("abc", t));
    eq(r.q.text, before); eq(r.score, i);
    ok(r.type(rightAnswer(r), (t += 1500)), "the right answer moves on");
    eq(r.score, i + 1); eq(r.done, i + 1);
  }
  eq(r.tick(1000 + 119999, ""), null);
  eq(r.timeLeft(1000 + 60000), 60); eq(r.qTimeLeft(5000), null);
  eq(r.tick(1000 + 120000, ""), "finished");
  ok(r.finished && r.completed); eq(r.endReason, "time"); eq(r.seconds, 120); eq(r.score, 40); eq(r.right, 40); eq(r.wrong, 0);
  eq(r.q, null);
  ok(!r.type("5", 999999), "nothing counts after the end");
  eq(r.log.length, 41, "40 answers and the question left unanswered");
  eq(r.log[40].status, "left"); eq(r.log[0].status, "right"); eq(r.log[0].points, 1);
  eq(r.tick(999999, ""), "finished");
});

test("round: a late tick still ends the round at exactly the time limit", () => {
  const r = E.create("arith", arithSettings({ time: 30 }), 0);
  eq(r.tick(95000, ""), "finished");
  eq(r.seconds, 30); eq(r.elapsed(200000), 30); eq(r.timeLeft(95000), 0);
});

test("round: a set number of questions ends the round, and the time taken is kept", () => {
  const r = E.create("arith", arithSettings({ time: 0, count: 5 }), 0);
  for (let i = 0; i < 5; i++) { ok(!r.finished); eq(r.timeLeft(i * 2000), null); ok(r.type(rightAnswer(r), (i + 1) * 2000)); }
  ok(r.finished && r.completed); eq(r.endReason, "count"); eq(r.seconds, 10); eq(r.score, 5); eq(r.log.length, 5);
  eq(S.metric("arith", r.settings), "time");
});

test("round: with no limits it runs until End is pressed", () => {
  const r = E.create("arith", arithSettings({ time: 0, count: 0 }), 0);
  eq(r.tick(1e9, ""), null); ok(!r.finished);
  ok(r.type(rightAnswer(r), 1e9 + 5));
  r.end(1e9 + 10);
  ok(r.finished && r.completed, "counts for the history"); eq(r.endReason, "ended"); eq(r.score, 1);
  const empty = E.create("arith", arithSettings({ time: 0, count: 0 }), 0);
  empty.end(500);
  ok(empty.finished && !empty.completed, "an empty round is not kept");
  const early = E.create("arith", arithSettings({ time: 120 }), 0);
  early.type(rightAnswer(early), 100); early.end(2000);
  ok(early.finished && !early.completed, "ending a timed round early is not kept"); eq(early.seconds, 2);
  const early2 = E.create("arith", arithSettings({ time: 0, count: 10 }), 0);
  early2.type(rightAnswer(early2), 100); early2.end(2000);
  ok(!early2.completed);
});

test("round: manual submit scores 1 / 0 or 1 / -1, and unreadable input is not scored", () => {
  [["10", 0], ["1-1", -1]].forEach(([scoring, penalty]) => {
    ["arith", "conv"].forEach((mode) => {
      const s = Object.assign(S.defaults(mode), { style: "manual", scoring, time: 0, count: 6, d2f: true, fractions: true, decimals: true });
      const r = E.create(mode, s, 0);
      eq(r.flow, "manual");
      ok(!r.type(rightAnswer(r), 1), "typing alone does not submit");
      eq(r.submit("", 1).ok, false); eq(r.submit("abc", 1).ok, false); eq(r.submit("3/", 1).ok, false);
      eq(r.done, 0);
      let expected = 0;
      for (let i = 0; i < 6; i++) {
        const good = i % 2 === 0;
        const res = r.submit(good ? rightAnswer(r) : wrongAnswer(r), 10 + i);
        ok(res.ok); eq(res.points, good ? 1 : penalty); eq(res.status, good ? "right" : "wrong");
        expected += good ? 1 : penalty;
        eq(r.score, expected);
      }
      ok(r.finished && r.completed); eq(r.right, 3); eq(r.wrong, 3); eq(r.done, 6);
      eq(r.submit("5", 100).ok, false);
    });
  });
});

test("round: multiple choice", () => {
  [["10", 0], ["1-1", -1]].forEach(([scoring, penalty]) => {
    S.MODES.forEach((mode) => {
      const s = Object.assign(S.defaults(mode), { qtype: "mc", scoring, time: 0, count: 8, perQ: 0 });
      const r = E.create(mode, s, 0);
      eq(r.flow, "mc"); eq(r.options.length, 4);
      ok(!r.choose(4, 1) && !r.choose(-1, 1) && !r.choose(undefined, 1)); eq(r.done, 0);
      ok(!r.type("5", 1)); eq(r.submit("5", 1).ok, false);
      let expected = 0;
      for (let i = 0; i < 8; i++) {
        const good = i % 3 !== 0;
        const idx = r.options.findIndex((o) => o.correct === good);
        ok(r.choose(idx, 5 + i));
        expected += good ? 1 : penalty;
        eq(r.score, expected);
      }
      ok(r.finished); eq(r.options, null); eq(r.right, 5); eq(r.wrong, 3);
    });
  });
});

test("round: the question timer moves on, and running out of time never costs a point", () => {
  const s = arithSettings({ style: "manual", scoring: "1-1", time: 0, count: 0, perQ: 10 });
  const r = E.create("arith", s, 0);
  eq(r.qTimeLeft(4000), 6);
  eq(r.tick(9999, ""), null);
  eq(r.tick(10000, ""), "advanced");
  eq(r.timeouts, 1); eq(r.done, 1); eq(r.score, 0); eq(r.log[0].status, "timeout");
  eq(r.qTimeLeft(10000), 10, "the next question gets a fresh timer");
  // a right answer sitting in the box when the timer runs out still counts
  eq(r.tick(20000, rightAnswer(r)), "advanced");
  eq(r.score, 1); eq(r.right, 1); eq(r.log[1].status, "right");
  // a wrong answer in the box is not punished
  eq(r.tick(30000, wrongAnswer(r)), "advanced");
  eq(r.score, 1); eq(r.wrong, 0); eq(r.timeouts, 2); eq(r.log[2].status, "timeout"); eq(r.log[2].points, 0);
  // answering resets the timer
  ok(r.submit(rightAnswer(r), 35000).ok);
  eq(r.tick(44999, ""), null); eq(r.tick(45000, ""), "advanced");
  // a very late tick handles one question at a time and keeps going
  eq(r.tick(500000, ""), "advanced"); eq(r.qTimeLeft(500000), 10);
  eq(r.done, r.right + r.wrong + r.timeouts);
});

test("round: the question timer with auto submit and with a question count", () => {
  const r = E.create("arith", arithSettings({ time: 0, count: 3, perQ: 5 }), 0);
  ok(r.type(rightAnswer(r), 1000));
  eq(r.tick(5999, rightAnswer(r)), null);
  eq(r.tick(6000, "12345"), "advanced"); eq(r.timeouts, 1);
  eq(r.tick(11000, ""), "finished", "timeouts count towards the number of questions");
  ok(r.completed); eq(r.endReason, "count"); eq(r.score, 1); eq(r.done, 3); eq(r.log.length, 3);
});

test("round: when the round clock runs out, a right answer in the box counts and a wrong one is ignored", () => {
  const a = E.create("arith", arithSettings({ style: "manual", scoring: "1-1", time: 10 }), 0);
  eq(a.tick(10000, rightAnswer(a)), "finished");
  eq(a.score, 1); eq(a.log.length, 1); eq(a.log[0].status, "right");
  const b = E.create("arith", arithSettings({ style: "manual", scoring: "1-1", time: 10 }), 0);
  eq(b.tick(10000, wrongAnswer(b)), "finished");
  eq(b.score, 0); eq(b.wrong, 0); eq(b.log.length, 1); eq(b.log[0].status, "left");
  const c = E.create("estim", estimSettings({ time: 10, perQ: 0 }), 0);
  const truth = c.q.answer;
  eq(c.tick(10000, { lo: String(truth * 0.8), hi: String(truth * 1.25) }), "finished");
  near(c.score, 0.64, 1e-9);
});

test("round: interval scoring", () => {
  const r = E.create("estim", estimSettings({ count: 6, perQ: 0 }), 0);
  eq(r.flow, "interval"); ok(r.fractional);
  [null, undefined, "", "5", {}, { lo: "", hi: "5" }, { lo: "5", hi: "" }, { lo: "9", hi: "3" }, { lo: "a", hi: "b" }].forEach((bad) => eq(r.submit(bad, 1).ok, false));
  eq(r.done, 0);
  let t = r.q.answer;
  let res = r.submit({ lo: String(t * 0.5), hi: String(t * 2) }, 2);
  ok(res.ok); near(res.points, 0.25, 1e-9);
  t = r.q.answer;
  res = r.submit({ lo: String(t), hi: String(t) }, 3);
  near(res.points, 1, 1e-12, "an exact range scores 1");
  t = r.q.answer;
  eq(r.submit({ lo: String(t * 1.01), hi: String(t * 2) }, 4).points, 0, "a miss scores 0");
  t = r.q.answer;
  eq(r.submit({ lo: "0", hi: String(t * 2) }, 5).points, 0, "a lower bound of 0 scores 0");
  t = r.q.answer;
  eq(r.submit({ lo: String(t * 0.1), hi: String(t * 0.99) }, 6).points, 0);
  t = r.q.answer;
  near(r.submit({ lo: ` ${U.commas(String(t * 0.9))} `, hi: ` ${U.commas(String(t * 1.2))}` }, 7).points, 0.75, 1e-9, "commas and spaces are fine");
  ok(r.finished && r.completed); eq(r.done, 6); eq(r.right, 3); eq(r.wrong, 3);
  near(r.score, 0.25 + 1 + 0.75, 1e-9);
  ok(/ to /.test(r.log[0].yours));
});

test("round: closeness scoring", () => {
  const r = E.create("estim", estimSettings({ freeScoring: "close", cutoff: 20, count: 4, perQ: 0 }), 0);
  eq(r.flow, "close"); ok(r.fractional);
  eq(r.submit("", 1).ok, false); eq(r.submit("abc", 1).ok, false); eq(r.submit({ lo: "1", hi: "2" }, 1).ok, false);
  near(r.submit(String(r.q.answer), 1).points, 1, 1e-12);
  near(r.submit(String(r.q.answer * 1.1), 2).points, 0.5, 1e-9);
  near(r.submit(String(r.q.answer * 0.95), 3).points, 0.75, 1e-9);
  eq(r.submit(String(r.q.answer * 1.5), 4).points, 0);
  ok(r.finished); near(r.score, 2.25, 1e-9); eq(r.right, 3); eq(r.wrong, 1);
});

test("round: estimation with auto submit accepts anything inside the tolerance", () => {
  const r = E.create("estim", estimSettings({ style: "auto", tolerance: 5, count: 0, time: 0, perQ: 0 }), 0);
  eq(r.flow, "auto"); ok(!r.fractional);
  for (let i = 0; i < 300; i++) {
    const t = r.q.answer;
    ok(!r.type(String(t * 1.06), i), "6% off is outside a 5% tolerance");
    ok(!r.type(String(t * 0.94), i));
    ok(!r.type("", i)); ok(!r.type(".", i));
    ok(r.type(String(t * (i % 2 ? 1.049 : 0.951)), i), "4.9% off is inside");
  }
  eq(r.score, 300);
});

test("round: conversions with auto submit take the digits typed after 0.", () => {
  const r = E.create("conv", convSettings({ d2f: true, time: 0, count: 0 }), 0);
  const kinds = {};
  for (let i = 0; i < 400; i++) {
    const q = r.q;
    kinds[q.kind] = true;
    if (q.kind === "f2d") {
      const digits = q.answerText.slice(2);
      // Typing the digits one at a time never moves on early, even when the rest are zeros
      // (0.25 is not taken for 0.2500), so zeros typed afterwards can't land in the next question.
      for (let k = 1; k < digits.length; k++) eq(r.type(digits.slice(0, k), i), false, `typing "${digits.slice(0, k)}" for ${q.answerText}`);
      eq(r.type(digits + "0", i), false, "one digit too many");
      if (i % 2) ok(r.type(digits, i), "all the digits"); else ok(r.type("0." + digits, i), "the whole decimal");
      eq(r.log[r.log.length - 1].yours, q.answerText);
    } else {
      ok(!r.type(`${q.n}`, i)); ok(!r.type(`${q.n}/`, i));
      ok(r.type(`${q.n * 2}/${q.d * 2}`, i), "an unsimplified fraction is accepted");
    }
    ok(r.q !== q);
  }
  eq(Object.keys(kinds).length, 2); eq(r.score, 400);
  // With manual submit there is no doubt about when the answer is finished, so 0.25 is fine for 0.2500.
  const m = E.create("conv", convSettings({ num: [1, 1], den: [4, 4], style: "manual", time: 0, count: 3 }), 0);
  eq(m.q.answerText, "0.2500");
  eq(m.submit("25", 1).points, 1); eq(m.submit("2500", 2).points, 1); eq(m.submit("0.25", 3).points, 1);
  const a = E.create("conv", convSettings({ num: [1, 1], den: [4, 4], time: 0, count: 0 }), 0);
  ok(!a.type("25", 1) && !a.type("250", 1) && !a.type("0.25", 1) && !a.type("25000", 1)); ok(a.type("2500", 1)); ok(a.type("0.2500", 2)); ok(a.type(".2500", 3));
});

test("round: the same problem is not shown twice in a row when others are possible", () => {
  const r = E.create("arith", arithSettings({ addA: [2, 3], addB: [2, 3], sub: false, mul: false, div: false, time: 0 }), 0);
  let prev = r.q.text;
  for (let i = 0; i < 3000; i++) {
    r.type(rightAnswer(r), i);
    ok(r.q.text !== prev, "repeat of " + prev);
    prev = r.q.text;
  }
  // if only one problem is possible, repeating it is fine
  const one = E.create("arith", arithSettings({ addA: [5, 5], addB: [7, 7], sub: false, mul: false, div: false, time: 0 }), 0);
  for (let i = 0; i < 20; i++) { eq(one.q.text, "5 + 7"); ok(one.type("12", i)); }
});

test("round: review entries are complete", () => {
  const r = E.create("estim", estimSettings({ count: 30, perQ: 0 }), 0);
  for (let i = 0; i < 30; i++) r.submit({ lo: String(r.q.answer * 0.9), hi: String(r.q.answer * 1.1) }, i);
  eq(r.log.length, 30);
  r.log.forEach((e) => {
    ok(typeof e.question === "string" && e.question.length > 0);
    ok(typeof e.answer === "string" && e.answer.length > 0);
    ok(e.eq === null || e.eq === APPROX);
    ok(typeof e.yours === "string" && typeof e.points === "number" && e.status === "scored");
  });
});

test("round: thousands of random rounds keep their counts consistent and never crash", () => {
  const variants = [];
  S.MODES.forEach((mode) => {
    ["auto", "manual"].forEach((style) => ["free", "mc"].forEach((qtype) => ["10", "1-1"].forEach((scoring) => ["interval", "close"].forEach((freeScoring) => {
      [[0, 0, 0], [30, 0, 0], [0, 7, 0], [0, 0, 3], [20, 5, 2], [0, 4, 1]].forEach(([time, count, perQ]) => {
        variants.push({ mode, s: Object.assign(S.defaults(mode), { style, qtype, scoring, time, count, perQ, fractions: true, decimals: true, d2f: true }, mode === "estim" ? { freeScoring } : {}) });
      });
    }))));
  });
  variants.forEach(({ mode, s }) => {
    eq(S.validate(mode, s).length, 0);
    let t = 0;
    const r = E.create(mode, s, t);
    for (let step = 0; step < 120 && !r.finished; step++) {
      t += U.randInt(0, 1500);
      const act = U.randInt(0, 9);
      const good = U.chance(0.6);
      let pendingText = "";
      if (r.flow === "auto") { if (act < 7) r.type(good ? rightAnswer(r) : wrongAnswer(r), t); }
      else if (r.flow === "mc") { if (act < 7) r.choose(U.randInt(0, 4), t); }
      else if (r.flow === "interval") {
        const a = r.q.answer, pair = good ? { lo: String(a * 0.9), hi: String(a * 1.1) } : U.pick([{ lo: String(a * 2), hi: String(a * 3) }, { lo: "", hi: "" }, { lo: "0", hi: String(a) }, { lo: "x", hi: "1" }]);
        if (act < 6) r.submit(pair, t); else pendingText = pair;
      } else {
        const text = good ? rightAnswer(r) : U.pick([wrongAnswer(r), "", "abc", "/"]);
        if (act < 6) r.submit(text, t); else pendingText = text;
      }
      r.tick(t, pendingText);
      ok(isFinite(r.score), "score is a number");
      eq(r.done, r.right + r.wrong + r.timeouts, "every finished question is counted once");
      if (s.count > 0) ok(r.done <= s.count, "never more questions than asked for");
      if (!r.fractional) ok(Number.isInteger(r.score));
      if (r.flow === "auto" || s.scoring === "10" || r.fractional) ok(r.score >= 0, "no negative score without a penalty");
      if (r.fractional) ok(r.score <= r.done + 1e-9);
      else ok(r.score <= r.right && r.score >= -r.wrong);
      ok(r.finished ? r.q === null : !!r.q);
      if (r.flow === "mc" && !r.finished) eq(r.options.length, 4);
    }
    if (!r.finished) r.end(t + 1);
    ok(r.finished && r.q === null && r.seconds >= 0);
    if (s.time > 0) ok(r.seconds <= s.time + 1e-9, "never longer than the time limit");
    eq(r.log.filter((e) => e.status !== "left").length, r.done);
    ok(r.log.filter((e) => e.status === "left").length <= 1);
  });
  ok(variants.length > 250);
});

/* ====================================================================
 * store.js
 * ==================================================================== */

function fakeStorage(opts) {
  const o = opts || {};
  const data = {};
  return {
    data,
    getItem: (k) => { if (o.failRead) throw new Error("blocked"); return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
    setItem: (k, v) => { if (o.failWrite && !/check$/.test(k)) throw new Error("full"); data[k] = String(v); },
    removeItem: (k) => { delete data[k]; },
  };
}

test("storage: dark mode and the open tab are remembered", () => {
  const fs = fakeStorage(); store.init(fs);
  eq(JSON.stringify(store.prefs()), '{"dark":false,"mode":"arith"}');
  store.setPrefs({ dark: true, mode: "estim" });
  eq(JSON.stringify(store.prefs()), '{"dark":true,"mode":"estim"}');
  store.init(fs);
  eq(store.prefs().mode, "estim", "still there after a reload");
  fs.data["mm1:prefs"] = '{"dark":"yes","mode":"nonsense"}';
  eq(JSON.stringify(store.prefs()), '{"dark":true,"mode":"arith"}');
  fs.data["mm1:prefs"] = "{not json";
  eq(JSON.stringify(store.prefs()), '{"dark":false,"mode":"arith"}');
  fs.data["mm1:prefs"] = "null";
  eq(store.prefs().dark, false);
});

test("storage: presets are saved for each mode, with checks on the name", () => {
  const fs = fakeStorage(); store.init(fs);
  eq(store.presets("arith").length, 0);
  eq(store.addPreset("arith", "", S.defaults("arith")).ok, false);
  eq(store.addPreset("arith", "   ", S.defaults("arith")).ok, false);
  eq(store.addPreset("arith", "x".repeat(41), S.defaults("arith")).ok, false);
  eq(store.addPreset("arith", "zetamac DEFAULT", S.defaults("arith")).ok, false, "can't reuse a built-in name");
  const a = store.addPreset("arith", "  Quick   sixty ", arithSettings({ time: 60 }));
  ok(a.ok); eq(a.preset.name, "Quick sixty"); eq(a.preset.settings.time, 60);
  eq(store.addPreset("arith", "quick sixty", S.defaults("arith")).ok, false, "names are unique whatever the capitals");
  const b = store.addPreset("arith", "Decimals", arithSettings({ decimals: true }));
  ok(b.ok && b.preset.id !== a.preset.id);
  eq(store.presets("arith").map((p) => p.name).join(), "Quick sixty,Decimals");
  eq(store.presets("conv").length, 0, "presets belong to one mode");
  ok(store.addPreset("conv", "Quick sixty", S.defaults("conv")).ok, "the same name is fine in another mode");
  ok(store.addPreset("estim", "<b>bold</b> & \"quotes\"", S.defaults("estim")).ok, "any characters are allowed");
  store.init(fs);
  eq(store.presets("arith").length, 2, "still there after a reload");
  eq(store.presets("arith")[0].settings.time, 60);
  // a saved preset with damaged settings is repaired, not dropped
  fs.data["mm1:presets:arith"] = JSON.stringify([{ id: "c1", name: "Odd", settings: { time: "soon", addA: 5 } }, { name: "no id" }, null, 7]);
  const list = store.presets("arith");
  eq(list.length, 1); eq(list[0].settings.time, "soon"); eq(JSON.stringify(list[0].settings.addA), "[2,100]");
  fs.data["mm1:presets:arith"] = '{"not":"a list"}';
  eq(store.presets("arith").length, 0);
});

test("storage: each preset has its own history, and deleting the preset deletes it", () => {
  const fs = fakeStorage(); store.init(fs);
  const a = store.addPreset("arith", "A", S.defaults("arith")).preset, b = store.addPreset("arith", "B", S.defaults("arith")).preset;
  store.addHistory("arith", a.id, { t: 1, score: 40, secs: 120, right: 40, wrong: 0, n: 40 });
  store.addHistory("arith", a.id, { t: 2, score: 44, secs: 120, right: 44, wrong: 0, n: 44 });
  store.addHistory("arith", b.id, { t: 3, score: 7, secs: 60, right: 7, wrong: 0, n: 7 });
  store.addHistory("arith", "zetamac", { t: 4, score: 51, secs: 120, right: 51, wrong: 0, n: 51 });
  eq(store.history("arith", a.id).map((h) => h.score).join(), "40,44");
  eq(store.history("arith", b.id).length, 1); eq(store.history("arith", "zetamac").length, 1); eq(store.history("conv", a.id).length, 0);
  store.deletePreset("arith", a.id);
  eq(store.presets("arith").map((p) => p.name).join(), "B");
  eq(store.history("arith", a.id).length, 0, "its history went with it");
  eq(store.history("arith", b.id).length, 1, "other histories are untouched");
  store.clearHistory("arith", b.id);
  eq(store.history("arith", b.id).length, 0); eq(store.history("arith", "zetamac").length, 1);
  for (let i = 0; i < 520; i++) store.addHistory("arith", "zetamac", { t: i, score: i, secs: 1 });
  const h = store.history("arith", "zetamac");
  eq(h.length, 500, "only the latest 500 rounds are kept"); eq(h[499].score, 519);
  fs.data["mm1:history:arith:zetamac"] = JSON.stringify([{ score: 5, secs: 2 }, { score: "x", secs: 2 }, null, { score: 3 }, { score: 9, secs: 1 }]);
  eq(store.history("arith", "zetamac").map((x) => x.score).join(), "5,9", "damaged entries are skipped");
});

test("storage: the settings last on screen come back", () => {
  const fs = fakeStorage(); store.init(fs);
  eq(store.current("arith"), null);
  store.setCurrent("arith", { presetId: null, baseId: "zetamac", settings: arithSettings({ time: 45, addA: ["", 9] }) });
  const c = store.current("arith");
  eq(c.presetId, null); eq(c.baseId, "zetamac"); eq(c.settings.time, 45); eq(JSON.stringify(c.settings.addA), '["",9]');
  store.setCurrent("conv", { presetId: "places4", baseId: "places4", settings: S.defaults("conv") });
  eq(store.current("conv").presetId, "places4");
  fs.data["mm1:current:estim"] = '"text"';
  eq(store.current("estim"), null);
  fs.data["mm1:current:estim"] = "[1,2,3]";
  eq(store.current("estim"), null);
});

test("storage: the app still works when the browser refuses to store anything", () => {
  [fakeStorage({ failWrite: true }), { getItem() { throw new Error("no"); }, setItem() { throw new Error("no"); }, removeItem() { throw new Error("no"); } }].forEach((fs) => {
    store.init(fs);
    store.setPrefs({ dark: true, mode: "conv" });
    eq(store.prefs().dark, true, "kept in memory for this visit");
    const p = store.addPreset("conv", "Mine", S.defaults("conv"));
    ok(p.ok);
    store.addHistory("conv", p.preset.id, { t: 1, score: 3, secs: 9 });
    eq(store.history("conv", p.preset.id).length, 1);
    store.deletePreset("conv", p.preset.id);
    eq(store.presets("conv").length, 0); eq(store.history("conv", p.preset.id).length, 0);
  });
  store.init(fakeStorage());
});

/* ====================================================================
 * draw.js
 * ==================================================================== */

test("history plot: one round, many rounds, negative scores, equal scores, decimals", () => {
  const cases = [[58], [44, 47, 45, 50, 49, 53], [-3, -1, 2, 5], [7, 7, 7], [0, 0], [0.42, 1.9, 9.6, 11.4], [0], [-5], [43.2, 41.0, 45.3], Array.from({ length: 60 }, (_, i) => i * 3)];
  cases.forEach((values) => {
    [240, 320, 700, 0, 1200].forEach((w) => {
      const svg = draw.historyPlot(values, w, "score, test");
      ok(svg.startsWith("<svg") && svg.endsWith("</svg>"));
      ok(!/NaN|undefined|Infinity/.test(svg), "no broken numbers for " + values.join());
      eq((svg.match(/<circle/g) || []).length, values.length, "one dot per round");
      eq((svg.match(/<polyline/g) || []).length, values.length > 1 ? 1 : 0);
      eq((svg.match(/class="plot-grid"/g) || []).length, 3);
      const ys = (svg.match(/cy="([-\d.]+)"/g) || []).map((m) => Number(m.slice(4, -1)));
      ys.forEach((y) => ok(y >= 0 && y <= 160, "dot inside the plot: " + y));
      const xs = (svg.match(/cx="([-\d.]+)"/g) || []).map((m) => Number(m.slice(4, -1)));
      xs.forEach((x) => ok(x >= 0 && x <= Math.max(240, w), "dot inside the plot: " + x));
    });
  });
  ok(draw.historyPlot([1, 2], 500, `a "quoted" <caption>`).includes("&lt;caption&gt;"));
});

/* ---------- result ---------- */
U.setRng(null);
console.log(`${passed} passed, ${failures.length} failed  (seed ${SEED}, ${N} random cases per check)`);
failures.forEach((f) => console.log("\nFAILED: " + f));
process.exit(failures.length ? 1 : 0);
