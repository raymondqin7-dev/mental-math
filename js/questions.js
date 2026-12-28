/*
 * questions.js
 * Makes the questions for all three modes, builds multiple choice options,
 * and checks answers. Nothing here touches the page.
 *
 * Every question is a plain object. The fields used by the rest of the app:
 *   text        the problem as plain text, such as "47 + 38" (missing for picture questions)
 *   html        the same problem as HTML (only powers differ, because of the raised exponent)
 *   suffix      "=" or the "about equal" sign
 *   prompt      a sentence to show above a picture question
 *   picture     the data for a picture (see draw.js)
 *   input       how the answer is typed: "exact", "digits", "fraction" or "number"
 *   answer      the correct answer (an exact fraction, or a plain number for estimation)
 *   answerText  the correct answer written out for the review list
 */
(function (root) {
  "use strict";
  const MM = (root.MM = root.MM || {});
  const U = MM.util;
  const P10 = U.POW10;
  const TIMES = "\u00d7";
  const DIVIDE = "\u00f7";
  const MINUS = "\u2212";
  const APPROX = "\u2248";

  /* ====================================================================
   * 1. Mental math: the four Zetamac operations, plus fractions and decimals
   * ==================================================================== */

  function intQ(op, text, answer, a, b) {
    return {
      mode: "arith", kind: "int", op, text, html: U.esc(text), suffix: "=", input: "exact",
      answer: U.frac(answer, 1), answerText: String(answer), a, b,
    };
  }

  // Whole number problems, made the way Zetamac makes them: subtraction is an
  // addition problem in reverse and division is a multiplication problem in reverse.
  function genInt(op, s) {
    if (op === "add" || op === "sub") {
      const a = U.randInt(s.addA[0], s.addA[1]);
      const b = U.randInt(s.addB[0], s.addB[1]);
      if (op === "add") return intQ(op, `${a} + ${b}`, a + b, a, b);
      return intQ(op, `${a + b} ${MINUS} ${a}`, b, a, b);
    }
    let a = U.randInt(s.mulA[0], s.mulA[1]);
    const b = U.randInt(s.mulB[0], s.mulB[1]);
    if (op === "mul") return intQ(op, `${a} ${TIMES} ${b}`, a * b, a, b);
    for (let t = 0; a === 0 && t < 100; t++) a = U.randInt(s.mulA[0], s.mulA[1]);
    if (a === 0) a = 1; // never divide by zero
    return intQ(op, `${a * b} ${DIVIDE} ${a}`, b, a, b);
  }

  // A reduced fraction between 0 and 1 with a denominator from 2 to maxDen.
  function proper(maxDen) {
    const d = U.randInt(2, maxDen);
    let n = U.randInt(1, d - 1);
    while (U.gcd(n, d) !== 1) n = U.randInt(1, d - 1);
    return U.frac(n, d);
  }

  function fracQ(op, text, answer, p, q) {
    return {
      mode: "arith", kind: "frac", op, text, html: U.esc(text), suffix: "=", input: "exact", slash: true,
      answer, answerText: U.fStr(answer), p, q,
    };
  }

  function genFrac(op) {
    let p, q;
    if (op === "add" || op === "sub") {
      let found = false;
      for (let t = 0; t < 300 && !found; t++) {
        p = proper(12);
        q = proper(12);
        if (U.lcm(p.d, q.d) > 40) continue; // keep the common denominator manageable
        if (op === "sub" && U.fEq(p, q)) continue;
        found = true;
      }
      if (!found) {
        p = U.frac(1, 2);
        q = U.frac(1, 3);
      }
      if (op === "sub" && U.fNum(p) < U.fNum(q)) [p, q] = [q, p]; // never a negative answer
      if (op === "add") return fracQ(op, `${U.fStr(p)} + ${U.fStr(q)}`, U.fAdd(p, q), p, q);
      return fracQ(op, `${U.fStr(p)} ${MINUS} ${U.fStr(q)}`, U.fSub(p, q), p, q);
    }
    if (op === "mul") {
      if (U.chance(0.4)) {
        p = U.frac(U.randInt(2, 20), 1);
        q = proper(12);
        if (U.chance(0.5)) [p, q] = [q, p];
      } else {
        p = proper(9);
        q = proper(9);
      }
      return fracQ(op, `${U.fStr(p)} ${TIMES} ${U.fStr(q)}`, U.fMul(p, q), p, q);
    }
    const r = U.rand();
    if (r < 0.5) {
      p = proper(9);
      q = proper(9);
    } else if (r < 0.75) {
      p = proper(9);
      q = U.frac(U.randInt(2, 12), 1);
    } else {
      p = U.frac(U.randInt(1, 12), 1);
      q = proper(9);
    }
    // A fraction that divides goes in brackets. Without them, 8 ÷ 2/3 could also be
    // read from left to right as (8 ÷ 2)/3.
    const divisor = q.d === 1 ? U.fStr(q) : `(${U.fStr(q)})`;
    return fracQ(op, `${U.fStr(p)} ${DIVIDE} ${divisor}`, U.fDiv(p, q), p, q);
  }

  // A decimal number: the whole number k with p decimal places.
  function decimal(k, p) {
    return { f: U.frac(k, P10[p]), text: U.fixedStr(k, p) };
  }

  // A whole number from lo to hi that does not end in 0, so a decimal never ends in a zero.
  function notRound(lo, hi) {
    let k = U.randInt(lo, hi);
    while (k % 10 === 0) k = U.randInt(lo, hi);
    return k;
  }

  function decQ(op, text, answer) {
    return {
      mode: "arith", kind: "dec", op, text, html: U.esc(text), suffix: "=", input: "exact",
      answer, answerText: U.decStr(answer),
    };
  }

  function genDec(op) {
    let x, y;
    if (op === "add" || op === "sub") {
      do {
        x = decimal(notRound(11, 999), U.randInt(1, 2));
        y = decimal(notRound(11, 999), U.randInt(1, 2));
      } while (op === "sub" && U.fEq(x.f, y.f));
      if (op === "sub" && U.fNum(x.f) < U.fNum(y.f)) [x, y] = [y, x];
      if (op === "add") return decQ(op, `${x.text} + ${y.text}`, U.fAdd(x.f, y.f));
      return decQ(op, `${x.text} ${MINUS} ${y.text}`, U.fSub(x.f, y.f));
    }
    // Multiplication keeps one factor small, like Zetamac's 2 to 12 range.
    if (U.chance(0.55)) {
      x = decimal(notRound(2, 99), U.randInt(1, 2));
      y = decimal(U.randInt(2, 12), 0);
    } else {
      x = decimal(notRound(2, 12), 1);
      y = decimal(notRound(2, 99), 1);
    }
    if (U.chance(0.5)) [x, y] = [y, x];
    if (op === "mul") return decQ(op, `${x.text} ${TIMES} ${y.text}`, U.fMul(x.f, y.f));
    return decQ(op, `${U.decStr(U.fMul(x.f, y.f))} ${DIVIDE} ${x.text}`, y.f);
  }

  function genArith(s) {
    const ops = ["add", "sub", "mul", "div"].filter((o) => s[o]);
    if (!ops.length) ops.push("add");
    const extra = [];
    if (s.fractions) extra.push("frac");
    if (s.decimals) extra.push("dec");
    const op = U.pick(ops);
    // Fraction and decimal problems together make up 35% of the round. This share is fixed.
    if (extra.length && U.chance(0.35)) return U.pick(extra) === "frac" ? genFrac(op) : genDec(op);
    return genInt(op, s);
  }

  /* ====================================================================
   * 2. Fractions to decimals (and back)
   * ==================================================================== */

  // n/d rounded to p decimal places, returned as a whole number of units in the last place.
  // roundFrac(2, 3, 4) is 6667, meaning 0.6667. Halves round up.
  function roundFrac(n, d, p) {
    const top = 2 * n * P10[p] + d;
    const bottom = 2 * d;
    return (top - (top % bottom)) / bottom;
  }

  // True if n/d is a usable question: below 1, and it does not round to 0 or to 1.
  function convOk(n, d, p) {
    if (!(n >= 1 && n < d)) return false;
    const k = roundFrac(n, d, p);
    return k >= 1 && k <= P10[p] - 1;
  }

  // The numerators that work with denominator d, as [lowest, highest], or null if none do.
  function convRange(d, s) {
    const twoP = 2 * P10[s.places];
    const lo = Math.max(s.num[0], Math.ceil(d / twoP), 1);
    const hi = Math.min(s.num[1], d - 1, Math.ceil((d * (twoP - 1)) / twoP) - 1);
    return lo <= hi ? [lo, hi] : null;
  }

  // True if the settings allow at least one fraction.
  function convFeasible(s) {
    for (let d = Math.max(2, s.den[0]); d <= s.den[1]; d++) if (convRange(d, s)) return true;
    return false;
  }

  function convPair(s) {
    for (let t = 0; t < 200; t++) {
      const d = U.randInt(s.den[0], s.den[1]);
      const n = U.randInt(s.num[0], s.num[1]);
      if (convOk(n, d, s.places)) return [n, d];
    }
    // Valid fractions are rare in these ranges, so list the denominators that work.
    const list = [];
    for (let d = Math.max(2, s.den[0]); d <= s.den[1]; d++) {
      const r = convRange(d, s);
      if (r) list.push([d, r]);
    }
    if (!list.length) return [1, 2];
    const c = U.pick(list);
    return [U.randInt(c[1][0], c[1][1]), c[0]];
  }

  function genConv(s) {
    const dirs = ["f2d", "d2f"].filter((k) => s[k]);
    if (!dirs.length) dirs.push("f2d");
    const dir = U.pick(dirs);
    const pair = convPair(s);
    const n = pair[0];
    const d = pair[1];
    const p = s.places;
    const k = roundFrac(n, d, p);
    const dec = U.fixedStr(k, p);
    if (dir === "f2d") {
      return {
        mode: "conv", kind: "f2d", text: `${n}/${d}`, html: `${n} / ${d}`, suffix: "=", prefix: "0.", input: "digits",
        n, d, places: p, target: k, answerText: dec,
      };
    }
    return {
      mode: "conv", kind: "d2f", text: dec, html: dec, suffix: "=", input: "fraction", slash: true,
      n, d, places: p, target: k, answerText: U.fStr(U.frac(n, d)),
    };
  }

  /* ====================================================================
   * 3. Estimation
   * ==================================================================== */

  // A whole number with exactly `count` digits.
  function randDigits(count) {
    if (count <= 1) return U.randInt(2, 9);
    return U.randInt(P10[count - 1], P10[count] - 1);
  }

  // The whole number v with its decimal point moved `shift` places to the left, as text.
  function shifted(v, shift) {
    if (!shift) return U.fmtInt(v);
    return U.commas(U.fixedStr(v, shift).replace(/0+$/, "").replace(/\.$/, ""));
  }

  function estimQ(kind, fields) {
    const q = Object.assign({ mode: "estim", kind, suffix: APPROX, input: "number" }, fields);
    if (q.text && !q.html) q.html = U.esc(q.text);
    // The answer as shown afterwards: exact when it is a whole number, otherwise rounded sensibly.
    const a = q.answer;
    q.answerText = q.integer || Math.floor(a) === a ? U.fmtInt(a) : a >= 1000 ? U.fmtInt(Math.round(a)) : U.fmtSig(a, 4);
    return q;
  }

  // Multiplications and divisions such as 487 x 0.62 or 7,150 / 39.
  function genMulDiv(s) {
    let q = null;
    // Answers far below 1 (like 0.0017) are awkward to give a range for, so those are redrawn.
    for (let t = 0; t < 40 && !(q && q.answer >= 0.01); t++) {
      let da = U.randInt(s.muldivDigits[0], s.muldivDigits[1]);
      let db = U.randInt(s.muldivDigits[0], s.muldivDigits[1]);
      let a = randDigits(da);
      let b = randDigits(db);
      const isDiv = U.chance(0.5);
      if (isDiv && a < b) {
        [a, b] = [b, a];
        [da, db] = [db, da];
      }
      let sa = 0;
      let sb = 0;
      if (U.chance(0.35)) {
        if (U.chance(0.5)) sa = U.randInt(1, da);
        else sb = U.randInt(1, db);
      }
      // A number that gets a decimal point must not end in 0, or the point would vanish (60 would become 6).
      if (sa && a % 10 === 0) a += U.randInt(1, 9);
      if (sb && b % 10 === 0) b += U.randInt(1, 9);
      const left = shifted(a, sa);
      const right = shifted(b, sb);
      q = isDiv
        ? estimQ("muldiv", { text: `${left} ${DIVIDE} ${right}`, answer: (a * P10[sb]) / (b * P10[sa]) })
        : estimQ("muldiv", { text: `${left} ${TIMES} ${right}`, answer: (a * b) / P10[sa + sb] });
    }
    return q;
  }

  // Shares `total` digits between `parts` numbers.
  function splitDigits(total, parts) {
    const base = total >= 2 * parts ? 2 : 1;
    const out = [];
    for (let i = 0; i < parts; i++) out.push(base);
    for (let left = total - base * parts; left > 0; left--) out[U.randInt(0, parts - 1)]++;
    return out;
  }

  // Large products and long sums. The answer has between largeDigits[0] and largeDigits[1] digits.
  function genLarge(s) {
    const lo = s.largeDigits[0];
    const hi = s.largeDigits[1];
    let last = null;
    for (let t = 0; t < 300; t++) {
      const want = U.randInt(lo, hi);
      let nums, value, sign;
      if (U.chance(0.7)) {
        const parts = want >= 7 && U.chance(0.4) ? 3 : 2;
        const total = Math.max(parts, want + U.randInt(0, parts - 1));
        nums = splitDigits(total, parts).map(randDigits);
        value = nums.reduce((x, y) => x * y, 1);
        sign = ` ${TIMES} `;
      } else {
        const count = U.randInt(5, 10);
        nums = [];
        for (let i = 0; i < count; i++) nums.push(randDigits(Math.max(1, want - 1 - (U.chance(0.25) ? 1 : 0))));
        value = nums.reduce((x, y) => x + y, 0);
        sign = " + ";
      }
      last = { text: nums.map(U.fmtInt).join(sign), answer: value, integer: true };
      if (value <= Number.MAX_SAFE_INTEGER && U.digits(value) >= lo && U.digits(value) <= hi) break;
    }
    return estimQ("large", last);
  }

  function intPow(base, e) {
    let v = 1;
    for (let i = 0; i < e; i++) v *= base;
    return v;
  }

  // Powers of whole numbers, of decimals near 1, and of fractions.
  function genPower(s) {
    for (let t = 0; t < 400; t++) {
      const e = U.randInt(s.powerExp[0], s.powerExp[1]);
      const r = U.rand();
      let base, value, integer = false;
      if (r < 0.4) {
        const maxBase = Math.min(99, Math.floor(Math.pow(10, 12 / e) + 1e-9));
        if (maxBase < 2) continue;
        const b = U.randInt(2, maxBase);
        base = String(b);
        value = intPow(b, e);
        integer = true;
      } else if (r < 0.7) {
        const c = U.randInt(1, 25);
        const k = U.chance(0.6) ? 100 + c : 100 - c;
        base = U.fixedStr(k, 2).replace(/0+$/, "");
        value = Math.pow(k / 100, e);
      } else {
        const b = U.randInt(2, 9);
        let a = U.randInt(1, 9);
        while (a === b || U.gcd(a, b) !== 1) a = U.randInt(1, 9);
        base = `(${a}/${b})`;
        value = Math.pow(a / b, e);
      }
      if (!(value >= 0.001 && value <= 1e12)) continue;
      return estimQ("power", { text: `${base}^${e}`, html: `${base}<sup>${e}</sup>`, answer: value, integer });
    }
    const e = s.powerExp[0];
    return estimQ("power", { text: `1.05^${e}`, html: `1.05<sup>${e}</sup>`, answer: Math.pow(1.05, e) });
  }

  const SHAPES = ["circle", "square", "triangle"];
  const PLURAL = { circle: "circles", square: "squares", triangle: "triangles" };

  // A grid of dice, shapes or coins to count by eye. The grid size setting sets rows and columns.
  function genVisual(s) {
    for (let t = 0; t < 60; t++) {
      const rows = U.randInt(s.visualGrid[0], s.visualGrid[1]);
      const cols = U.randInt(s.visualGrid[0], s.visualGrid[1]);
      const n = rows * cols;
      const cells = [];
      const r = U.rand();
      let type, prompt;
      let answer = 0;
      if (r < 0.45) {
        type = "dice";
        // Some grids are not fair, so the count has to come from the picture.
        let w = [1, 1, 1, 1, 1, 1];
        const bias = U.rand();
        if (bias < 0.2) w[U.randInt(0, 5)] = 3;
        else if (bias < 0.3) w = [3, 3, 2, 1, 1, 1];
        else if (bias < 0.4) w = [1, 1, 1, 2, 3, 3];
        for (let i = 0; i < n; i++) cells.push(U.weighted(w) + 1);
        const k = U.rand();
        if (k < 0.4) {
          const face = U.randInt(1, 6);
          prompt = `How many dice show a ${face}?`;
          cells.forEach((c) => { if (c === face) answer++; });
        } else if (k < 0.75) {
          prompt = "What is the sum of all the dice?";
          cells.forEach((c) => { answer += c; });
        } else {
          let f1 = U.randInt(1, 6);
          let f2 = U.randInt(1, 6);
          while (f2 === f1) f2 = U.randInt(1, 6);
          if (f1 > f2) [f1, f2] = [f2, f1];
          prompt = `Add up only the dice that show a ${f1} or a ${f2}. What is the total?`;
          cells.forEach((c) => { if (c === f1 || c === f2) answer += c; });
        }
      } else if (r < 0.85) {
        type = "shapes";
        const colors = U.chance(0.5) ? ["red", "blue"] : ["red", "blue", "gray"];
        const w = [1 + 2 * U.rand(), 1 + 2 * U.rand(), 1 + 2 * U.rand()];
        for (let i = 0; i < n; i++) cells.push({ s: SHAPES[U.weighted(w)], c: U.pick(colors) });
        const shape = U.pick(SHAPES);
        const color = U.pick(colors);
        const k = U.rand();
        if (k < 0.35) {
          prompt = `How many ${PLURAL[shape]} are in the grid?`;
          cells.forEach((c) => { if (c.s === shape) answer++; });
        } else if (k < 0.65) {
          prompt = `How many ${color} ${PLURAL[shape]} are in the grid?`;
          cells.forEach((c) => { if (c.s === shape && c.c === color) answer++; });
        } else if (k < 0.85) {
          prompt = `How many shapes are not ${PLURAL[shape]}?`;
          cells.forEach((c) => { if (c.s !== shape) answer++; });
        } else {
          prompt = `How many ${color} shapes are in the grid?`;
          cells.forEach((c) => { if (c.c === color) answer++; });
        }
      } else {
        type = "coins";
        const heads = U.pick([0.3, 0.4, 0.5, 0.6, 0.7]);
        for (let i = 0; i < n; i++) cells.push(U.chance(heads) ? "H" : "T");
        prompt = "How many coins show heads (H)?";
        cells.forEach((c) => { if (c === "H") answer++; });
      }
      // An answer of 0 can't be scored as a ratio, so try another picture.
      if (answer >= 1) return estimQ("visual", { prompt, picture: { type, rows, cols, cells }, answer, integer: true });
    }
    const cells = [];
    for (let i = 0; i < 4; i++) cells.push(U.randInt(1, 6));
    return estimQ("visual", {
      prompt: "What is the sum of all the dice?",
      picture: { type: "dice", rows: 2, cols: 2, cells },
      answer: cells.reduce((x, y) => x + y, 0),
      integer: true,
    });
  }

  /* ----- path length ----- */

  const PATH = { w: 420, h: 230, x0: 14, x1: 406, y0: 14, y1: 172, gap: 9, minLen: 22 };

  // True if the new line would touch or come too close to an earlier one.
  function pathHits(seg, segs) {
    const g = PATH.gap;
    const ax0 = Math.min(seg[0], seg[2]), ax1 = Math.max(seg[0], seg[2]);
    const ay0 = Math.min(seg[1], seg[3]), ay1 = Math.max(seg[1], seg[3]);
    // The last line in the list is the one this line continues from, so skip it.
    for (let i = 0; i < segs.length - 1; i++) {
      const b = segs[i];
      const bx0 = Math.min(b[0], b[2]), bx1 = Math.max(b[0], b[2]);
      const by0 = Math.min(b[1], b[3]), by1 = Math.max(b[1], b[3]);
      if (ax0 - g <= bx1 && ax1 + g >= bx0 && ay0 - g <= by1 && ay1 + g >= by0) return true;
    }
    return false;
  }

  // A zigzag that always fits. Used only if the random search below fails.
  function staircase(count) {
    const stepX = (PATH.x1 - PATH.x0) / Math.ceil(count / 2);
    const pts = [[PATH.x0, 60]];
    let x = PATH.x0;
    let y = 60;
    let down = true;
    for (let i = 0; i < count; i++) {
      if (i % 2 === 0) x += stepX;
      else {
        y += down ? 50 : -50;
        down = !down;
      }
      pts.push([Math.round(x), y]);
    }
    return pts;
  }

  // The corner points of a path made of `count` straight lines that turn at right angles
  // and never cross or touch.
  function pathPoints(count) {
    const maxLen = Math.max(45, Math.min(170, Math.round(1100 / count)));
    for (let attempt = 0; attempt < 800; attempt++) {
      let x = U.randInt(PATH.x0 + 30, PATH.x1 - 30);
      let y = U.randInt(PATH.y0 + 20, PATH.y1 - 20);
      const pts = [[x, y]];
      const segs = [];
      let horizontal = U.chance(0.5);
      let ok = true;
      for (let i = 0; i < count && ok; i++) {
        let placed = false;
        for (let c = 0; c < 30 && !placed; c++) {
          const len = U.randInt(PATH.minLen, maxLen) * (U.chance(0.5) ? 1 : -1);
          const nx = horizontal ? x + len : x;
          const ny = horizontal ? y : y + len;
          if (nx < PATH.x0 || nx > PATH.x1 || ny < PATH.y0 || ny > PATH.y1) continue;
          const seg = [x, y, nx, ny];
          if (pathHits(seg, segs)) continue;
          segs.push(seg);
          pts.push([nx, ny]);
          x = nx;
          y = ny;
          placed = true;
        }
        ok = placed;
        horizontal = !horizontal;
      }
      if (ok) return pts;
    }
    return staircase(count);
  }

  function pathLength(pts) {
    let total = 0;
    for (let i = 1; i < pts.length; i++) total += Math.abs(pts[i][0] - pts[i - 1][0]) + Math.abs(pts[i][1] - pts[i - 1][1]);
    return total;
  }

  // A round number for the scale bar if the range has one, otherwise any whole number in the range.
  function pickScale(range) {
    const nice = [];
    for (let e = 0; e <= 5; e++) [1, 2, 2.5, 5].forEach((m) => {
      const v = m * P10[e];
      if (Math.floor(v) === v && v >= range[0] && v <= range[1]) nice.push(v);
    });
    return nice.length ? U.pick(nice) : U.randInt(range[0], range[1]);
  }

  // A line with right-angle turns, measured against a scale bar.
  function genPath(s) {
    const turns = U.randInt(s.pathTurns[0], s.pathTurns[1]);
    const points = pathPoints(turns + 1);
    const scale = pickScale(s.pathScale);
    const unit = U.pick(["m", "km", "cm"]);
    const bar = U.randInt(50, 110);
    return estimQ("path", {
      prompt: `How long is the line from the green dot to the red dot, in ${unit}?`,
      picture: { type: "path", w: PATH.w, h: PATH.h, points, bar: { x: PATH.w - 24 - bar, y: PATH.h - 16, len: bar }, label: `${U.fmtInt(scale)} ${unit}` },
      answer: (pathLength(points) / bar) * scale,
      turns, scale, unit,
    });
  }

  const ESTIM = { muldiv: genMulDiv, large: genLarge, power: genPower, visual: genVisual, path: genPath };

  function genEstim(s) {
    const kinds = Object.keys(ESTIM).filter((k) => s[k]);
    if (!kinds.length) kinds.push("muldiv");
    return ESTIM[U.pick(kinds)](s);
  }

  /* ====================================================================
   * 4. Multiple choice options
   * ==================================================================== */

  // Returns four options in random order: the correct one and three wrong ones.
  // `key` identifies the value of an option, so no two options can mean the same number.
  function finishOptions(correct, candidates, fallback) {
    const keys = {};
    const labels = {};
    const out = [];
    keys[correct.key] = true;
    labels[correct.label] = true;
    function add(c) {
      if (!c || keys[c.key] || labels[c.label]) return;
      keys[c.key] = true;
      labels[c.label] = true;
      out.push({ label: c.label, correct: false });
    }
    const pool = U.shuffle(candidates);
    for (let i = 0; i < pool.length && out.length < 3; i++) add(pool[i]);
    for (let j = 1; out.length < 3 && j < 20000; j++) add(fallback(j));
    out.push({ label: correct.label, correct: true });
    return U.shuffle(out);
  }

  const alternate = (j) => (j % 2 ? 1 : -1) * Math.ceil(j / 2); // 1, -1, 2, -2, ...

  function arithOptions(q) {
    const ans = q.answer;
    if (q.kind === "int") {
      const v = ans.n;
      const least = v > 2 ? 1 : 0; // 0 is only a believable option next to a very small answer
      const opt = (x) => (x >= least && Math.floor(x) === x ? { label: String(x), key: String(x) } : null);
      const list = [v + 1, v - 1, v + 2, v - 2, v + 10, v - 10];
      if (v >= 100) list.push(v + 100, v - 100, v + 20, v - 20);
      if (q.op === "mul") list.push(v + q.a, v - q.a, v + q.b, v - q.b);
      if (v >= 12 && v % 10 !== 0) {
        const s = String(v);
        list.push(Number(s.slice(0, -2) + s[s.length - 1] + s[s.length - 2])); // last two digits swapped
      }
      return finishOptions(opt(v), list.map(opt), (j) => opt(v + alternate(j)));
    }
    if (q.kind === "frac") {
      const opt = (n, d) => {
        if (!(n > 0 && d > 0)) return null;
        const f = U.frac(n, d);
        return { label: U.fStr(f), key: f.n + "/" + f.d };
      };
      const p = q.p;
      const r = q.q;
      const list = [
        opt(ans.n + 1, ans.d), opt(ans.n - 1, ans.d), opt(ans.n, ans.d + 1), opt(ans.n, ans.d - 1),
        opt(ans.d, ans.n), opt(ans.n + 2, ans.d), opt(2 * ans.n, ans.d), opt(ans.n, 2 * ans.d),
      ];
      // The classic slips: adding tops and bottoms, or mixing up multiplying and dividing.
      if (q.op === "add") list.push(opt(p.n + r.n, p.d + r.d));
      if (q.op === "sub") list.push(opt(Math.abs(p.n - r.n), Math.abs(p.d - r.d)));
      if (q.op === "mul") list.push(opt(p.n * r.d, p.d * r.n));
      if (q.op === "div") list.push(opt(p.n * r.n, p.d * r.d));
      return finishOptions(opt(ans.n, ans.d), list, (j) => opt(ans.n + j, ans.d));
    }
    // Decimals: slips in the last place, and a decimal point in the wrong spot.
    const places = (q.answerText.split(".")[1] || "").length;
    const unit = P10[places];
    const k = ans.n * (unit / ans.d);
    const opt = (v, den) => {
      if (!(v > 0)) return null;
      const f = U.frac(v, den);
      const label = U.decStr(f);
      return label === null ? null : { label, key: f.n + "/" + f.d };
    };
    const list = [k + 1, k - 1, k + 2, k - 2, k + 10, k - 10, k + 100, k - 100].map((v) => opt(v, unit));
    list.push(opt(k * 10, unit), opt(k, unit * 10));
    return finishOptions(opt(k, unit), list, (j) => opt(k + alternate(j), unit));
  }

  function convOptions(q) {
    const p = q.places;
    const top = P10[p] - 1;
    const n = q.n;
    const d = q.d;
    const k = q.target;
    if (q.kind === "f2d") {
      const opt = (v) => (v >= 1 && v <= top ? { label: U.fixedStr(v, p), key: String(v) } : null);
      const list = [];
      // Decimals of neighbouring fractions, then slips in single digits.
      [[n, d + 1], [n, d - 1], [n + 1, d], [n - 1, d], [n + 1, d + 1], [d - n, d]].forEach((f) => {
        if (f[0] >= 1 && f[0] < f[1]) list.push(opt(roundFrac(f[0], f[1], p)));
      });
      list.push(opt(k + 1), opt(k - 1), opt(k + P10[p - 1]), opt(k - P10[p - 1]));
      if (p >= 2) {
        list.push(opt(k + P10[p - 2]), opt(k - P10[p - 2]));
        const s = U.fixedStr(k, p).slice(2);
        const i = U.randInt(0, s.length - 2);
        list.push(opt(Number(s.slice(0, i) + s[i + 1] + s[i] + s.slice(i + 2)))); // two digits swapped
      }
      return finishOptions(opt(k), list, (j) => opt(k + alternate(j)));
    }
    // Decimal to fraction. The key is the rounded decimal, so no wrong option can also be right.
    const opt = (a, b) => {
      if (!(a >= 1 && a < b)) return null;
      const kk = roundFrac(a, b, p);
      if (kk < 1 || kk > top) return null;
      return { label: U.fStr(U.frac(a, b)), key: String(kk) };
    };
    const list = [
      opt(n + 1, d), opt(n - 1, d), opt(n, d + 1), opt(n, d - 1), opt(n + 1, d + 1), opt(n - 1, d - 1),
      opt(d - n, d), opt(n, d + 2), opt(n, d - 2), opt(n + 2, d),
    ];
    // Last resort: walk through the small fractions 1/2, 1/3, 2/3, 1/4, ...
    return finishOptions(opt(n, d), list, (j) => {
      let b = 2;
      let left = j;
      while (left > b - 1) {
        left -= b - 1;
        b++;
      }
      return opt(left, b);
    });
  }

  // The correct option is the answer rounded to two significant digits. Every wrong option
  // is further from the true answer than the correct one is.
  function estimOptions(q) {
    const truth = q.answer;
    const isInt = !!q.integer;
    const norm = (x) => (isInt ? Math.round(U.roundSig(x, 2)) : U.roundSig(x, 2));
    const label = (v) => (isInt ? U.fmtInt(v) : U.fmtSig(v, 2));
    const best = norm(truth);
    const gap = Math.abs(best - truth);
    const opt = (v) => (v > 0 && Math.abs(v - truth) > gap ? { label: label(v), key: label(v) } : null);
    const factors = [0.5, 0.6, 0.7, 0.8, 1.25, 1.4, 1.6, 2];
    if (q.kind === "large") factors.push(0.1, 10); // an answer with one digit too few or too many
    const step = isInt ? Math.max(1, Math.pow(10, String(best).length - 2)) : 0;
    return finishOptions(
      { label: label(best), key: label(best) },
      factors.map((f) => opt(norm(best * f))),
      (j) => opt(isInt ? best + j * step : norm(best * (1 + 0.35 * j)))
    );
  }

  /* ====================================================================
   * 5. Checking and scoring
   * ==================================================================== */

  // What was typed after the printed "0.", as an exact fraction. A full decimal also works.
  function parseDigits(text) {
    let s = U.clean(text);
    if (s === "") return null;
    if (s.indexOf(".") < 0) {
      if (!/^\d+$/.test(s)) return null;
      s = "0." + s;
    }
    return U.parseDec(s);
  }

  // Checks a typed answer to a mental math or conversion question.
  // valid is false when the text is not a finished answer (so nothing should be scored).
  // For a fraction to decimal question, full says whether every decimal place was typed
  // (2500 for 0.2500, not just 25). Auto submit waits for that, so that zeros typed
  // afterwards can't spill into the next question.
  function check(q, text) {
    if (q.input === "exact") {
      // Only fraction problems take a typed fraction. Otherwise "84/7" would pass for 84 divided by 7.
      if (!q.slash && U.clean(text).indexOf("/") >= 0) return { valid: false, correct: false };
      const v = U.parseExact(text);
      return v ? { valid: true, correct: U.fEq(v, q.answer) } : { valid: false, correct: false };
    }
    if (q.input === "digits") {
      const v = parseDigits(text);
      if (!v) return { valid: false, correct: false, full: false };
      const s = U.clean(text);
      const typed = s.indexOf(".") < 0 ? s.length : s.length - s.indexOf(".") - 1;
      return { valid: true, correct: U.fEq(v, U.frac(q.target, P10[q.places])), full: typed === q.places };
    }
    if (q.input === "fraction") {
      // Any fraction that rounds to the decimal shown counts, so 6/16 is as good as 3/8.
      const m = /^(\d{1,7})\/(\d{1,7})$/.exec(U.clean(text));
      if (!m || Number(m[2]) === 0) return { valid: false, correct: false };
      return { valid: true, correct: roundFrac(Number(m[1]), Number(m[2]), q.places) === q.target };
    }
    return { valid: U.parseNumber(text) !== null, correct: false };
  }

  // Estimation, auto submit: is x within tolerance percent of the true answer?
  function withinTol(x, truth, tolerance) {
    if (x === null || x === undefined) return false;
    return Math.abs(x - truth) <= (truth * tolerance) / 100 + truth * 1e-12;
  }

  // Estimation, closeness scoring: 1 for the exact answer, falling in a straight line to 0
  // when the answer is `cutoff` percent away.
  function scoreClose(x, truth, cutoff) {
    const off = (Math.abs(x - truth) / truth) * 100;
    return Math.max(0, 1 - off / cutoff);
  }

  // Estimation, interval scoring: lower bound divided by upper bound if the range holds the
  // true answer (ends included), otherwise 0. A lower bound of 0 always scores 0.
  function scoreInterval(lo, hi, truth) {
    if (!(lo > 0) || !(hi >= lo)) return 0;
    if (truth < lo || truth > hi) return 0;
    return lo / hi;
  }

  /* ---------- the two entry points ---------- */

  function generate(mode, s) {
    if (mode === "arith") return genArith(s);
    if (mode === "conv") return genConv(s);
    return genEstim(s);
  }

  function options(q) {
    if (q.mode === "arith") return arithOptions(q);
    if (q.mode === "conv") return convOptions(q);
    return estimOptions(q);
  }

  MM.questions = {
    generate, options, check, withinTol, scoreClose, scoreInterval,
    roundFrac, convOk, convRange, convFeasible, pathLength, PATH,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = MM;
})(typeof window !== "undefined" ? window : globalThis);
