/*
 * util.js
 * Small helpers shared by the rest of the app: random numbers, exact fractions,
 * reading what was typed, and number formatting. Nothing here touches the page.
 */
(function (root) {
  "use strict";
  const MM = (root.MM = root.MM || {});

  const POW10 = [1, 10, 100, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15];

  /* ---------- random numbers (replaceable, so the tests can repeat a run) ---------- */

  let rng = Math.random;

  function setRng(fn) {
    rng = fn || Math.random;
  }

  // A small repeatable random number generator (mulberry32).
  function seeded(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const rand = () => rng();
  const randInt = (lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
  const pick = (list) => list[Math.floor(rng() * list.length)];
  const chance = (p) => rng() < p;

  function shuffle(list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }

  // Picks an index, where index i is chosen in proportion to weights[i].
  function weighted(weights) {
    let total = 0;
    for (let i = 0; i < weights.length; i++) total += weights[i];
    let r = rng() * total;
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i];
      if (r < 0) return i;
    }
    return weights.length - 1;
  }

  /* ---------- exact fractions: { n: numerator, d: denominator }, always reduced ---------- */

  function gcd(a, b) {
    a = Math.abs(a);
    b = Math.abs(b);
    while (b) {
      const t = a % b;
      a = b;
      b = t;
    }
    return a;
  }

  const lcm = (a, b) => (a / gcd(a, b)) * b;

  function frac(n, d) {
    if (d === undefined) d = 1;
    if (d < 0) {
      n = -n;
      d = -d;
    }
    const g = gcd(n, d) || 1;
    return { n: n / g, d: d / g };
  }

  const fAdd = (a, b) => frac(a.n * b.d + b.n * a.d, a.d * b.d);
  const fSub = (a, b) => frac(a.n * b.d - b.n * a.d, a.d * b.d);
  const fMul = (a, b) => frac(a.n * b.n, a.d * b.d);
  const fDiv = (a, b) => frac(a.n * b.d, a.d * b.n);
  const fEq = (a, b) => a.n === b.n && a.d === b.d;
  const fNum = (a) => a.n / a.d;
  const fStr = (a) => (a.d === 1 ? String(a.n) : a.n + "/" + a.d);

  // The whole number k written with p decimal places: fixedStr(4286, 4) is "0.4286".
  function fixedStr(k, p) {
    let s = String(Math.abs(k));
    if (p > 0) {
      while (s.length <= p) s = "0" + s;
      s = s.slice(0, s.length - p) + "." + s.slice(s.length - p);
    }
    return (k < 0 ? "-" : "") + s;
  }

  // The exact decimal text of a fraction, such as "5.35". Returns null if it never ends (like 1/3).
  function decStr(a) {
    let p = 0;
    while (POW10[p] % a.d !== 0) {
      p++;
      if (p >= POW10.length) return null;
    }
    return fixedStr(a.n * (POW10[p] / a.d), p);
  }

  /* ---------- reading typed answers ---------- */

  const MAX_DIGITS = 15;

  // Drops spaces and thousands commas.
  function clean(text) {
    return String(text === null || text === undefined ? "" : text).replace(/[\s,]/g, "");
  }

  // "12", "12.5", ".5" or "5." as an exact fraction. Returns null for anything else.
  function parseDec(text) {
    const s = clean(text);
    if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return null;
    const parts = s.split(".");
    const whole = (parts[0] || "0").replace(/^0+(?=\d)/, "");
    const rest = (parts[1] || "").replace(/0+$/, "");
    if (whole.length + rest.length > MAX_DIGITS) return null;
    return frac(Number(whole + rest), POW10[rest.length]);
  }

  // A whole number, a decimal, or a fraction such as "6/16", as an exact fraction.
  // Returns null if the text is not a finished number (for example "3/" or "").
  function parseExact(text) {
    const s = clean(text);
    const i = s.indexOf("/");
    if (i < 0) return parseDec(s);
    const top = s.slice(0, i);
    const bottom = s.slice(i + 1);
    if (!/^\d+$/.test(top) || !/^\d+$/.test(bottom)) return null;
    if (top.length > MAX_DIGITS || bottom.length > MAX_DIGITS) return null;
    if (Number(bottom) === 0) return null;
    return frac(Number(top), Number(bottom));
  }

  // A plain positive number for the estimation mode. Returns null if it can't be read.
  function parseNumber(text) {
    const s = clean(text);
    if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return null;
    const v = Number(s);
    return isFinite(v) ? v : null;
  }

  /* ---------- writing numbers ---------- */

  function commas(text) {
    const parts = String(text).split(".");
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return parts.join(".");
  }

  const fmtInt = (n) => commas(String(Math.round(n)));

  // The power of ten of a number: 3 for 4812, -2 for 0.047.
  const exp10 = (x) => Number(Math.abs(x).toExponential().split("e")[1]);

  // A readable number with about `sig` significant digits and no exponent.
  function fmtSig(x, sig) {
    if (!isFinite(x)) return "";
    if (x === 0) return "0";
    const e = exp10(x);
    if (e >= sig - 1) {
      const f = Math.pow(10, e - sig + 1);
      return commas(String(Math.round(x / f) * f));
    }
    let s = x.toFixed(Math.min(12, sig - 1 - e));
    if (s.indexOf(".") >= 0) s = s.replace(/0+$/, "").replace(/\.$/, "");
    return commas(s);
  }

  const roundSig = (x, sig) => Number(x.toPrecision(sig));

  // A number the person typed, written back out for the review list.
  function fmtNum(x) {
    let s = String(x);
    if (s.indexOf("e") >= 0) s = x.toFixed(12).replace(/0+$/, "").replace(/\.$/, "");
    return commas(s);
  }

  // A score: whole points as they are, part points with two decimal places.
  function fmtScore(x, fractional) {
    const s = fractional ? x.toFixed(2) : String(x);
    return s.replace("-", "\u2212");
  }

  const fmtSecs = (x) => (x < 100 ? x.toFixed(1) : String(Math.round(x)));

  const digits = (n) => String(Math.round(n)).length;

  function esc(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  MM.util = {
    POW10, setRng, seeded, rand, randInt, pick, chance, shuffle, weighted,
    gcd, lcm, frac, fAdd, fSub, fMul, fDiv, fEq, fNum, fStr, fixedStr, decStr,
    clean, parseDec, parseExact, parseNumber,
    commas, fmtInt, exp10, fmtSig, roundSig, fmtNum, fmtScore, fmtSecs, digits, esc,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = MM;
})(typeof window !== "undefined" ? window : globalThis);
