/**
 * @file App.js
 * Wires the page together: the two time tiles, the plus and minus 15 buttons, the bubble
 * menu, the wheel picker, the result card, the undo toast, sound and the saved entry.
 *
 * Time tile gestures:
 *   - Tap: selects the tile, so the plus and minus 15 buttons act on it.
 *   - Double tap: opens the wheel picker (Start opens 4 hours before now, Finish on now).
 *   - Hold: opens the bubble menu. Lifting without moving cancels it.
 *
 * @author Mateusz Podeszwa (https://github.com/MateuszPodeszwa)
 */
(function (root) {
  'use strict';

  const { TimeMath, ShiftStore, FeedbackService, PressGestures, BubbleMenu, WheelPicker } = root.SU;

  /** Names shown to the user for each field. */
  const FIELD_LABEL = Object.freeze({ start: 'Start', finish: 'Finish' });

  /** Where an empty Start opens. Example: at 15:00 the pickers open on 11:00. */
  const START_DEFAULT_OFFSET_MIN = -240;

  /** How often the clock, live finish and 8 hour reset are checked, in milliseconds. */
  const CLOCK_TICK_MS = 5000;

  /** Shifts longer than this show a warning. */
  const LONG_SHIFT_MINUTES = 12 * 60;

  /** Hold a plus or minus button this long before it starts repeating. */
  const REPEAT_DELAY_MS = 450;

  /** Time between repeats while a plus or minus button is held. */
  const REPEAT_INTERVAL_MS = 140;

  /** How long the undo toast stays, in milliseconds. */
  const UNDO_MS = 5000;

  /** Placeholder shown for an empty time. */
  const EMPTY_TIME = '--:--';

  /**
   * The page controller.
   */
  class App {
    /**
     * @param {Document} doc The page document.
     * @example new App(document)
     */
    constructor(doc) {
      this.doc = doc;
      const storage = App.safeStorage();
      this.store = new ShiftStore({ storage });
      this.feedback = new FeedbackService({ storage });
      this.menu = new BubbleMenu(doc.getElementById('bubble-menu'), this.feedback);
      this.wheel = new WheelPicker(doc.getElementById('wheel-sheet'), this.feedback);
      this.tiles = {};
      this.undoTimer = 0;
      this.cacheDom();
      this.bindTiles();
      this.bindSteps();
      this.bindChrome();
      this.render();
      setInterval(() => this.tick(), CLOCK_TICK_MS);
    }

    /**
     * @returns {Storage|undefined} localStorage when it works, otherwise undefined (the page then
     *          keeps its state in memory only).
     */
    static safeStorage() {
      try {
        const s = window.localStorage;
        s.setItem('su-probe', '1');
        s.removeItem('su-probe');
        return s;
      } catch (e) {
        return undefined;
      }
    }

    /** @returns {Object} Current saved entry. */
    get state() {
      return this.store.state;
    }

    /** Looks up every element the controller changes. */
    cacheDom() {
      const d = this.doc;
      ['start', 'finish'].forEach((field) => {
        this.tiles[field] = {
          button: d.getElementById('tile-' + field),
          value: d.getElementById('value-' + field),
          hint: d.getElementById('hint-' + field),
        };
      });
      this.tilesGroup = d.getElementById('tiles');
      this.finishNow = d.getElementById('finish-now');
      this.hours = d.getElementById('result-hours');
      this.duration = d.getElementById('result-duration');
      this.range = d.getElementById('result-range');
      this.note = d.getElementById('result-note');
      this.noteWrap = d.getElementById('result-note-wrap');
      this.today = d.getElementById('today');
      this.soundButton = d.getElementById('sound-toggle');
      this.toast = d.getElementById('toast');
      this.toastText = d.getElementById('toast-text');
      this.toastUndo = d.getElementById('toast-undo');
    }

    // ---- Time helpers -------------------------------------------------------

    /** @returns {number} The current time rounded to 15 minutes. @example 15:11 gives 915. */
    nowMinutes() {
      return TimeMath.fromDate(new Date());
    }

    /** @returns {number|null} Finish in minutes: the clock while live, otherwise the manual value. */
    effectiveFinish() {
      return this.state.finishLive ? this.nowMinutes() : this.state.finish;
    }

    /**
     * @param {'start'|'finish'} field Field to read.
     * @returns {number|null} The field's current value in minutes.
     */
    valueOf(field) {
      return field === 'start' ? this.state.start : this.effectiveFinish();
    }

    /**
     * Where the pickers open: the field's value, or a default that puts the likely time in
     * reach (4 hours before now for Start, now for Finish).
     * @param {'start'|'finish'} field Field to open on.
     * @returns {number} Minutes since midnight.
     */
    baseFor(field) {
      const value = this.valueOf(field);
      if (value !== null) return value;
      return field === 'start' ? TimeMath.offset(this.nowMinutes(), START_DEFAULT_OFFSET_MIN) : this.nowMinutes();
    }

    // ---- Changing the entry -------------------------------------------------

    /**
     * Selects a field so the plus and minus buttons act on it.
     * @param {'start'|'finish'} field Field to select.
     */
    select(field) {
      if (this.state.selected === field) return;
      this.store.update({ selected: field });
      this.feedback.cue('select');
      this.render();
    }

    /**
     * Sets a field to a time. Setting Finish stops it following the clock.
     * @param {'start'|'finish'} field Field to set.
     * @param {number} minutes Minutes since midnight on the 15 minute grid.
     */
    setTime(field, minutes) {
      if (field === 'start') this.store.update({ start: minutes, selected: 'start' });
      else this.store.update({ finish: minutes, finishLive: false, selected: 'finish' });
    }

    /**
     * Sets Start to the rounded current time, or puts Finish back on the live clock.
     * @param {'start'|'finish'} field Field to set.
     */
    useNow(field) {
      if (field === 'start') this.setTime('start', this.nowMinutes());
      else this.store.update({ finish: null, finishLive: true, selected: 'finish' });
    }

    /**
     * Returns a field to its default: Start empty, Finish back on the live clock.
     * @param {'start'|'finish'} field Field to clear.
     */
    clearField(field) {
      if (field === 'start') this.store.update({ start: null, selected: 'start' });
      else this.store.update({ finish: null, finishLive: true, selected: 'finish' });
    }

    /**
     * Moves the selected field by a number of minutes.
     * @param {number} delta Minutes to add, such as 15 or -15.
     */
    stepBy(delta) {
      const field = this.state.selected;
      const current = this.valueOf(field);
      const base = current !== null ? current : this.baseFor(field);
      this.setTime(field, TimeMath.offset(base, current !== null ? delta : 0));
      this.feedback.cue(delta > 0 ? 'up' : 'down');
      this.render();
    }

    /**
     * Opens the wheel picker for a field.
     * @param {'start'|'finish'} field Field to edit.
     */
    openWheel(field) {
      this.feedback.cue('open');
      this.wheel.open({
        title: FIELD_LABEL[field] + ' time',
        baseMinutes: this.baseFor(field),
        nowMinutes: this.nowMinutes(),
        returnFocus: this.tiles[field].button,
        onSet: (minutes) => {
          this.setTime(field, minutes);
          this.feedback.cue('commit');
          this.render();
        },
      });
    }

    /** Clears both times and offers an undo. */
    clearAll() {
      const s = this.state;
      if (s.start === null && s.finishLive) return;
      const previous = Object.assign({}, s);
      this.store.reset();
      this.feedback.cue('clear');
      this.render();
      this.showUndo('Times cleared', () => {
        this.store.update(previous);
        this.feedback.cue('commit');
        this.render();
      });
    }

    /**
     * Shows the toast with an Undo button.
     * @param {string} text Message. @param {() => void} onUndo Called if Undo is pressed.
     */
    showUndo(text, onUndo) {
      clearTimeout(this.undoTimer);
      this.toastText.textContent = text;
      this.onUndo = onUndo;
      this.toast.hidden = false;
      this.undoTimer = setTimeout(() => {
        this.toast.hidden = true;
        this.onUndo = null;
      }, UNDO_MS);
    }

    // ---- Events -------------------------------------------------------------

    /** Attaches gestures and keyboard support to both time tiles. */
    bindTiles() {
      ['start', 'finish'].forEach((field) => {
        const tile = this.tiles[field];

        new PressGestures(tile.button, {
          onPress: () => this.feedback.unlock(),
          onTap: () => this.select(field),
          onDoubleTap: () => {
            this.select(field);
            this.openWheel(field);
          },
          onHoldStart: (point) => {
            this.select(field);
            this.feedback.cue('open');
            this.menu.open({
              label: FIELD_LABEL[field],
              anchor: point,
              baseMinutes: this.baseFor(field),
              nowMinutes: this.nowMinutes(),
            });
          },
          onHoldMove: (point) => this.menu.move(point),
          onHoldEnd: (point) => {
            this.menu.move(point);
            this.commitMenu(field);
          },
          onHoldCancel: () => this.menu.cancel(),
        });

        // Keyboard and screen reader activation (click with detail 0). Pointer users never reach this.
        tile.button.addEventListener('click', (e) => {
          if (e.detail !== 0) return;
          if (this.state.selected === field) this.openWheel(field);
          else this.select(field);
        });
      });

      this.finishNow.addEventListener('click', () => {
        this.feedback.unlock();
        this.useNow('finish');
        this.feedback.cue('commit');
        this.render();
      });
    }

    /**
     * Applies what the bubble menu returned.
     * @param {'start'|'finish'} field Field the menu was opened for.
     */
    commitMenu(field) {
      const action = this.menu.release();
      if (!action) {
        this.feedback.cue('cancel');
        return;
      }
      if (action.type === 'time') this.setTime(field, action.minutes);
      else if (action.type === 'now') this.useNow(field);
      else this.clearField(field);
      this.feedback.cue(action.type === 'clear' ? 'clear' : 'commit');
      this.render();
    }

    /** Attaches the plus and minus 15 buttons, with repeat while held. */
    bindSteps() {
      this.doc.querySelectorAll('[data-delta]').forEach((button) => {
        const delta = Number(button.dataset.delta);
        let delayTimer = null;
        let repeatTimer = null;

        const stop = () => {
          clearTimeout(delayTimer);
          clearInterval(repeatTimer);
          button.classList.remove('is-held');
        };

        button.addEventListener('pointerdown', (e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          this.feedback.unlock();
          this.stepBy(delta);
          button.classList.add('is-held');
          delayTimer = setTimeout(() => {
            repeatTimer = setInterval(() => this.stepBy(delta), REPEAT_INTERVAL_MS);
          }, REPEAT_DELAY_MS);
        });
        ['pointerup', 'pointercancel', 'pointerleave'].forEach((type) => button.addEventListener(type, stop));
        button.addEventListener('click', (e) => {
          if (e.detail === 0) this.stepBy(delta); // Keyboard activation only.
        });
        button.addEventListener('contextmenu', (e) => e.preventDefault());
      });
    }

    /** Attaches the sound toggle, the clear button, undo and the visibility refresh. */
    bindChrome() {
      this.soundButton.addEventListener('click', () => {
        this.feedback.unlock();
        this.feedback.setMuted(!this.feedback.muted);
        if (!this.feedback.muted) this.feedback.cue('select');
        this.renderSound();
      });

      this.doc.getElementById('reset').addEventListener('click', () => {
        this.feedback.unlock();
        this.clearAll();
      });

      this.toastUndo.addEventListener('click', () => {
        clearTimeout(this.undoTimer);
        this.toast.hidden = true;
        if (this.onUndo) this.onUndo();
        this.onUndo = null;
      });

      this.doc.addEventListener('visibilitychange', () => {
        if (!this.doc.hidden) this.tick();
      });
      window.addEventListener('pageshow', () => this.tick());
    }

    /** Runs on a timer: applies the 8 hour reset and refreshes the live finish. */
    tick() {
      this.store.expireIfStale();
      this.render();
    }

    // ---- Drawing ------------------------------------------------------------

    /** Redraws everything that depends on the entry or the clock. */
    render() {
      const s = this.state;
      this.today.textContent = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
      const finish = this.effectiveFinish();

      this.renderTile('start', s.start);
      this.renderTile('finish', finish);
      ['start', 'finish'].forEach((field) => {
        this.tiles[field].button.setAttribute('aria-pressed', String(s.selected === field));
      });
      this.tilesGroup.dataset.selected = s.selected;
      this.finishNow.hidden = s.finishLive;

      this.renderResult(s.start, finish);
      this.renderSound();
    }

    /**
     * Draws one time tile.
     * @param {'start'|'finish'} field Tile to draw.
     * @param {number|null} minutes Time to show.
     */
    renderTile(field, minutes) {
      const tile = this.tiles[field];
      tile.value.textContent = minutes === null ? EMPTY_TIME : TimeMath.format(minutes);
      tile.hint.textContent = '';
      if (field === 'finish' && this.state.finishLive) {
        tile.hint.append(Object.assign(this.doc.createElement('span'), { className: 'live-dot' }), 'Live');
      } else if (minutes === null) {
        tile.hint.textContent = 'Not set';
      } else {
        tile.hint.textContent = 'Set';
      }
    }

    /**
     * Draws the hours card.
     * @param {number|null} start Start in minutes.
     * @param {number|null} finish Finish in minutes.
     */
    renderResult(start, finish) {
      const empty = start === null || finish === null;
      this.hours.classList.toggle('is-empty', empty);
      if (empty) {
        this.hours.textContent = '0,00';
        this.duration.textContent = start === null ? 'Set start below' : 'Set finish below';
        this.range.textContent = '';
        this.setNote('');
        return;
      }
      const minutes = TimeMath.durationMinutes(start, finish);
      this.setHours(TimeMath.formatDecimal(minutes));
      this.duration.textContent = TimeMath.formatDuration(minutes);
      this.range.textContent = TimeMath.format(start) + ' → ' + TimeMath.format(finish);

      if (minutes > LONG_SHIFT_MINUTES) this.setNote('That is over 12 hours. Check both times.');
      else if (minutes === 0) this.setNote('Start and finish are the same, so this is 0 hours.');
      else if (finish < start) this.setNote('Finish is earlier than start, so this counts past midnight.');
      else this.setNote('');
    }

    /**
     * Shows the decimal hours with a short spring pop when the figure changes.
     * @param {string} text Hours text, such as "2,75".
     */
    setHours(text) {
      if (this.hours.textContent === text) return;
      this.hours.textContent = text;
      this.hours.classList.remove('is-changing');
      void this.hours.offsetWidth; // Restart the animation.
      this.hours.classList.add('is-changing');
    }

    /** @param {string} text Warning text, or '' to hide the note. */
    setNote(text) {
      this.note.textContent = text;
      this.noteWrap.hidden = text === '';
    }

    /** Draws the sound toggle state. */
    renderSound() {
      const muted = this.feedback.muted;
      this.soundButton.setAttribute('aria-pressed', String(!muted));
      this.soundButton.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
      this.soundButton.querySelector('.icon-on').hidden = muted;
      this.soundButton.querySelector('.icon-off').hidden = !muted;
    }
  }

  root.SU.App = App;
  new App(document);
})(window);
