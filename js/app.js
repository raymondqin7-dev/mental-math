/*
 * app.js
 * Connects everything to the page: the tabs, the settings form, presets,
 * the round screen, the end screen, the history plot and dark mode.
 */
(function () {
  "use strict";
  const MM = window.MM;
  const U = MM.util;
  const S = MM.settings;
  const store = MM.store;

  const $ = (id) => document.getElementById(id);
  const show = (el, on) => { el.hidden = !on; };

  const state = {
    mode: "arith", // the open tab
    view: "settings", // "settings", "game" or "end"
    dark: false,
    cur: {}, // for each mode: { presetId, baseId, settings } as shown in the form
  };
  let run = null; // what the current round was started with: { mode, settings, presetId }
  let round = null; // the round in progress (see engine.js)
  let ticker = null;
  let deleteArmed = 0;
  let clearArmed = 0;

  /* ====================================================================
   * The settings form
   * ==================================================================== */

  // A box for typing a number. `key` says which setting it holds.
  function box(key, label, opts) {
    const o = opts || {};
    return `<input class="num" type="text" inputmode="${o.decimal ? "decimal" : "numeric"}" maxlength="9" autocomplete="off"` +
      ` data-key="${key}"${o.decimal ? ' data-type="num"' : ""}${o.id ? ` id="${o.id}"` : ""} aria-label="${label}">`;
  }
  const range = (key, label) =>
    `<span class="rng" data-field="${key}">${box(key + ".0", label + ", lowest")} to ${box(key + ".1", label + ", highest")}</span>`;
  // A range in brackets. It stays in one piece when a narrow screen wraps the line.
  const group = (key, label) => `<span class="grp">( ${range(key, label)} )</span>`;
  const tick = (key, label) => `<label class="chk"><input type="checkbox" data-key="${key}"> ${label}</label>`;

  const PRESET_ROWS =
    `<div class="row">
       <label class="lab" for="preset"><b>Preset</b></label>
       <select id="preset"></select>
       <button type="button" class="btn" id="savePresetBtn">Save as new preset</button>
       <button type="button" class="btn" id="delPresetBtn">Delete preset</button>
     </div>
     <div class="row" id="saveRow" hidden>
       <label class="lab" for="presetName">Preset name</label>
       <input type="text" id="presetName" maxlength="40" autocomplete="off">
       <button type="button" class="btn" id="saveOk">Save</button>
       <button type="button" class="btn" id="saveCancel">Cancel</button>
     </div>
     <div class="errmsg" id="presetMsg" hidden></div>
     <hr>`;

  // The part of the form that differs for each tab.
  const SECTIONS = {
    arith:
      `<div class="sec">Operations</div>
       <div class="group" data-field="ops">
         <div class="row">${tick("add", "Addition")}</div>
         <div class="row sub"><span>Range:</span>${group("addA", "Addition, first number")}<span>+</span>${group("addB", "Addition, second number")}</div>
         <div class="row">${tick("sub", "Subtraction")}</div>
         <div class="row sub">Addition problems in reverse.</div>
         <div class="row">${tick("mul", "Multiplication")}</div>
         <div class="row sub"><span>Range:</span>${group("mulA", "Multiplication, first number")}<span>\u00d7</span>${group("mulB", "Multiplication, second number")}</div>
         <div class="row">${tick("div", "Division")}</div>
         <div class="row sub">Multiplication problems in reverse.</div>
       </div>
       <div class="sec">Extra problem types <span class="note">about 35% of problems when ticked</span></div>
       <div class="row">${tick("fractions", "Include fractions")}${tick("decimals", "Include decimals")}</div>`,

    conv:
      `<div class="sec">Direction</div>
       <div class="row group" data-field="dirs">${tick("f2d", "Fraction to decimal")}${tick("d2f", "Decimal to fraction")}</div>
       <div class="sec">Fractions <span class="note">the numerator is always smaller than the denominator</span></div>
       <div class="row"><span class="lab">Numerator range</span>${range("num", "Numerator")}</div>
       <div class="row"><span class="lab">Denominator range</span>${range("den", "Denominator")}</div>
       <div class="row">
         <label class="lab" for="f-places">Decimal places</label>
         <span data-field="places"><select id="f-places" data-key="places" data-type="int">
           <option>1</option><option>2</option><option>3</option><option>4</option><option>5</option>
         </select></span>
       </div>`,

    estim:
      `<div class="sec">Question types</div>
       <div class="group" data-field="types">
         <div class="row">${tick("muldiv", "Multiplication and division")}</div>
         <div class="row sub">Numbers with ${range("muldivDigits", "Multiplication and division, digits")} digits</div>
         <div class="row">${tick("large", "Large numbers")}</div>
         <div class="row sub">Answers with ${range("largeDigits", "Large numbers, digits in the answer")} digits</div>
         <div class="row">${tick("power", "Powers of numbers and fractions")}</div>
         <div class="row sub">Exponent from ${range("powerExp", "Powers, exponent")}</div>
         <div class="row">${tick("visual", "Visual estimation")}</div>
         <div class="row sub">Grid size from ${range("visualGrid", "Visual estimation, grid size")} rows and columns</div>
         <div class="row">${tick("path", "Path length")}</div>
         <div class="row sub">
           <span class="grp">Turns from ${range("pathTurns", "Path length, turns")}</span>
           <span class="grp gap">Scale bar from ${range("pathScale", "Path length, scale bar")}</span>
         </div>
       </div>`,
  };

  // The rows every tab shares: how answers are taken, scoring, and the limits.
  function commonRows(mode) {
    let h =
      `<hr>
       <div class="row">
         <label class="lab" for="f-style">Answer style</label>
         <select id="f-style" data-key="style"><option value="auto">Auto submit</option><option value="manual">Manual submit</option></select>
         <span class="note" id="styleNote"></span>
       </div>
       <div class="row">
         <label class="lab" for="f-qtype">Question type</label>
         <select id="f-qtype" data-key="qtype"><option value="free">Free response</option><option value="mc">Multiple choice</option></select>
       </div>
       <div class="row">
         <label class="lab" for="f-scoring">Scoring</label>
         <select id="f-scoring" data-key="scoring">
           <option value="10">1 / 0 (a wrong answer scores 0)</option>
           <option value="1-1">1 / \u22121 (a wrong answer loses a point)</option>
         </select>`;
    if (mode === "estim") {
      h += `<select id="f-freeScoring" data-key="freeScoring" aria-label="Scoring for typed answers">
              <option value="interval">Intervals: lower bound \u00f7 upper bound</option>
              <option value="close">Closeness: 1 for exact, less the further off</option>
            </select>
            <span id="tolText">1 point when within the tolerance</span>`;
    }
    h += `<span class="note" id="scoringNote"></span></div>`;
    if (mode === "estim") {
      h += `<div class="row" id="tolRow">
              <label class="lab" for="f-tolerance">Tolerance</label>
              <span data-field="tolerance">${box("tolerance", "Tolerance in percent", { decimal: true, id: "f-tolerance" })}</span> %
              <span class="note">how close a typed answer has to be</span>
            </div>
            <div class="row" id="cutRow">
              <label class="lab" for="f-cutoff">Cutoff</label>
              <span data-field="cutoff">${box("cutoff", "Cutoff in percent", { decimal: true, id: "f-cutoff" })}</span> %
              <span class="note">an answer this far off scores 0</span>
            </div>`;
    }
    h += `<div class="row">
            <label class="lab" for="f-time">Time limit</label>
            <span data-field="time">${box("time", "Time limit in seconds", { id: "f-time" })}</span> seconds
            <span class="note">0 = unlimited</span>
          </div>
          <div class="row">
            <label class="lab" for="f-count">Number of questions</label>
            <span data-field="count">${box("count", "Number of questions", { id: "f-count" })}</span>
            <span class="note">0 = until time runs out</span>
          </div>
          <div class="row">
            <label class="lab" for="f-perQ">Timer per question</label>
            <span data-field="perQ">${box("perQ", "Timer per question in seconds", { id: "f-perQ" })}</span> seconds
            <span class="note">0 = off</span>
          </div>
          <div class="row startrow"><button type="submit" class="btn go" id="startBtn">Start</button></div>`;
    return h;
  }

  function fields() {
    return $("settingsForm").querySelectorAll("[data-key]");
  }

  // "addA.0" means the first number of the addA pair.
  function getKey(obj, key) {
    const parts = key.split(".");
    return parts.length === 2 ? obj[parts[0]][Number(parts[1])] : obj[key];
  }
  function setKey(obj, key, value) {
    const parts = key.split(".");
    if (parts.length === 2) obj[parts[0]][Number(parts[1])] = value;
    else obj[key] = value;
  }

  // A number box gives a number, or the raw text when it is not a number yet.
  // The raw text is kept so the check on Start can point at it.
  function boxValue(el) {
    const text = el.value.trim();
    if (el.dataset.type === "num") return /^(\d+\.?\d*|\.\d+)$/.test(text) ? Number(text) : text;
    return /^\d{1,9}$/.test(text) ? Number(text) : text;
  }

  // Reads the form into a settings object.
  function readForm() {
    const s = S.defaults(state.mode);
    fields().forEach((el) => {
      let v;
      if (el.type === "checkbox") v = el.checked;
      else if (el.tagName === "SELECT") v = el.dataset.type === "int" ? Number(el.value) : el.value;
      else v = boxValue(el);
      setKey(s, el.dataset.key, v);
    });
    return s;
  }

  // Shows a settings object in the form.
  function writeForm(s) {
    fields().forEach((el) => {
      const v = getKey(s, el.dataset.key);
      if (el.type === "checkbox") el.checked = !!v;
      else el.value = String(v);
    });
  }

  // Greys out or hides the controls that don't apply to the chosen answer style.
  function syncControls() {
    const s = readForm();
    const mc = s.qtype === "mc";
    const auto = !mc && s.style === "auto";
    $("f-style").disabled = mc;
    $("styleNote").textContent = mc ? "not used with multiple choice" : "";
    if (state.mode === "estim") {
      show($("f-scoring"), mc);
      show($("f-freeScoring"), !mc && !auto);
      show($("tolText"), auto);
      show($("tolRow"), auto);
      show($("cutRow"), !mc && !auto && s.freeScoring === "close");
    } else {
      $("f-scoring").disabled = auto;
      $("scoringNote").textContent = auto ? "only used with manual submit" : "";
    }
  }

  /* ---------- invalid settings ---------- */

  function clearErrors() {
    const form = $("settingsForm");
    form.querySelectorAll(".invalid").forEach((el) => el.classList.remove("invalid"));
    form.querySelectorAll(".errmsg.field").forEach((el) => el.remove());
  }

  // Draws a box around each invalid setting and puts a short note under it.
  function showErrors(errs) {
    clearErrors();
    let first = null;
    errs.forEach((er) => {
      const el = $("settingsForm").querySelector(`[data-field="${er.field}"]`);
      if (!el) return;
      el.classList.add("invalid");
      const host = el.closest(".row") || el;
      const msg = document.createElement("div");
      msg.className = "errmsg field";
      msg.dataset.for = er.field;
      msg.textContent = er.message;
      // Two settings on one line can both be wrong. Keep their notes in the same order.
      let after = host;
      while (after.nextElementSibling && after.nextElementSibling.classList.contains("errmsg")) after = after.nextElementSibling;
      host.parentNode.insertBefore(msg, after.nextSibling);
      if (!first) first = el;
    });
    if (first) {
      const target = first.querySelector("input, select") || first;
      if (target.scrollIntoView) target.scrollIntoView({ block: "center" });
      if (target.focus) target.focus({ preventScroll: true });
    }
  }

  /* ====================================================================
   * Presets
   * ==================================================================== */

  const presetsOf = (mode) => S.builtins[mode].concat(store.presets(mode));
  const findPreset = (mode, id) => presetsOf(mode).find((p) => p.id === id) || null;
  const isBuiltin = (mode, id) => S.builtins[mode].some((p) => p.id === id);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  function fillPresets() {
    const cur = state.cur[state.mode];
    const sel = $("preset");
    sel.textContent = "";
    const option = (value, name) => {
      const o = document.createElement("option");
      o.value = value;
      o.textContent = name;
      sel.appendChild(o);
    };
    presetsOf(state.mode).forEach((p) => option(p.id, p.name));
    if (!cur.presetId) option("", "Custom (not saved)");
    sel.value = cur.presetId || "";
    $("delPresetBtn").disabled = !cur.presetId || isBuiltin(state.mode, cur.presetId);
    disarmDelete();
  }

  function presetMessage(text) {
    $("presetMsg").textContent = text;
    show($("presetMsg"), !!text);
  }

  // Loads a preset into the form.
  function pickPreset(id) {
    const mode = state.mode;
    const p = findPreset(mode, id);
    if (!p) return;
    state.cur[mode] = { presetId: p.id, baseId: p.id, settings: S.copy(p.settings) };
    store.setCurrent(mode, state.cur[mode]);
    writeForm(p.settings);
    clearErrors();
    show($("saveRow"), false);
    presetMessage("");
    syncControls();
    fillPresets();
    renderHistory();
  }

  // Runs whenever a setting is changed by hand.
  function settingsEdited() {
    const mode = state.mode;
    const cur = state.cur[mode];
    cur.settings = readForm();
    // If the form matches the preset it came from again, show that preset as selected.
    const base = findPreset(mode, cur.baseId);
    cur.presetId = base && same(base.settings, cur.settings) ? base.id : null;
    store.setCurrent(mode, cur);
    clearErrors();
    syncControls();
    fillPresets();
    renderHistory();
  }

  function openSave() {
    const errs = S.validate(state.mode, readForm());
    showErrors(errs);
    if (errs.length) return; // only settings that work can be saved
    presetMessage("");
    $("presetName").value = "";
    show($("saveRow"), true);
    $("presetName").focus();
  }

  function savePreset() {
    const mode = state.mode;
    const errs = S.validate(mode, readForm());
    showErrors(errs);
    if (errs.length) return;
    const res = store.addPreset(mode, $("presetName").value, readForm());
    if (!res.ok) {
      presetMessage(res.error);
      return;
    }
    state.cur[mode] = { presetId: res.preset.id, baseId: res.preset.id, settings: S.copy(res.preset.settings) };
    store.setCurrent(mode, state.cur[mode]);
    show($("saveRow"), false);
    presetMessage("");
    fillPresets();
    renderHistory();
  }

  function disarmDelete() {
    if (deleteArmed) clearTimeout(deleteArmed);
    deleteArmed = 0;
    const btn = $("delPresetBtn");
    if (btn) btn.textContent = "Delete preset";
  }

  // The first press asks for a second press, so a preset is never deleted by accident.
  function deletePreset() {
    const mode = state.mode;
    const id = state.cur[mode].presetId;
    if (!id || isBuiltin(mode, id)) return;
    if (!deleteArmed) {
      $("delPresetBtn").textContent = "Press again to delete it and its history";
      deleteArmed = setTimeout(disarmDelete, 4000);
      return;
    }
    disarmDelete();
    store.deletePreset(mode, id);
    pickPreset(S.builtins[mode][0].id);
  }

  /* ====================================================================
   * History
   * ==================================================================== */

  function disarmClear() {
    if (clearArmed) clearTimeout(clearArmed);
    clearArmed = 0;
    $("clearHistBtn").textContent = "Clear history";
  }

  function clearHistory() {
    const cur = state.cur[state.mode];
    if (!cur.presetId) return;
    if (!clearArmed) {
      $("clearHistBtn").textContent = "Press again to clear";
      clearArmed = setTimeout(disarmClear, 4000);
      return;
    }
    store.clearHistory(state.mode, cur.presetId);
    renderHistory();
  }

  function renderHistory() {
    const mode = state.mode;
    const cur = state.cur[mode];
    const plot = $("histPlot");
    const note = (text) => {
      $("histNote").textContent = text;
      show($("histNote"), !!text);
    };
    disarmClear();
    $("histStats").textContent = "";
    plot.innerHTML = "";
    show($("clearHistBtn"), false);

    const preset = cur.presetId && findPreset(mode, cur.presetId);
    if (!preset) {
      note("These settings are not saved as a preset, so rounds are not added to a history. Save them as a preset to keep one.");
      return;
    }
    const list = store.history(mode, preset.id);
    if (!list.length) {
      note("No rounds yet for this preset.");
      return;
    }
    note("");
    const byTime = S.metric(mode, preset.settings) === "time";
    const flow = S.flow(mode, preset.settings);
    const fractional = flow === "close" || flow === "interval";
    const values = list.map((h) => (byTime ? h.secs : h.score));
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const rounds = values.length === 1 ? "1 round" : `${values.length} rounds`;
    if (byTime) {
      $("histStats").textContent = `Best ${U.fmtSecs(Math.min.apply(null, values))} s, average ${U.fmtSecs(mean)} s, ${rounds}`;
    } else {
      const best = U.fmtScore(Math.max.apply(null, values), fractional);
      const average = U.fmtScore(Number(mean.toFixed(fractional ? 2 : 1)), fractional);
      $("histStats").textContent = `Best ${best}, average ${average}, ${rounds}`;
    }
    const recent = values.slice(-60);
    const what = byTime ? "seconds (lower is better)" : "score";
    const span = values.length > recent.length ? `last ${recent.length} rounds` : recent.length === 1 ? "1 round" : `${recent.length} rounds`;
    plot.innerHTML = MM.draw.historyPlot(recent, plot.clientWidth || 600, `${what}, ${span}`);
    show($("clearHistBtn"), true);
  }

  /* ====================================================================
   * Tabs, dark mode, screens
   * ==================================================================== */

  function setMode(mode) {
    state.mode = mode;
    document.querySelectorAll(".tab").forEach((b) => b.setAttribute("aria-selected", b.dataset.mode === mode ? "true" : "false"));
    $("settingsForm").innerHTML = PRESET_ROWS + SECTIONS[mode] + commonRows(mode);
    writeForm(state.cur[mode].settings);
    syncControls();
    fillPresets();
    renderHistory();
    store.setPrefs({ dark: state.dark, mode });
  }

  function setDark(on) {
    state.dark = on;
    if (on) document.documentElement.setAttribute("data-theme", "dark");
    else document.documentElement.removeAttribute("data-theme");
    $("darkBtn").textContent = on ? "Light mode" : "Dark mode";
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", on ? "#3d3d3d" : "#dddddd");
  }

  function setView(view) {
    state.view = view;
    document.body.dataset.view = view; // style.css lays out the round and its result differently
    // The button that was just pressed is about to be hidden. Take the cursor off it,
    // or Enter and Space would keep pressing it (and restart a multiple choice round).
    const active = document.activeElement;
    if (active && active !== document.body && active.blur) active.blur();
    show($("settingsView"), view === "settings");
    show($("gameView"), view === "game");
    show($("endView"), view === "end");
    show($("top"), view === "settings");
    if (view === "settings") renderHistory();
    window.scrollTo(0, 0);
  }

  /* ====================================================================
   * A round
   * ==================================================================== */

  function stopTicker() {
    if (ticker) clearInterval(ticker);
    ticker = null;
  }

  function onStart(e) {
    e.preventDefault();
    const mode = state.mode;
    const s = readForm();
    const errs = S.validate(mode, s);
    showErrors(errs);
    if (errs.length) return;
    run = { mode, settings: S.copy(s), presetId: state.cur[mode].presetId };
    beginRound();
  }

  function beginRound() {
    stopTicker();
    round = MM.engine.create(run.mode, S.copy(run.settings), Date.now());
    setView("game");
    showQuestion();
    ticker = setInterval(onTick, 100);
  }

  // True on phones and tablets, where typing brings up an on-screen keyboard.
  const touchScreen = () => !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);

  // The box that typing starts in.
  const answerBox = () => (round && round.flow === "interval" ? $("lower") : $("answer"));

  function focusAnswer() {
    if (!round || round.finished || round.flow === "mc") return;
    const el = answerBox();
    if (round.q.picture && touchScreen()) {
      // On a phone the keyboard would cover the picture. Put it away, and let a tap
      // on the answer box bring it back once the picture has been looked at.
      const active = document.activeElement;
      if (active && active.tagName === "INPUT") active.blur();
      return;
    }
    if (document.activeElement !== el) el.focus();
  }

  // A line about the question just answered. With auto submit the answer is already known
  // to be right, so nothing is shown, except in estimation, where the exact answer is news.
  function lastLine() {
    const e = round.log[round.log.length - 1];
    if (!e) return "";
    const start = e.eq ? `Previous: ${e.question} ${e.eq} ${e.answer}.` : `Previous answer: ${e.answer}.`;
    if (round.flow === "auto" && e.status === "right") return round.mode === "estim" ? `${start} You answered ${e.yours}.` : "";
    if (e.status === "right") return `${start} Correct.`;
    if (e.status === "wrong") return `${start} You answered ${e.yours}.`;
    if (e.status === "timeout") return `${start} Out of time.`;
    const pts = U.fmtScore(e.points, true);
    if (round.flow === "interval") return e.points > 0 ? `${start} Your range ${e.yours} scored ${pts}.` : `${start} Your range ${e.yours} missed.`;
    return `${start} You answered ${e.yours} and scored ${pts}.`;
  }

  // A short reminder of how this kind of question is answered or scored.
  function hintFor(q) {
    const s = round.settings;
    const f = round.flow;
    if (f === "mc") return q.mode === "estim" ? "Pick the closest answer." : "";
    if (q.mode === "conv") {
      return q.kind === "f2d"
        ? `Rounded to ${q.places} decimal ${q.places === 1 ? "place" : "places"}.`
        : "Answer with a fraction, such as 3/8.";
    }
    if (q.kind === "frac") return "Fractions are typed like 7/4.";
    if (q.mode !== "estim") return "";
    if (f === "auto") return `Any answer within ${s.tolerance}% counts.`;
    if (f === "close") return `An exact answer scores 1. An answer ${s.cutoff}% off or more scores 0.`;
    return "A range that holds the answer scores lower bound \u00f7 upper bound.";
  }

  function drawQuestion() {
    const q = round.q;
    const f = round.flow;
    const single = f === "auto" || f === "manual" || f === "close"; // one answer box
    const hasText = !!q.text;

    $("qPrompt").textContent = q.prompt || "";
    show($("qPrompt"), !!q.prompt);
    $("qPicture").innerHTML = q.picture ? MM.draw.picture(q.picture) : "";
    show($("qPicture"), !!q.picture);
    $("gamePanel").classList.toggle("pic", !!q.picture);

    $("qText").innerHTML = hasText ? q.html : ""; // q.html is built in questions.js from numbers only
    $("qSuffix").textContent = hasText ? q.suffix : "";
    $("qLine").classList.toggle("long", hasText && q.text.length > 24);
    show($("qLine"), hasText || single);
    show($("singleBox"), single);
    show($("qPrefix"), single && !!q.prefix);
    show($("slashBtn"), single && !!q.slash);
    show($("submitBtn"), f === "manual" || f === "close");
    show($("boundsRow"), f === "interval"); // this row has its own Submit button
    show($("mcRow"), f === "mc");

    if (f === "mc") {
      const row = $("mcRow");
      row.textContent = "";
      round.options.forEach((o, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn opt";
        b.dataset.i = String(i);
        const key = document.createElement("span");
        key.className = "keyhint keycap"; // the key that picks this option (hidden on touch screens)
        key.textContent = String(i + 1);
        const label = document.createElement("span");
        label.className = "optlabel";
        label.textContent = o.label;
        b.appendChild(key);
        b.appendChild(label);
        row.appendChild(b);
      });
    }

    $("answer").value = "";
    $("lower").value = "";
    $("upper").value = "";
    const hint = hintFor(q);
    $("hintLine").textContent = hint;
    show($("hintLine"), !!hint);
    $("lastLine").textContent = lastLine();
    if (window.scrollY > 0) window.scrollTo(0, 0); // every question starts at the top of the page
    $("gamePanel").scrollTop = 0; // and at the top of its box, where a small window makes the box scroll
    focusAnswer();
  }

  // On a computer the box of the round is never taller than the window (see style.css),
  // and style.css sizes a picture for the room a wide window leaves it. In a narrower
  // window the lines around the picture wrap and take more room, so here the picture
  // gives up the height that is missing, down to a size that can still be read.
  const SMALLEST_PICTURE = 200; // px

  function fitPicture() {
    const svg = $("qPicture").querySelector("svg");
    if (!svg) return;
    const panel = $("gamePanel");
    svg.style.maxHeight = ""; // back to the size the stylesheet gives
    for (let i = 0; i < 3; i++) {
      const over = panel.scrollHeight - panel.clientHeight; // 0 wherever the box grows with what is in it, as on phones
      if (over <= 0) return;
      const height = svg.getBoundingClientRect().height;
      const smaller = Math.max(SMALLEST_PICTURE, Math.floor(height - over - 1));
      if (smaller >= height) return;
      svg.style.maxHeight = smaller + "px";
    }
  }

  // Shows the current question, with the clocks and the score above it.
  function showQuestion() {
    drawQuestion();
    drawHud();
    fitPicture(); // last, once everything around the picture has its height
  }

  function drawHud() {
    const now = Date.now();
    const s = round.settings;
    const parts = [];
    const total = round.timeLeft(now);
    const perQ = round.qTimeLeft(now);
    if (s.count > 0) parts.push(`Question ${Math.min(round.done + 1, s.count)} of ${s.count}`);
    if (total !== null) parts.push(`Seconds left: ${Math.ceil(total)}`);
    if (perQ !== null) parts.push(`${total !== null ? "This question" : "Seconds left on this question"}: ${Math.ceil(perQ)}`);
    if (total === null && perQ === null) parts.push(`Time: ${Math.floor(round.elapsed(now))}`);
    const left = $("hudLeft");
    left.textContent = "";
    parts.forEach((text) => {
      const span = document.createElement("span");
      span.textContent = text;
      left.appendChild(span);
    });
    $("hudRight").textContent = "Score: " + U.fmtScore(round.score, round.fractional);
  }

  // Whatever is in the answer box right now, for the engine to check when a clock runs out.
  function pending() {
    if (round.flow === "interval") return { lo: $("lower").value, hi: $("upper").value };
    return $("answer").value;
  }

  // After an answer: show the next question, or the end screen if that was the last.
  function advance() {
    if (round.finished) finishRound();
    else showQuestion();
  }

  function onTick() {
    if (!round) return;
    const ev = round.tick(Date.now(), pending());
    if (ev === "finished") {
      finishRound();
      return;
    }
    if (ev === "advanced") showQuestion();
    else drawHud();
  }

  // Keeps only the characters an answer can contain.
  function tidy(el, pattern) {
    const cleaned = el.value.replace(pattern, "");
    if (cleaned !== el.value) el.value = cleaned;
    return cleaned;
  }

  function onAnswerInput() {
    if (!round || round.finished) return;
    const q = round.q;
    const text = tidy($("answer"), q.input === "fraction" ? /[^0-9/]/g : q.slash ? /[^0-9./]/g : /[^0-9.]/g);
    if (round.flow === "auto" && round.type(text, Date.now())) advance();
  }

  // Briefly outlines a box whose content can't be read as an answer.
  function flash(el) {
    el.classList.add("bad");
    setTimeout(() => el.classList.remove("bad"), 500);
    el.focus();
  }

  function onSubmit(e) {
    e.preventDefault();
    if (!round || round.finished) return;
    const f = round.flow;
    const now = Date.now();
    if (f === "manual" || f === "close") {
      if (!round.submit($("answer").value, now).ok) {
        flash($("answer"));
        return;
      }
    } else if (f === "interval") {
      const lo = $("lower");
      const hi = $("upper");
      // Enter in the lower box moves on to the upper box.
      if (document.activeElement === lo && lo.value !== "" && hi.value === "") {
        hi.focus();
        return;
      }
      if (!round.submit({ lo: lo.value, hi: hi.value }, now).ok) {
        flash(U.parseNumber(lo.value) === null ? lo : hi);
        return;
      }
    } else return;
    advance();
  }

  function finishRound() {
    stopTicker();
    const r = round;
    let note = "";
    if (!r.completed) {
      const noLimits = !(r.settings.time > 0) && !(r.settings.count > 0);
      note = noLimits
        ? "No questions were answered, so this round was not added to the history."
        : "The round was ended early, so it was not added to the history.";
    } else if (!run.presetId || !findPreset(run.mode, run.presetId)) {
      note = "These settings are not saved as a preset, so this round was not added to a history.";
    } else {
      store.addHistory(run.mode, run.presetId, {
        t: Date.now(),
        score: Math.round(r.score * 1000) / 1000,
        secs: Math.round(r.seconds * 10) / 10,
        right: r.right,
        wrong: r.wrong,
        n: r.done,
      });
    }
    drawEnd(note);
    setView("end");
  }

  function drawEnd(note) {
    const r = round;
    // With auto submit, a set number of questions and no clock, the time taken is the result.
    const byTime = r.completed && S.metric(run.mode, run.settings) === "time";
    let headline = "Score: " + U.fmtScore(r.score, r.fractional);
    if (r.fractional && r.done > 0) headline += " out of " + r.done;
    if (byTime) headline = `Time: ${U.fmtSecs(r.seconds)} seconds`;
    $("endScore").textContent = headline;

    const parts = [];
    if (r.flow === "interval") parts.push(`${r.right} of ${r.done} ranges held the answer`);
    else if (r.flow === "close") parts.push(`${r.done} ${r.done === 1 ? "answer" : "answers"}`);
    else {
      parts.push(`${r.right} correct`);
      if (r.flow !== "auto") parts.push(`${r.wrong} wrong`);
    }
    if (r.timeouts) parts.push(`${r.timeouts} out of time`);
    if (!byTime) parts.push(`${U.fmtSecs(r.seconds)} seconds`);
    $("endDetail").textContent = parts.join(", ");

    $("endNote").textContent = note;
    show($("endNote"), !!note);

    const body = $("reviewBody");
    body.textContent = "";
    r.log.forEach((e) => {
      const tr = document.createElement("tr");
      const cell = (text) => {
        const td = document.createElement("td");
        td.textContent = text;
        tr.appendChild(td);
      };
      cell(e.eq ? `${e.question} ${e.eq}` : e.question);
      cell(e.status === "timeout" ? "out of time" : e.status === "left" ? "not answered" : e.yours);
      cell(e.answer);
      cell(e.status === "left" ? "" : U.fmtScore(e.points, r.fractional));
      body.appendChild(tr);
    });
    $("review").open = false;
    show($("review"), r.log.length > 0);
  }

  /* ====================================================================
   * Start-up
   * ==================================================================== */

  function init() {
    const prefs = store.prefs();
    state.mode = prefs.mode;
    setDark(prefs.dark);

    // For each tab, bring back the settings that were last on screen.
    S.MODES.forEach((mode) => {
      const first = S.builtins[mode][0];
      let cur = store.current(mode);
      if (cur && cur.presetId) {
        const p = findPreset(mode, cur.presetId);
        cur = p ? { presetId: p.id, baseId: p.id, settings: S.copy(p.settings) } : Object.assign(cur, { presetId: null });
      }
      if (!cur) cur = { presetId: first.id, baseId: first.id, settings: S.copy(first.settings) };
      if (!findPreset(mode, cur.baseId)) cur.baseId = first.id;
      const base = findPreset(mode, cur.baseId);
      if (!cur.presetId && same(base.settings, cur.settings)) cur.presetId = base.id; // unsaved settings that match their preset
      state.cur[mode] = cur;
    });

    /* ----- settings screen ----- */
    document.querySelectorAll(".tab").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
    $("darkBtn").addEventListener("click", () => {
      setDark(!state.dark);
      store.setPrefs({ dark: state.dark, mode: state.mode });
    });

    const form = $("settingsForm");
    const onEdit = (e) => {
      const t = e.target;
      if (t.id === "preset") {
        if (e.type === "change") pickPreset(t.value);
      } else if (t.dataset && t.dataset.key) settingsEdited();
    };
    form.addEventListener("input", onEdit);
    form.addEventListener("change", onEdit);
    form.addEventListener("click", (e) => {
      const id = e.target.id;
      if (id === "savePresetBtn") openSave();
      else if (id === "saveOk") savePreset();
      else if (id === "saveCancel") {
        show($("saveRow"), false);
        presetMessage("");
      } else if (id === "delPresetBtn") deletePreset();
    });
    form.addEventListener("keydown", (e) => {
      // Enter in the name box saves the preset. It must not start a round.
      if (e.target.id === "presetName" && e.key === "Enter") {
        e.preventDefault();
        savePreset();
      }
    });
    form.addEventListener("submit", onStart);
    $("clearHistBtn").addEventListener("click", clearHistory);

    /* ----- round screen ----- */
    $("answer").addEventListener("input", onAnswerInput);
    $("lower").addEventListener("input", () => tidy($("lower"), /[^0-9.]/g));
    $("upper").addEventListener("input", () => tidy($("upper"), /[^0-9.]/g));
    $("answerForm").addEventListener("submit", onSubmit);
    $("mcRow").addEventListener("click", (e) => {
      const b = e.target.closest(".opt");
      if (b && round && round.choose(Number(b.dataset.i), Date.now())) advance();
    });
    $("slashBtn").addEventListener("click", () => {
      const el = $("answer");
      if (el.value.indexOf("/") < 0) el.value += "/";
      el.focus();
      onAnswerInput();
    });
    // Pressing these buttons must not take the typing cursor out of the answer box,
    // or a phone would close its keyboard.
    [$("slashBtn"), $("submitBtn"), $("submitBtn2")].forEach((b) => b.addEventListener("mousedown", (e) => e.preventDefault()));
    $("resetBtn").addEventListener("click", beginRound);
    $("endBtn").addEventListener("click", () => {
      if (!round || round.finished) return;
      round.end(Date.now());
      finishRound();
    });

    /* ----- end screen ----- */
    $("againBtn").addEventListener("click", beginRound);
    $("changeBtn").addEventListener("click", () => setView("settings"));

    /* ----- keys during a round ----- */
    document.addEventListener("keydown", (e) => {
      if (state.view !== "game" || !round || round.finished) return;
      if (e.key === "Escape") {
        e.preventDefault();
        beginRound();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (round.flow === "mc") {
        if (/^[1-9]$/.test(e.key) && round.choose(Number(e.key) - 1, Date.now())) {
          e.preventDefault();
          advance();
        }
        return;
      }
      // Typing anywhere goes to the answer box. A key press means there is a real keyboard,
      // so this also holds on a tablet with a keyboard while a picture is shown.
      const active = document.activeElement;
      if (!(active && active.tagName === "INPUT") && /^[0-9./]$/.test(e.key)) answerBox().focus();
    });

    let resizeTimer = 0;
    window.addEventListener("resize", () => {
      if (state.view === "game") fitPicture();
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (state.view === "settings") renderHistory();
      }, 150);
    });

    setMode(state.mode);

    // Offline support: keep a copy of the app in the browser (see sw.js).
    if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker
        .register("sw.js")
        .then(() => navigator.serviceWorker.ready)
        .then(() => { $("offlineNote").textContent = "This page is saved for offline use."; })
        .catch(() => {});
    }
  }

  init();
})();
