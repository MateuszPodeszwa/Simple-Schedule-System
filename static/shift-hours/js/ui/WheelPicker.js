/**
 * @file WheelPicker.js
 * The "regular" time picker opened by a double tap: a bottom sheet with one snapping wheel
 * of 15 minute times. It is built in the page rather than using the phone's own time input,
 * because browsers (iPhone Safari above all) will not reliably open their native picker
 * from script, and the native picker cannot be told where to start scrolling.
 *
 * The wheel runs from 12 hours before to 12 hours after its starting time, so the start
 * sits in the middle and midnight is crossed without a jump.
 *
 * @author Mateusz Podeszwa (https://github.com/MateuszPodeszwa)
 */
(function (root) {
  'use strict';

  const { TimeMath } = root.SU;

  /** Height of one wheel row in pixels. Must match .wheel__item in the CSS. */
  const ROW_PX = 48;

  /** Rows either side of the starting time. 48 rows of 15 minutes is 12 hours. */
  const HALF_ROWS = 48;

  /** Static markup. Holds no user data. */
  const TEMPLATE = `
    <div class="sheet__backdrop" data-ref="backdrop"></div>
    <div class="sheet__panel" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <div class="sheet__grabber" aria-hidden="true"></div>
      <div class="sheet__head">
        <button class="sheet__nav" type="button" data-ref="cancel">Cancel</button>
        <h2 class="sheet__title" id="sheet-title" data-ref="title"></h2>
        <button class="sheet__nav sheet__nav--done" type="button" data-ref="set">Done</button>
      </div>
      <div class="wheel-wrap">
        <div class="wheel__band" aria-hidden="true"></div>
        <div class="wheel" role="listbox" tabindex="0" data-ref="wheel" aria-labelledby="sheet-title"></div>
      </div>
      <button class="sheet__now" type="button" data-ref="now">Jump to now</button>
    </div>`;

  /**
   * Bottom sheet time wheel.
   */
  class WheelPicker {
    /**
     * @param {HTMLElement} mount Empty fixed element to draw into.
     * @param {{cue:Function}} feedback Sound and haptic service.
     * @example new WheelPicker(document.getElementById('wheel-sheet'), feedback)
     */
    constructor(mount, feedback) {
      this.mount = mount;
      this.feedback = feedback;
      this.options = null;
      this.index = HALF_ROWS;
      this.silent = false;
      this.scrollRaf = 0;
      this._build();
    }

    /**
     * Opens the sheet.
     * @param {Object} input
     * @param {string} input.title Heading, such as "Start time".
     * @param {number} input.baseMinutes Time the wheel opens on.
     * @param {number} input.nowMinutes Current time rounded to 15 minutes.
     * @param {(minutes:number) => void} input.onSet Called with the chosen time.
     * @param {HTMLElement} [input.returnFocus] Element to focus after closing.
     * @example wheel.open({ title: 'Start time', baseMinutes: 660, nowMinutes: 900, onSet: (m) => save(m) })
     */
    open({ title, baseMinutes, nowMinutes, onSet, returnFocus }) {
      this.options = { base: baseMinutes, now: nowMinutes, onSet, returnFocus };
      this.refs.title.textContent = title;
      this._fill(baseMinutes);
      this.mount.classList.add('is-visible');
      requestAnimationFrame(() => {
        this._scrollTo(HALF_ROWS, false);
        this.mount.classList.add('is-open');
        this.refs.wheel.focus({ preventScroll: true });
      });
    }

    /** Closes without changing anything. */
    close() {
      if (!this.options) return;
      const focus = this.options.returnFocus;
      this.options = null;
      this.mount.classList.remove('is-open');
      setTimeout(() => this.mount.classList.remove('is-visible'), 220);
      if (focus) focus.focus({ preventScroll: true });
    }

    /** @returns {number} Minutes of the row in the centre band. */
    get selectedMinutes() {
      return TimeMath.wrap(this.options.base + (this.index - HALF_ROWS) * TimeMath.STEP_MINUTES);
    }

    /**
     * Rebuilds the rows around a starting time.
     * @param {number} base Starting time in minutes.
     */
    _fill(base) {
      const wheel = this.refs.wheel;
      wheel.textContent = '';
      const frag = document.createDocumentFragment();
      frag.appendChild(this._spacer());
      for (let i = 0; i <= HALF_ROWS * 2; i++) {
        const minutes = TimeMath.wrap(base + (i - HALF_ROWS) * TimeMath.STEP_MINUTES);
        const row = document.createElement('div');
        row.className = 'wheel__item';
        row.setAttribute('role', 'option');
        row.id = 'wheel-opt-' + i;
        row.dataset.index = String(i);
        row.textContent = TimeMath.format(minutes);
        frag.appendChild(row);
      }
      frag.appendChild(this._spacer());
      wheel.appendChild(frag);
      this.rows = Array.from(wheel.querySelectorAll('.wheel__item'));
      this.index = -1;
    }

    /** @returns {HTMLElement} Empty space so the first and last rows can reach the centre. */
    _spacer() {
      const spacer = document.createElement('div');
      spacer.className = 'wheel__spacer';
      spacer.setAttribute('aria-hidden', 'true');
      return spacer;
    }

    /**
     * Scrolls a row into the centre band.
     * @param {number} index Row index.
     * @param {boolean} smooth Animate the scroll.
     */
    _scrollTo(index, smooth) {
      const clamped = Math.max(0, Math.min(this.rows.length - 1, index));
      this.silent = !smooth;
      this.refs.wheel.scrollTo({ top: clamped * ROW_PX, behavior: smooth ? 'smooth' : 'auto' });
      this._select(clamped, !smooth);
    }

    /**
     * Marks a row as chosen and gives a tick.
     * @param {number} index Row index.
     * @param {boolean} quiet Skip the tick (used when opening).
     */
    _select(index, quiet) {
      if (index === this.index) return;
      if (this.rows[this.index]) {
        this.rows[this.index].classList.remove('is-sel');
        this.rows[this.index].setAttribute('aria-selected', 'false');
      }
      this.index = index;
      const row = this.rows[index];
      row.classList.add('is-sel');
      row.setAttribute('aria-selected', 'true');
      this.refs.wheel.setAttribute('aria-activedescendant', row.id);
      if (!quiet) this.feedback.cue('tick', index - HALF_ROWS);
    }

    /** Handles wheel scrolling, once per frame. */
    _onScroll() {
      cancelAnimationFrame(this.scrollRaf);
      this.scrollRaf = requestAnimationFrame(() => {
        const index = Math.round(this.refs.wheel.scrollTop / ROW_PX);
        this._select(Math.max(0, Math.min(this.rows.length - 1, index)), this.silent);
        this.silent = false;
      });
    }

    /** Commits the centred time. */
    _commit() {
      if (!this.options) return;
      const minutes = this.selectedMinutes;
      const onSet = this.options.onSet;
      this.close();
      onSet(minutes);
    }

    /** Builds the markup and wires its controls. */
    _build() {
      this.mount.innerHTML = TEMPLATE;
      this.refs = {};
      this.mount.querySelectorAll('[data-ref]').forEach((el) => {
        this.refs[el.dataset.ref] = el;
      });
      const r = this.refs;
      r.wheel.addEventListener('scroll', () => this._onScroll(), { passive: true });
      r.wheel.addEventListener('click', (e) => {
        const row = e.target.closest('.wheel__item');
        if (row) this._scrollTo(Number(row.dataset.index), true);
      });
      r.wheel.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          this._scrollTo(this.index + (e.key === 'ArrowDown' ? 1 : -1), true);
        } else if (e.key === 'Enter') {
          e.preventDefault();
          this._commit();
        }
      });
      r.now.addEventListener('click', () => {
        const offset = TimeMath.wrap(this.options.now - this.options.base);
        const rows = (offset > 720 ? offset - 1440 : offset) / TimeMath.STEP_MINUTES;
        this._scrollTo(HALF_ROWS + rows, true);
      });
      r.cancel.addEventListener('click', () => this.close());
      r.backdrop.addEventListener('click', () => this.close());
      r.set.addEventListener('click', () => this._commit());
      this.mount.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') this.close();
      });
    }
  }

  root.SU.WheelPicker = WheelPicker;
})(window);
