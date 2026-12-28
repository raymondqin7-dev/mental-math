/*
 * store.js
 * Saves things in the browser (localStorage): the presets you make, the score
 * history of each preset, the settings you last used, and the dark mode choice.
 * Everything stays on this device. If storage is not available (some private
 * windows), the app still works and simply forgets when the page is closed.
 */
(function (root) {
  "use strict";
  const MM = (root.MM = root.MM || {});
  const S = MM.settings;

  const PREFIX = "mm1:";
  const MAX_HISTORY = 500;
  const MAX_PRESETS = 50;

  let storage = null;
  let memory = {}; // used when the browser's storage is missing or refuses a write
  let memoryOnly = {};

  // Uses the given storage, or the browser's own if it works.
  function init(custom) {
    memory = {};
    memoryOnly = {};
    storage = null;
    try {
      const candidate = custom || root.localStorage;
      if (candidate) {
        candidate.setItem(PREFIX + "check", "1");
        candidate.removeItem(PREFIX + "check");
        storage = candidate;
      }
    } catch (e) {
      storage = null;
    }
  }

  function read(key, fallback) {
    try {
      const raw = storage && !memoryOnly[key] ? storage.getItem(PREFIX + key) : memory[key];
      if (raw === null || raw === undefined) return fallback;
      const value = JSON.parse(raw);
      return value === null || value === undefined ? fallback : value;
    } catch (e) {
      return fallback;
    }
  }

  function write(key, value) {
    const raw = JSON.stringify(value);
    memory[key] = raw;
    try {
      if (storage) {
        storage.setItem(PREFIX + key, raw);
        delete memoryOnly[key];
      }
    } catch (e) {
      memoryOnly[key] = true; // storage is full or blocked: keep the copy in memory for this visit
    }
  }

  function remove(key) {
    delete memory[key];
    delete memoryOnly[key];
    try {
      if (storage) storage.removeItem(PREFIX + key);
    } catch (e) {
      /* nothing to do */
    }
  }

  /* ---------- dark mode and the open tab ---------- */

  function prefs() {
    const p = read("prefs", {});
    return {
      dark: !!(p && p.dark),
      mode: p && S.MODES.indexOf(p.mode) >= 0 ? p.mode : "arith",
    };
  }

  function setPrefs(p) {
    write("prefs", { dark: !!p.dark, mode: p.mode });
  }

  /* ---------- presets ---------- */

  // The presets the person has saved for a mode (the built-in ones are not stored).
  function presets(mode) {
    const list = read("presets:" + mode, []);
    if (!Array.isArray(list)) return [];
    return list
      .filter((p) => p && typeof p.id === "string" && typeof p.name === "string")
      .map((p) => ({ id: p.id, name: p.name, settings: S.sanitize(mode, p.settings) }));
  }

  // Saves a new preset. Returns { ok: true, preset } or { ok: false, error }.
  function addPreset(mode, name, settings) {
    const clean = String(name || "").replace(/\s+/g, " ").trim();
    if (!clean) return { ok: false, error: "Type a name for the preset." };
    if (clean.length > 40) return { ok: false, error: "Use a name of 40 characters or fewer." };
    const list = presets(mode);
    const taken = S.builtins[mode].concat(list).some((p) => p.name.toLowerCase() === clean.toLowerCase());
    if (taken) return { ok: false, error: "A preset with this name already exists." };
    if (list.length >= MAX_PRESETS) return { ok: false, error: "There are too many presets. Delete one first." };
    const preset = {
      id: "c" + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36),
      name: clean,
      settings: S.sanitize(mode, settings),
    };
    list.push(preset);
    write("presets:" + mode, list);
    return { ok: true, preset };
  }

  // Deletes a saved preset together with its history.
  function deletePreset(mode, id) {
    write("presets:" + mode, presets(mode).filter((p) => p.id !== id));
    remove("history:" + mode + ":" + id);
  }

  /* ---------- the settings last on screen ---------- */

  function current(mode) {
    const c = read("current:" + mode, null);
    if (!c || typeof c !== "object" || Array.isArray(c)) return null;
    return {
      presetId: typeof c.presetId === "string" ? c.presetId : null, // null means "Custom (not saved)"
      baseId: typeof c.baseId === "string" ? c.baseId : null, // the preset the settings were loaded from
      settings: S.sanitize(mode, c.settings),
    };
  }

  function setCurrent(mode, cur) {
    write("current:" + mode, { presetId: cur.presetId || null, baseId: cur.baseId || null, settings: cur.settings });
  }

  /* ---------- score history, one list per preset ---------- */

  function history(mode, id) {
    const list = read("history:" + mode + ":" + id, []);
    if (!Array.isArray(list)) return [];
    return list.filter((h) => h && typeof h.score === "number" && isFinite(h.score) && typeof h.secs === "number" && isFinite(h.secs));
  }

  function addHistory(mode, id, item) {
    const list = history(mode, id);
    list.push(item);
    write("history:" + mode + ":" + id, list.slice(-MAX_HISTORY));
  }

  function clearHistory(mode, id) {
    remove("history:" + mode + ":" + id);
  }

  init();

  MM.store = { init, prefs, setPrefs, presets, addPreset, deletePreset, current, setCurrent, history, addHistory, clearHistory };

  if (typeof module !== "undefined" && module.exports) module.exports = MM;
})(typeof window !== "undefined" ? window : globalThis);
