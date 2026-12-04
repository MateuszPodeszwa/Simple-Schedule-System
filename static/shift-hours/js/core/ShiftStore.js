/**
 * @file ShiftStore.js
 * Holds the current shift entry and keeps it across page refreshes.
 * The entry is wiped once it is older than the hard reset window (8 hours by default),
 * measured from the moment the first time was entered. Storage and clock are injected
 * so the class can be tested without a browser.
 *
 * @author Mateusz Podeszwa (https://github.com/MateuszPodeszwa)
 */
(function (root) {
  'use strict';

  /** Storage key for the saved entry. Bump the suffix if the saved shape changes. */
  const DEFAULT_KEY = 'su-shift-hours:v1';

  /** Hard reset window in milliseconds. Example: an entry created at 12:00 is wiped after 20:00. */
  const EIGHT_HOURS_MS = 8 * 60 * 60 * 1000;

  /**
   * Minimal in memory replacement for localStorage, used when real storage is blocked.
   */
  class MemoryStorage {
    constructor() {
      this.map = new Map();
    }
    /** @param {string} key @returns {string|null} Stored text. */
    getItem(key) {
      return this.map.has(key) ? this.map.get(key) : null;
    }
    /** @param {string} key @param {string} value Text to keep. */
    setItem(key, value) {
      this.map.set(key, String(value));
    }
    /** @param {string} key Entry to forget. */
    removeItem(key) {
      this.map.delete(key);
    }
  }

  /**
   * @param {*} n Candidate value.
   * @returns {boolean} True for a whole minute count from 0 to 1439.
   * @example isMinute(810) // true
   */
  function isMinute(n) {
    return Number.isInteger(n) && n >= 0 && n < 1440;
  }

  /**
   * The saved shape of one shift entry.
   * @typedef {Object} ShiftState
   * @property {number|null} start Start in minutes since midnight.
   * @property {number|null} finish Manual finish in minutes since midnight.
   * @property {boolean} finishLive True while finish follows the clock.
   * @property {'start'|'finish'} selected Field the plus and minus buttons act on.
   * @property {number|null} createdAt Epoch milliseconds of the first entry, or null.
   */

  /**
   * Persists a ShiftState with a hard expiry.
   */
  class ShiftStore {
    /**
     * @param {Object} [options]
     * @param {{getItem:Function,setItem:Function,removeItem:Function}} [options.storage] Storage to use.
     * @param {() => number} [options.clock] Returns epoch milliseconds.
     * @param {string} [options.key] Storage key.
     * @param {number} [options.maxAgeMs] Hard reset window in milliseconds.
     * @example new ShiftStore({ storage: window.localStorage })
     */
    constructor(options = {}) {
      this.storage = options.storage || new MemoryStorage();
      this.clock = options.clock || Date.now;
      this.key = options.key || DEFAULT_KEY;
      this.maxAgeMs = options.maxAgeMs === undefined ? EIGHT_HOURS_MS : options.maxAgeMs;
      /** @type {ShiftState} */
      this.state = this._read();
    }

    /**
     * @returns {ShiftState} A fresh, empty entry. Finish follows the clock by default.
     */
    static defaults() {
      return { start: null, finish: null, finishLive: true, selected: 'start', createdAt: null };
    }

    /**
     * Merges a change into the entry and saves it. The first real time entered starts the
     * 8 hour clock; later changes never extend it.
     * @param {Partial<ShiftState>} patch Fields to change.
     * @returns {ShiftState} The new entry.
     * @example store.update({ start: 810 })
     */
    update(patch) {
      const next = Object.assign({}, this.state, patch);
      const hasData = next.start !== null || (next.finish !== null && !next.finishLive);
      if (next.createdAt === null && hasData) next.createdAt = this.clock();
      this.state = next;
      this._write();
      return next;
    }

    /**
     * Wipes the entry if it is older than the hard reset window.
     * @returns {boolean} True if the entry was wiped.
     * @example if (store.expireIfStale()) render();
     */
    expireIfStale() {
      if (!this._isStale(this.state)) return false;
      this.reset();
      return true;
    }

    /**
     * Clears the entry and the saved copy.
     * @returns {ShiftState} The empty entry.
     */
    reset() {
      this.state = ShiftStore.defaults();
      try {
        this.storage.removeItem(this.key);
      } catch (e) {
        /* Storage may be blocked. The in memory state is already clear. */
      }
      return this.state;
    }

    /**
     * @param {ShiftState} state Entry to test.
     * @returns {boolean} True when the entry is older than the hard reset window.
     */
    _isStale(state) {
      return state.createdAt !== null && this.clock() - state.createdAt > this.maxAgeMs;
    }

    /**
     * Reads, validates and expires the saved entry.
     * @returns {ShiftState} A safe entry, empty when nothing valid is saved.
     */
    _read() {
      try {
        const raw = this.storage.getItem(this.key);
        if (!raw) return ShiftStore.defaults();
        const saved = JSON.parse(raw);
        const clean = {
          start: isMinute(saved.start) ? saved.start : null,
          finish: isMinute(saved.finish) ? saved.finish : null,
          finishLive: typeof saved.finishLive === 'boolean' ? saved.finishLive : true,
          selected: saved.selected === 'finish' ? 'finish' : 'start',
          createdAt: Number.isFinite(saved.createdAt) ? saved.createdAt : null,
        };
        if (this._isStale(clean)) {
          this.storage.removeItem(this.key);
          return ShiftStore.defaults();
        }
        return clean;
      } catch (e) {
        return ShiftStore.defaults();
      }
    }

    /** Saves the entry. Failures are ignored because the page works without storage. */
    _write() {
      try {
        this.storage.setItem(this.key, JSON.stringify(this.state));
      } catch (e) {
        /* Storage may be full or blocked. */
      }
    }
  }

  ShiftStore.MemoryStorage = MemoryStorage;
  ShiftStore.EIGHT_HOURS_MS = EIGHT_HOURS_MS;

  root.SU = root.SU || {};
  root.SU.ShiftStore = ShiftStore;
  if (typeof module !== 'undefined' && module.exports) module.exports = ShiftStore;
})(typeof window !== 'undefined' ? window : globalThis);
