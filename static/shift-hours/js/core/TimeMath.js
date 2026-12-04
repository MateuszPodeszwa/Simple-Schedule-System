/**
 * @file TimeMath.js
 * Pure time arithmetic for shift hours. No DOM access, so it can be unit tested in Node.
 * All times are "minutes since midnight" (0 to 1439) on a 15 minute grid.
 *
 * @author Mateusz Podeszwa (https://github.com/MateuszPodeszwa)
 */
(function (root) {
  'use strict';

  /** Rounding grid in minutes. Example: with 15, 15:11 becomes 15:15 and 15:05 becomes 15:00. */
  const STEP_MINUTES = 15;

  /** Minutes in one day, used to wrap past midnight. Example: wrap(1450) === 10. */
  const MINUTES_PER_DAY = 1440;

  /** Separator written on the paper board. Example: 2.75 hours is shown as "2,75". */
  const DECIMAL_SEPARATOR = ',';

  /**
   * Static helpers for rounding, formatting and measuring shift times.
   */
  class TimeMath {
    /**
     * Wraps any minute count into 0..1439.
     * @param {number} minutes Any number of minutes, positive or negative.
     * @returns {number} Minutes since midnight.
     * @example TimeMath.wrap(-15) // 1425 (23:45)
     */
    static wrap(minutes) {
      return ((Math.round(minutes) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
    }

    /**
     * Rounds minutes to the nearest 15 minute step and wraps past midnight.
     * @param {number} minutes Minutes since midnight, may include fractions.
     * @returns {number} Minutes on the 15 minute grid.
     * @example TimeMath.roundToStep(911) // 915 (15:11 becomes 15:15)
     */
    static roundToStep(minutes) {
      return TimeMath.wrap(Math.round(minutes / STEP_MINUTES) * STEP_MINUTES);
    }

    /**
     * Converts a Date to rounded minutes since midnight, using local time.
     * @param {Date} date The moment to convert.
     * @returns {number} Rounded minutes since midnight.
     * @example TimeMath.fromDate(new Date(2026, 11, 3, 15, 11)) // 915
     */
    static fromDate(date) {
      const exact = date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60;
      return TimeMath.roundToStep(exact);
    }

    /**
     * Moves a time by a number of minutes and keeps it on the grid.
     * @param {number} minutes Starting minutes since midnight.
     * @param {number} delta Minutes to add (negative to subtract).
     * @returns {number} New minutes since midnight.
     * @example TimeMath.offset(0, -15) // 1425 (00:00 minus 15 minutes is 23:45)
     */
    static offset(minutes, delta) {
      return TimeMath.roundToStep(minutes + delta);
    }

    /**
     * Formats minutes as a 24 hour clock string.
     * @param {number} minutes Minutes since midnight.
     * @returns {string} "HH:MM".
     * @example TimeMath.format(810) // "13:30"
     */
    static format(minutes) {
      const h = Math.floor(minutes / 60);
      const m = minutes % 60;
      return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
    }

    /**
     * Parses an "HH:MM" string (as produced by an input of type time).
     * @param {string} text Clock text.
     * @returns {number|null} Minutes since midnight, or null if the text is not a valid time.
     * @example TimeMath.parse("13:30") // 810
     */
    static parse(text) {
      const match = /^(\d{1,2}):(\d{2})/.exec(text || '');
      if (!match) return null;
      const h = Number(match[1]);
      const m = Number(match[2]);
      if (h > 23 || m > 59) return null;
      return h * 60 + m;
    }

    /**
     * Length of a shift in minutes. A finish earlier than the start counts as past midnight.
     * @param {number} start Start in minutes since midnight.
     * @param {number} finish Finish in minutes since midnight.
     * @returns {number} Minutes worked, 0 to 1439.
     * @example TimeMath.durationMinutes(810, 915) // 105 (13:30 to 15:15)
     * @example TimeMath.durationMinutes(1320, 120) // 240 (22:00 to 02:00)
     */
    static durationMinutes(start, finish) {
      return TimeMath.wrap(finish - start);
    }

    /**
     * Formats a duration as the decimal hours written on the board.
     * @param {number} durationMinutes Minutes worked.
     * @returns {string} Hours with two decimals and a comma.
     * @example TimeMath.formatDecimal(165) // "2,75"
     */
    static formatDecimal(durationMinutes) {
      return (durationMinutes / 60).toFixed(2).replace('.', DECIMAL_SEPARATOR);
    }

    /**
     * Formats a duration in plain words.
     * @param {number} durationMinutes Minutes worked.
     * @returns {string} For example "2 h 45 min".
     * @example TimeMath.formatDuration(165) // "2 h 45 min"
     * @example TimeMath.formatDuration(180) // "3 h"
     * @example TimeMath.formatDuration(45) // "45 min"
     */
    static formatDuration(durationMinutes) {
      const h = Math.floor(durationMinutes / 60);
      const m = durationMinutes % 60;
      if (h === 0 && m === 0) return '0 min';
      if (h === 0) return m + ' min';
      if (m === 0) return h + ' h';
      return h + ' h ' + m + ' min';
    }
  }

  TimeMath.STEP_MINUTES = STEP_MINUTES;
  TimeMath.MINUTES_PER_DAY = MINUTES_PER_DAY;

  root.SU = root.SU || {};
  root.SU.TimeMath = TimeMath;
  if (typeof module !== 'undefined' && module.exports) module.exports = TimeMath;
})(typeof window !== 'undefined' ? window : globalThis);
