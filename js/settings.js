/*
 * settings.js
 * The settings of each mode: their default values, the built-in presets,
 * and the checks that run when Start is pressed.
 *
 * The three modes are "arith" (mental math), "conv" (fractions to decimals)
 * and "estim" (estimation).
 */
(function (root) {
  "use strict";
  const MM = (root.MM = root.MM || {});
  const U = MM.util;
  const Q = MM.questions;

  const MODES = ["arith", "conv", "estim"];

  const DEFAULTS = {
    // Zetamac's own default settings.
    arith: {
      add: true, addA: [2, 100], addB: [2, 100],
      sub: true,
      mul: true, mulA: [2, 12], mulB: [2, 100],
      div: true,
      fractions: false, decimals: false,
      style: "auto", qtype: "free", scoring: "10",
      time: 120, count: 0, perQ: 0,
    },
    conv: {
      f2d: true, d2f: false,
      num: [1, 10], den: [2, 99], places: 4,
      style: "auto", qtype: "free", scoring: "10",
      time: 120, count: 0, perQ: 0,
    },
    estim: {
      muldiv: true, muldivDigits: [2, 5],
      large: true, largeDigits: [6, 12],
      power: true, powerExp: [2, 12],
      visual: true, visualGrid: [6, 12],
      path: true, pathTurns: [3, 10], pathScale: [2, 100],
      style: "manual", qtype: "free", freeScoring: "interval", scoring: "10",
      tolerance: 5, cutoff: 20,
      time: 0, count: 18, perQ: 60,
    },
  };

  const CHOICES = {
    style: ["auto", "manual"],
    qtype: ["free", "mc"],
    scoring: ["10", "1-1"],
    freeScoring: ["interval", "close"],
  };

  const copy = (value) => JSON.parse(JSON.stringify(value));
  const defaults = (mode) => copy(DEFAULTS[mode]);

  // The presets that are always there. They can't be deleted.
  const builtins = {
    arith: [{ id: "zetamac", name: "Zetamac default", settings: defaults("arith") }],
    conv: [{ id: "places4", name: "4 places, denominators to 99", settings: defaults("conv") }],
    estim: [{ id: "intervals18", name: "Intervals, 18 questions", settings: defaults("estim") }],
  };

  const isNumber = (v) => typeof v === "number" && isFinite(v);
  const isInt = (v) => isNumber(v) && Math.floor(v) === v;
  // A number box holds a number, or the raw text of an entry that is not a number yet.
  const boxValue = (v) => isNumber(v) || (typeof v === "string" && v.length <= 12);

  // Returns a complete, well-formed settings object, filling gaps from the defaults.
  // Used for anything read back from storage.
  function sanitize(mode, saved) {
    const base = DEFAULTS[mode];
    const src = saved && typeof saved === "object" ? saved : {};
    const out = {};
    Object.keys(base).forEach((key) => {
      const d = base[key];
      const v = src[key];
      if (typeof d === "boolean") out[key] = typeof v === "boolean" ? v : d;
      else if (Array.isArray(d)) out[key] = Array.isArray(v) && v.length === 2 && boxValue(v[0]) && boxValue(v[1]) ? [v[0], v[1]] : d.slice();
      else if (CHOICES[key]) out[key] = CHOICES[key].indexOf(v) >= 0 ? v : d;
      else if (key === "places") out[key] = isInt(v) && v >= 1 && v <= 5 ? v : d; // a dropdown, so it must be one of its options
      else out[key] = boxValue(v) ? v : d;
    });
    return out;
  }

  // How answers are taken in a round:
  //   "auto"      the question moves on as soon as the typed answer is right
  //   "manual"    the answer is typed and submitted (mental math and conversions)
  //   "mc"        multiple choice
  //   "close"     estimation, typed and scored by closeness
  //   "interval"  estimation, a lower and an upper bound
  function flow(mode, s) {
    if (s.qtype === "mc") return "mc";
    if (s.style === "auto") return "auto";
    if (mode === "estim") return s.freeScoring === "close" ? "close" : "interval";
    return "manual";
  }

  // What the history plots. With auto submit, a set number of questions and no clock,
  // the score is always the same, so the time taken is the result that matters.
  function metric(mode, s) {
    return flow(mode, s) === "auto" && s.count > 0 && !(s.time > 0) && !(s.perQ > 0) ? "time" : "score";
  }

  /* ---------- checks ---------- */

  function rangeProblem(pair, lo, hi) {
    if (!isInt(pair[0]) || !isInt(pair[1])) return "Enter two whole numbers.";
    if (pair[0] < lo || pair[0] > hi || pair[1] < lo || pair[1] > hi) return `Use whole numbers from ${lo} to ${U.fmtInt(hi)}.`;
    if (pair[0] > pair[1]) return "The first number can't be larger than the second.";
    return null;
  }

  function wholeProblem(v, lo, hi) {
    return isInt(v) && v >= lo && v <= hi ? null : `Enter a whole number from ${lo} to ${U.fmtInt(hi)}.`;
  }

  // Returns a list of { field, message }. An empty list means the settings are fine.
  function validate(mode, s) {
    const errs = [];
    const add = (field, message) => { if (message) errs.push({ field, message }); };
    const range = (field, lo, hi) => add(field, rangeProblem(s[field], lo, hi));

    if (mode === "arith") {
      if (!s.add && !s.sub && !s.mul && !s.div) add("ops", "Tick at least one operation.");
      if (s.add || s.sub) {
        range("addA", 0, 1000000);
        range("addB", 0, 1000000);
      }
      if (s.mul || s.div) {
        range("mulA", 0, 1000000);
        range("mulB", 0, 1000000);
        if (s.div && !rangeProblem(s.mulA, 0, 1000000) && s.mulA[1] < 1) add("mulA", "Division needs this range to go above 0.");
      }
    }

    if (mode === "conv") {
      if (!s.f2d && !s.d2f) add("dirs", "Tick at least one direction.");
      range("num", 1, 9999);
      range("den", 1, 9999);
      add("places", wholeProblem(s.places, 1, 5));
      if (!errs.some((e) => e.field === "num" || e.field === "den" || e.field === "places") && !Q.convFeasible(s)) {
        if (s.num[0] >= s.den[1]) add("den", "No fraction fits. The numerator has to be smaller than the denominator.");
        else add("den", "Every fraction in these ranges rounds to 0 or 1 at this many decimal places.");
      }
    }

    if (mode === "estim") {
      if (!s.muldiv && !s.large && !s.power && !s.visual && !s.path) add("types", "Tick at least one question type.");
      if (s.muldiv) range("muldivDigits", 1, 8);
      if (s.large) range("largeDigits", 4, 15);
      if (s.power) range("powerExp", 2, 30);
      if (s.visual) range("visualGrid", 2, 20);
      if (s.path) {
        range("pathTurns", 1, 20);
        range("pathScale", 1, 100000);
      }
      const f = flow(mode, s);
      if (f === "auto" && !(isNumber(s.tolerance) && s.tolerance > 0 && s.tolerance <= 50)) add("tolerance", "Enter a tolerance above 0, up to 50.");
      if (f === "close" && !(isNumber(s.cutoff) && s.cutoff > 0 && s.cutoff <= 1000)) add("cutoff", "Enter a cutoff above 0, such as 20.");
    }

    add("time", wholeProblem(s.time, 0, 86400));
    add("count", wholeProblem(s.count, 0, 10000));
    add("perQ", wholeProblem(s.perQ, 0, 3600));
    return errs;
  }

  MM.settings = { MODES, defaults, builtins, sanitize, validate, flow, metric, copy };

  if (typeof module !== "undefined" && module.exports) module.exports = MM;
})(typeof window !== "undefined" ? window : globalThis);
