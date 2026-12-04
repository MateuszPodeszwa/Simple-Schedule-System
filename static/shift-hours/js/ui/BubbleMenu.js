/**
 * @file BubbleMenu.js
 * Press-and-hold menu that grows out from under the thumb as liquid bubbles (a gooey
 * Floating Action Button cluster), then morphs into the time ruler when the thumb goes down.
 *
 * How the liquid look works on the web: the bubbles are plain divs inside one layer with an
 * SVG "goo" filter (blur, then a sharp alpha threshold). Where two blurred bubbles overlap,
 * the threshold joins them into one blob, so they appear to bud off and melt back together.
 * Icons and text sit on a second layer without the filter so they stay crisp.
 *
 * The menu never takes the pointer. The pressed tile keeps it (pointer capture) and calls
 * open, move, release and cancel. Selection is decided by direction, not by hitting a target.
 *
 * @author Mateusz Podeszwa (https://github.com/MateuszPodeszwa)
 */
(function (root) {
  'use strict';

  const { TimeMath, BubbleGeometry, RulerModel, RulerView } = root.SU;
  const B = BubbleGeometry.CONSTANTS;

  /** Finger closer than this to a screen edge keeps the ruler moving. */
  const EDGE_PX = 28;

  /** Delay between automatic steps while the finger rests at an edge. */
  const EDGE_REPEAT_MS = 280;

  /** Time for the close animation before the overlay is hidden. */
  const CLOSE_MS = 180;

  /** The parts of the cluster, in the order they bud off. */
  const PARTS = ['core', 'now', 'clear', 'pick'];

  /** Hint banner text for each target. */
  const TIPS = Object.freeze({
    none: 'Up: now. Right: clear. Down: pick a time.',
    left: 'Let go to cancel.',
    now: 'Let go to set it to now.',
    clear: 'Let go to clear it.',
    pick: 'Keep going down to pick a time.',
  });

  /** Static markup. Holds no user data. */
  const TEMPLATE = `
    <svg class="bm__defs" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        <filter id="su-goo" x="-50%" y="-50%" width="200%" height="200%" color-interpolation-filters="sRGB">
          <feGaussianBlur in="SourceGraphic" stdDeviation="9" result="blur"/>
          <feColorMatrix in="blur" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9" result="goo"/>
          <feComposite in="SourceGraphic" in2="goo" operator="atop"/>
        </filter>
      </defs>
    </svg>
    <div class="bm__scrim"></div>
    <p class="bm__tip" data-ref="tip"></p>
    <div class="bm__goo">
      <div class="bm__blob" data-part="core"></div>
      <div class="bm__blob" data-part="now"></div>
      <div class="bm__blob" data-part="clear"></div>
      <div class="bm__blob" data-part="pick"></div>
      <div class="bm__blob bm__blob--pill" data-part="pill"></div>
    </div>
    <div class="bm__labels">
      <div class="bm__label bm__label--core" data-part="core"><span data-ref="field"></span></div>
      <div class="bm__label" data-part="now">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
        <span data-ref="now"></span>
      </div>
      <div class="bm__label" data-part="clear">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>
      </div>
      <div class="bm__label" data-part="pick">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M3 17h18M6 17v-4M10 17v-7M14 17v-4M18 17v-7"/></svg>
      </div>
    </div>
    <div class="bm__slider" data-ref="slider">
      <canvas class="bm__canvas" data-ref="canvas"></canvas>
      <div class="bm__pointer" aria-hidden="true"></div>
      <div class="bm__row">
        <div class="bm__mode"><strong data-ref="mode"></strong><span data-ref="help"></span></div>
        <div class="bm__value" data-ref="value"></div>
      </div>
    </div>`;

  /**
   * Result of the menu when the thumb lifts. Null means "cancelled, change nothing".
   * @typedef {{type:'time',minutes:number}|{type:'now'}|{type:'clear'}|null} MenuResult
   */

  /**
   * The liquid bubble menu with its ruler.
   */
  class BubbleMenu {
    /**
     * @param {HTMLElement} mount Empty fixed overlay element to draw into.
     * @param {{cue:Function}} feedback Sound and haptic service.
     * @example new BubbleMenu(document.getElementById('bubble-menu'), feedback)
     */
    constructor(mount, feedback) {
      this.mount = mount;
      this.feedback = feedback;
      this.model = new RulerModel();
      this.session = null;
      this.raf = 0;
      this.closeTimer = 0;
      this._build();
    }

    /** @returns {boolean} True while a thumb is holding the menu open. */
    get isOpen() {
      return this.session !== null;
    }

    /**
     * Opens the cluster under the thumb.
     * @param {Object} input
     * @param {string} input.label Field name, such as "Start".
     * @param {{x:number,y:number}} input.anchor Where the hold started.
     * @param {number} input.baseMinutes Time the ruler starts on (the field's value or default).
     * @param {number} input.nowMinutes Current time rounded to 15 minutes.
     * @example menu.open({ label: 'Start', anchor: { x: 100, y: 700 }, baseMinutes: 660, nowMinutes: 900 })
     */
    open({ label, anchor, baseMinutes, nowMinutes }) {
      clearTimeout(this.closeTimer);
      this.mount.classList.add('is-visible');
      this.mount.classList.remove('is-slider');
      const width = this.mount.clientWidth || window.innerWidth;
      const height = this.mount.clientHeight || window.innerHeight;

      this.session = {
        label,
        base: baseMinutes,
        now: nowMinutes,
        anchor,
        point: anchor,
        width,
        height,
        layout: BubbleGeometry.cluster(width, height, anchor),
        phase: 'cluster',
        target: null,
      };
      this.refs.field.textContent = label;
      this.refs.now.textContent = 'Now ' + TimeMath.format(nowMinutes);
      this._setTip('none');

      // Start every bubble folded into the core, then let them bud out on the next frame.
      const core = this.session.layout.core;
      PARTS.concat('pill').forEach((part) => {
        this._box(part, { x: core.x, y: core.y, w: B.SAT, h: B.SAT, scale: 0.2, opacity: 0, instant: true });
      });
      void this.mount.offsetWidth;
      requestAnimationFrame(() => {
        if (!this.session) return;
        this.mount.classList.add('is-open');
        this._layoutCluster();
      });
    }

    /**
     * Follows the thumb.
     * @param {{x:number,y:number}} point Finger position.
     */
    move(point) {
      const s = this.session;
      if (!s) return;
      s.point = point;
      const dx = point.x - s.anchor.x;
      const dy = point.y - s.anchor.y;

      if (s.phase === 'slider') {
        if (dy < B.SLIDER_EXIT) {
          this._exitSlider();
          return;
        }
        this.model.move(point.x, performance.now());
        return;
      }

      const target = BubbleGeometry.direction(dx, dy);
      if (target === 'pick' && dy > B.SLIDER_ENTER) {
        this._enterSlider(point);
        return;
      }
      if (target !== s.target) {
        s.target = target;
        if (target) this.feedback.cue('select');
        this._setTip(target || (Math.hypot(dx, dy) >= B.DEAD_ZONE ? 'left' : 'none'));
      }
      this._layoutCluster();
    }

    /**
     * Closes the menu and returns what the thumb chose.
     * @returns {MenuResult} Chosen action, or null if nothing was chosen.
     */
    release() {
      const s = this.session;
      if (!s) return null;
      let result = null;
      if (s.phase === 'slider') result = { type: 'time', minutes: TimeMath.wrap(this.model.snapped) };
      else if (s.target === 'now') result = { type: 'now' };
      else if (s.target === 'clear') result = { type: 'clear' };
      this._close();
      return result;
    }

    /** Closes without choosing anything (for example when the browser cancels the touch). */
    cancel() {
      if (this.session) this._close();
    }

    // ---- Cluster -------------------------------------------------------------

    /** Positions the cluster bubbles for the current finger position and target. */
    _layoutCluster() {
      const s = this.session;
      const L = s.layout;
      const dx = s.point.x - s.anchor.x;
      const dy = s.point.y - s.anchor.y;
      const len = Math.hypot(dx, dy) || 1;
      const pull = Math.min(len * 0.4, B.CORE_FOLLOW);

      // The core leans towards the finger, stretching the liquid neck to the chosen bubble.
      this._box('core', { x: L.core.x + (dx / len) * pull, y: L.core.y + (dy / len) * pull, w: L.core.w, h: L.core.h });
      ['now', 'clear', 'pick'].forEach((part) => {
        const box = L[part];
        this._box(part, { x: box.x, y: box.y, w: box.w, h: box.h, scale: s.target === part ? 1.15 : 1 });
        this._part(part).forEach((el) => el.classList.toggle('is-active', s.target === part));
      });
      this._box('pill', { x: L.pick.x, y: L.pick.y, w: B.SAT, h: B.SAT, opacity: 0, instant: true });
    }

    // ---- Ruler ---------------------------------------------------------------

    /**
     * Morphs the bottom bubble into the ruler pill and starts the ruler.
     * @param {{x:number,y:number}} point Finger position.
     */
    _enterSlider(point) {
      const s = this.session;
      s.phase = 'slider';
      s.target = 'pick';
      this.mount.classList.add('is-slider');

      const pill = BubbleGeometry.pill(s.width, s.height, point.y);
      s.pill = pill;
      const L = s.layout;
      // Everything melts into the pill: satellites shrink into its path, the pill grows from the bottom bubble.
      this._box('core', { x: L.core.x, y: pill.y, w: B.CORE, h: B.CORE, scale: 0.2, opacity: 0 });
      this._box('now', { x: L.now.x, y: pill.y, w: L.now.w, h: L.now.h, scale: 0.2, opacity: 0 });
      this._box('clear', { x: L.clear.x, y: pill.y, w: B.SAT, h: B.SAT, scale: 0.2, opacity: 0 });
      this._box('pick', { x: L.pick.x, y: pill.y, w: B.SAT, h: B.SAT, scale: 0.4, opacity: 0 });
      this._box('pill', { x: pill.x, y: pill.y, w: pill.w, h: pill.h, radius: 44 });

      const slider = this.refs.slider;
      slider.style.left = pill.x - pill.w / 2 + 'px';
      slider.style.top = pill.y - pill.h / 2 + 'px';
      slider.style.width = pill.w + 'px';
      slider.style.height = pill.h + 'px';
      const canvas = this.refs.canvas;
      this.view.resize(canvas.clientWidth || pill.w - 36, canvas.clientHeight || 68);

      const state = this.model.begin(s.base, point.x, performance.now());
      s.display = state.value;
      s.spacing = RulerView.SPACING.coarse;
      s.lastSnapped = state.snapped;
      s.lastMode = state.mode;
      s.edgeAt = 0;
      this.feedback.cue('open');
      this._renderRuler(state);
      this._loop();
    }

    /** Returns from the ruler to the bubbles when the thumb comes back up. */
    _exitSlider() {
      const s = this.session;
      cancelAnimationFrame(this.raf);
      s.phase = 'cluster';
      s.target = null;
      this.mount.classList.remove('is-slider');
      this._setTip('none');
      this.feedback.cue('cancel');
      this._layoutCluster();
    }

    /** Frame loop while the ruler is showing: hold-still timer, edge scroll, smooth drawing. */
    _loop() {
      const step = (t) => {
        const s = this.session;
        if (!s || s.phase !== 'slider') return;
        let state = this.model.tick(t);

        const x = s.point.x;
        const edge = x < EDGE_PX ? -1 : x > s.width - EDGE_PX ? 1 : 0;
        if (edge && t - s.edgeAt > EDGE_REPEAT_MS) {
          s.edgeAt = t;
          state = this.model.nudge(edge, t);
        }

        if (state.mode !== s.lastMode) {
          s.lastMode = state.mode;
          this.feedback.cue(state.mode === 'fine' ? 'zoom' : 'unzoom');
        }
        if (state.snapped !== s.lastSnapped) {
          s.lastSnapped = state.snapped;
          this.feedback.cue('tick', (state.snapped - this.model.origin) / 15);
        }

        const targetSpacing = RulerView.SPACING[state.mode];
        s.display += (state.value - s.display) * 0.4;
        s.spacing += (targetSpacing - s.spacing) * 0.22;
        this._renderRuler(state);
        this.raf = requestAnimationFrame(step);
      };
      cancelAnimationFrame(this.raf);
      this.raf = requestAnimationFrame(step);
    }

    /**
     * Draws the ruler and its text for one frame.
     * @param {Object} state RulerState from the model.
     */
    _renderRuler(state) {
      const s = this.session;
      this.view.draw({
        display: s.display,
        spacing: s.spacing,
        mode: state.mode,
        fineHour: state.fineHour,
        lo: state.lo,
        hi: state.hi,
      });
      const coarse = state.mode === 'coarse';
      this._text(this.refs.mode, s.label + (coarse ? ': hours' : ': minutes'));
      this._text(this.refs.help, coarse ? 'Hold still to pick minutes' : 'Go past the hour to change it');
      this._text(this.refs.value, TimeMath.format(TimeMath.wrap(state.snapped)));
    }

    // ---- Shared --------------------------------------------------------------

    /** Hides the overlay after a short fade. */
    _close() {
      cancelAnimationFrame(this.raf);
      this.session = null;
      this.mount.classList.remove('is-open');
      this.closeTimer = setTimeout(() => {
        this.mount.classList.remove('is-visible', 'is-slider');
      }, CLOSE_MS);
    }

    /**
     * Places a bubble (and its label) by its centre.
     * @param {string} part Part name.
     * @param {Object} box
     * @param {number} box.x Centre x. @param {number} box.y Centre y.
     * @param {number} box.w Width. @param {number} box.h Height.
     * @param {number} [box.scale] Scale, default 1. @param {number} [box.opacity] Opacity, default 1.
     * @param {number} [box.radius] Corner radius, default fully round.
     * @param {boolean} [box.instant] Skip the transition.
     */
    _box(part, { x, y, w, h, scale = 1, opacity = 1, radius = null, instant = false }) {
      this._part(part).forEach((el) => {
        el.style.transitionDuration = instant ? '0ms' : '';
        el.style.width = w + 'px';
        el.style.height = h + 'px';
        el.style.borderRadius = radius === null ? Math.min(w, h) / 2 + 'px' : radius + 'px';
        el.style.opacity = String(opacity);
        el.style.transform = 'translate(' + (x - w / 2) + 'px,' + (y - h / 2) + 'px) scale(' + scale + ')';
      });
    }

    /** @param {string} part Part name. @returns {HTMLElement[]} Its bubble and label elements. */
    _part(part) {
      return this.parts[part] || [];
    }

    /** @param {keyof TIPS} key Which hint to show. */
    _setTip(key) {
      this._text(this.refs.tip, TIPS[key]);
    }

    /** Sets text only when it changed, to avoid layout work every frame. */
    _text(el, text) {
      if (el.textContent !== text) el.textContent = text;
    }

    /** Builds the overlay markup once and caches its parts. */
    _build() {
      this.mount.innerHTML = TEMPLATE;
      this.parts = {};
      this.mount.querySelectorAll('[data-part]').forEach((el) => {
        (this.parts[el.dataset.part] = this.parts[el.dataset.part] || []).push(el);
      });
      this.refs = {};
      this.mount.querySelectorAll('[data-ref]').forEach((el) => {
        this.refs[el.dataset.ref] = el;
      });
      this.view = new RulerView(this.refs.canvas);
    }
  }

  root.SU.BubbleMenu = BubbleMenu;
})(window);
