/**
 * @file RulerModel.js
 * Pure state machine for the quick time ruler. No DOM access, so it can be tested in Node.
 *
 * Two stages, driven only by horizontal finger position:
 *   1. Hours (coarse): dragging right adds whole hours, left removes them.
 *   2. Minutes (fine): holding still on an hour for a moment zooms in, so the same drag now
 *      moves in 15 minute steps within that hour (12:00, 12:15, 12:30, 12:45, 13:00).
 *      Going past either end of the hour drops back to hours, so an accidental zoom is
 *      undone just by carrying on.
 * Values are "unwrapped" minutes (they may go below 0 or above 1439 near midnight).
 * Wrap them with TimeMath.wrap before showing them.
 *
 * @author Mateusz Podeszwa (https://github.com/MateuszPodeszwa)
 */
(function (root) {
  'use strict';

  /**
   * Default tuning. Example: with hourPx 36, a 72px drag to the right adds 2 hours.
   */
  const DEFAULTS = Object.freeze({
    hourPx: 36, // Finger travel per hour in the hours stage.
    quarterPx: 44, // Finger travel per 15 minutes in the minutes stage.
    rangeMinutes: 360, // Reach either side of the starting hour (6 hours).
    dwellMs: 450, // Holding still this long in the hours stage zooms into minutes.
    dwellTolerancePx: 6, // Movement smaller than this still counts as holding still.
  });

  /**
   * @param {number} m Minutes.
   * @param {number} step Grid size in minutes.
   * @returns {number} m rounded to the grid.
   * @example snap(800, 60) // 780
   */
  function snap(m, step) {
    return Math.round(m / step) * step;
  }

  /**
   * A snapshot of the ruler, used for drawing.
   * @typedef {Object} RulerState
   * @property {'coarse'|'fine'} mode Hours or minutes stage.
   * @property {number} value Continuous value under the pointer (unwrapped minutes).
   * @property {number} snapped Value the ruler would commit now.
   * @property {number|null} fineHour Hour being refined in the minutes stage.
   * @property {number} lo Lowest reachable value.
   * @property {number} hi Highest reachable value.
   */

  /**
   * Horizontal drag to time, in two stages.
   */
  class RulerModel {
    /**
     * @param {Partial<typeof DEFAULTS>} [options] Tuning overrides.
     * @example const ruler = new RulerModel({ hourPx: 40 });
     */
    constructor(options = {}) {
      this.o = Object.assign({}, DEFAULTS, options);
      this.mode = 'coarse';
      this.value = 0;
    }

    /**
     * Starts a drag.
     * @param {number} initialMinutes The field's time (or default). Rounded to the nearest hour.
     * @param {number} x Finger x when the ruler appears.
     * @param {number} t Time stamp in milliseconds.
     * @returns {RulerState} Starting state.
     * @example ruler.begin(800, 195, performance.now()).snapped // 780 (13:00)
     */
    begin(initialMinutes, x, t) {
      const hour = snap(initialMinutes, 60);
      this.origin = hour;
      this.lo = hour - this.o.rangeMinutes;
      this.hi = hour + this.o.rangeMinutes;
      this.mode = 'coarse';
      this.fineHour = null;
      this.anchorValue = hour;
      this.anchorX = x;
      this.x = x;
      this.dwellX = x;
      this.dwellAt = t;
      this.value = hour;
      return this.snapshot();
    }

    /**
     * Updates the finger position.
     * @param {number} x Finger x.
     * @param {number} t Time stamp in milliseconds.
     * @returns {RulerState} New state.
     * @example ruler.move(231, t).snapped // one hour later after a 36px drag
     */
    move(x, t) {
      this.x = x;
      if (Math.abs(x - this.dwellX) > this.o.dwellTolerancePx) {
        this.dwellX = x;
        this.dwellAt = t;
      }
      return this._recompute(t);
    }

    /**
     * Re-checks the hold-still timer without movement. Call it every frame.
     * @param {number} t Time stamp in milliseconds.
     * @returns {RulerState} New state (may have zoomed into minutes).
     */
    tick(t) {
      return this._recompute(t);
    }

    /**
     * Shifts the ruler one step without finger movement, for when the finger is at the
     * screen edge and cannot travel further.
     * @param {-1|1} direction -1 earlier, 1 later.
     * @param {number} t Time stamp in milliseconds.
     * @returns {RulerState} New state.
     * @example ruler.nudge(1, t) // one hour later in the hours stage
     */
    nudge(direction, t) {
      this.anchorValue += direction * (this.mode === 'coarse' ? 60 : 15);
      this.dwellX = this.x;
      this.dwellAt = t;
      return this._recompute(t);
    }

    /** @returns {number} The value that would be committed: whole hours, or 15 minute steps. */
    get snapped() {
      const s = snap(this.value, this.mode === 'coarse' ? 60 : 15);
      return Math.min(this.hi, Math.max(this.lo, s));
    }

    /** @returns {RulerState} Current state. */
    snapshot() {
      return {
        mode: this.mode,
        value: this.value,
        snapped: this.snapped,
        fineHour: this.fineHour,
        lo: this.lo,
        hi: this.hi,
      };
    }

    /** @returns {number} Minutes per pixel of finger travel in the current stage. */
    _mpp() {
      return this.mode === 'coarse' ? 60 / this.o.hourPx : 15 / this.o.quarterPx;
    }

    /**
     * Works out the value from the finger, applies the limits and stage changes.
     * @param {number} t Time stamp in milliseconds.
     * @returns {RulerState} New state.
     */
    _recompute(t) {
      let raw = this.anchorValue + (this.x - this.anchorX) * this._mpp();
      // Re-anchor at the limits, so dragging back responds at once instead of after a dead zone.
      if (raw > this.hi) {
        this.anchorValue -= raw - this.hi;
        raw = this.hi;
      } else if (raw < this.lo) {
        this.anchorValue += this.lo - raw;
        raw = this.lo;
      }
      this.value = raw;

      if (this.mode === 'fine') {
        const s = snap(raw, 15);
        if (s > this.fineHour + 60) this._toCoarse(this.fineHour + 60, t);
        else if (s < this.fineHour) this._toCoarse(this.fineHour, t);
      } else if (t - this.dwellAt >= this.o.dwellMs) {
        this._toFine(snap(raw, 60));
      }
      return this.snapshot();
    }

    /** @param {number} hour Hour to refine, in minutes. Enters the minutes stage. */
    _toFine(hour) {
      this.mode = 'fine';
      this.fineHour = hour;
      this.anchorValue = hour;
      this.anchorX = this.x;
      this.value = hour;
    }

    /**
     * Leaves the minutes stage at an hour boundary.
     * @param {number} value Boundary hour in minutes.
     * @param {number} t Time stamp, restarts the hold-still timer.
     */
    _toCoarse(value, t) {
      this.mode = 'coarse';
      this.fineHour = null;
      this.anchorValue = value;
      this.anchorX = this.x;
      this.value = value;
      this.dwellX = this.x;
      this.dwellAt = t;
    }
  }

  RulerModel.DEFAULTS = DEFAULTS;

  root.SU = root.SU || {};
  root.SU.RulerModel = RulerModel;
  if (typeof module !== 'undefined' && module.exports) module.exports = RulerModel;
})(typeof window !== 'undefined' ? window : globalThis);
