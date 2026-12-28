/*
 * engine.js
 * Runs one round: hands out questions, scores answers, and watches the clocks.
 * It never reads the real clock itself. The page passes the current time in,
 * which also lets the tests play a whole round in an instant.
 *
 * Rules worth knowing:
 *   - Auto submit: a question is won the moment the typed answer is right. Nothing is ever lost.
 *   - Manual submit and multiple choice: one try per question, then the next question.
 *   - When a clock runs out, whatever is in the answer box is checked. It can win points
 *     but never loses any.
 */
(function (root) {
  "use strict";
  const MM = (root.MM = root.MM || {});
  const U = MM.util;
  const Q = MM.questions;
  const S = MM.settings;

  function create(mode, s, now) {
    const flow = S.flow(mode, s);
    const r = {
      mode,
      settings: s,
      flow,
      fractional: flow === "close" || flow === "interval", // the score can have decimals
      startedAt: now,
      endedAt: null,
      finished: false,
      endReason: null, // "time", "count" or "ended"
      completed: false, // true if the round counts for the history
      seconds: 0,
      score: 0,
      right: 0,
      wrong: 0,
      timeouts: 0,
      done: 0, // questions answered or timed out
      log: [], // one entry per question, for the review list
      q: null, // the current question
      options: null, // its multiple choice options
      qStartedAt: now,
    };
    let lastText = null;

    function entry(q, yours, points, status) {
      return { question: q.text || q.prompt, eq: q.text ? q.suffix : null, answer: q.answerText, yours, points, status };
    }

    function finish(t, reason) {
      r.finished = true;
      r.endReason = reason;
      r.endedAt = t;
      r.seconds = Math.max(0, (t - r.startedAt) / 1000);
      // A round with no limits at all ends with the End button, and that counts.
      r.completed = reason === "time" || reason === "count" || (!(s.time > 0) && !(s.count > 0) && r.done > 0);
      if (r.q) r.log.push(entry(r.q, "", 0, "left"));
      r.q = null;
      r.options = null;
    }

    function next(t) {
      r.q = null;
      if (s.count > 0 && r.done >= s.count) {
        finish(t, "count");
        return;
      }
      let q = Q.generate(mode, s);
      // Avoid showing the same problem twice in a row when the settings allow another.
      for (let i = 0; i < 25 && q.text && q.text === lastText; i++) q = Q.generate(mode, s);
      lastText = q.text || null;
      r.q = q;
      r.options = flow === "mc" ? Q.options(q) : null;
      r.qStartedAt = t;
    }

    function record(res) {
      r.score += res.points;
      if (res.status === "right" || (res.status === "scored" && res.points > 0)) r.right++;
      else if (res.status === "wrong" || res.status === "scored") r.wrong++;
      else if (res.status === "timeout") r.timeouts++;
      r.log.push(entry(r.q, res.yours, res.points, res.status));
      r.done++;
    }

    // The typed text as it should appear in the review list.
    function shown(q, text) {
      const c = U.clean(text);
      return q.input === "digits" && c.indexOf(".") < 0 ? "0." + c : c;
    }

    // What a submitted answer is worth. Returns null if it can't be read as an answer.
    function judge(input) {
      const q = r.q;
      if (!q) return null;
      if (flow === "manual") {
        const c = Q.check(q, input);
        if (!c.valid) return null;
        if (c.correct) return { points: 1, status: "right", yours: shown(q, input) };
        return { points: s.scoring === "1-1" ? -1 : 0, status: "wrong", yours: shown(q, input) };
      }
      if (flow === "close") {
        const x = U.parseNumber(input);
        if (x === null) return null;
        return { points: Q.scoreClose(x, q.answer, s.cutoff), status: "scored", yours: U.fmtNum(x) };
      }
      if (flow === "interval") {
        const lo = U.parseNumber(input && input.lo);
        const hi = U.parseNumber(input && input.hi);
        if (lo === null || hi === null || lo > hi) return null;
        return { points: Q.scoreInterval(lo, hi, q.answer), status: "scored", yours: `${U.fmtNum(lo)} to ${U.fmtNum(hi)}` };
      }
      return null;
    }

    // Auto submit: call this on every keystroke. Returns true if the answer was right
    // and the round moved on.
    r.type = function (text, t) {
      if (r.finished || flow !== "auto") return false;
      let ok;
      if (mode === "estim") ok = Q.withinTol(U.parseNumber(text), r.q.answer, s.tolerance);
      else {
        const c = Q.check(r.q, text);
        ok = c.correct && c.full !== false; // a decimal must have all its places typed
      }
      if (!ok) return false;
      record({ points: 1, status: "right", yours: shown(r.q, text) });
      next(t);
      return true;
    };

    // Manual submit. `input` is the typed text, or { lo, hi } for interval scoring.
    // Returns { ok: false } if the input can't be read, and then nothing is scored.
    r.submit = function (input, t) {
      if (r.finished) return { ok: false };
      const res = judge(input);
      if (!res) return { ok: false };
      record(res);
      next(t);
      return { ok: true, points: res.points, status: res.status };
    };

    // Multiple choice: pick option number i (counting from 0).
    r.choose = function (i, t) {
      if (r.finished || flow !== "mc" || !r.options || !r.options[i]) return false;
      const o = r.options[i];
      if (o.correct) record({ points: 1, status: "right", yours: o.label });
      else record({ points: s.scoring === "1-1" ? -1 : 0, status: "wrong", yours: o.label });
      next(t);
      return true;
    };

    // Call this several times a second. `pending` is whatever is in the answer box.
    // Returns "finished", "advanced" (the question timer ran out) or null.
    r.tick = function (t, pending) {
      if (r.finished) return "finished";
      if (s.time > 0 && t - r.startedAt >= s.time * 1000) {
        const res = judge(pending);
        if (res && res.points > 0) {
          record(res);
          r.q = null;
        }
        finish(r.startedAt + s.time * 1000, "time");
        return "finished";
      }
      if (s.perQ > 0 && t - r.qStartedAt >= s.perQ * 1000) {
        const res = judge(pending);
        record(res && res.points > 0 ? res : { points: 0, status: "timeout", yours: "" });
        next(t);
        return r.finished ? "finished" : "advanced";
      }
      return null;
    };

    // The End button.
    r.end = function (t) {
      if (!r.finished) finish(t, "ended");
    };

    // Seconds left on the round clock and on the question clock (null if that clock is off).
    r.timeLeft = (t) => (s.time > 0 ? Math.max(0, s.time * 1000 - (t - r.startedAt)) / 1000 : null);
    r.qTimeLeft = (t) => (s.perQ > 0 ? Math.max(0, s.perQ * 1000 - (t - r.qStartedAt)) / 1000 : null);
    r.elapsed = (t) => Math.max(0, ((r.finished ? r.endedAt : t) - r.startedAt) / 1000);

    next(now);
    return r;
  }

  MM.engine = { create };

  if (typeof module !== "undefined" && module.exports) module.exports = MM;
})(typeof window !== "undefined" ? window : globalThis);
