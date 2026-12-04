/**
 * @file PressGestures.js
 * Turns raw pointer events on one element into four gestures:
 *   tap, double tap, and press-and-hold with the finger free to drag.
 * Uses pointer capture so a drag keeps reporting even when the finger leaves the element.
 * The element needs `touch-action: none` in CSS so the browser does not claim the gesture
 * (this also removes the double-tap-to-zoom delay).
 *
 * @author Mateusz Podeszwa (https://github.com/MateuszPodeszwa)
 */
(function (root) {
  'use strict';

  /**
   * Default timings. Example: a finger held still for 550 ms opens the quick picker.
   */
  const DEFAULTS = Object.freeze({
    longPressMs: 550, // How long to hold before the quick picker opens.
    moveTolerancePx: 12, // Drift allowed while waiting for the hold to register.
    doubleTapMs: 320, // Two taps closer together than this count as a double tap.
  });

  /**
   * Handlers for each gesture. All are optional.
   * @typedef {Object} GestureHandlers
   * @property {() => void} [onPress] Finger down (use it to unlock audio).
   * @property {() => void} [onTap] A single quick tap.
   * @property {() => void} [onDoubleTap] The second of two quick taps.
   * @property {(p:{x:number,y:number}) => void} [onHoldStart] Hold registered at this point.
   * @property {(p:{x:number,y:number}) => void} [onHoldMove] Finger moved during a hold.
   * @property {(p:{x:number,y:number}) => void} [onHoldEnd] Finger lifted after a hold.
   * @property {() => void} [onHoldCancel] The browser cancelled the touch during a hold.
   */

  /**
   * Attaches gesture detection to one element.
   */
  class PressGestures {
    /**
     * @param {HTMLElement} element Element to watch.
     * @param {GestureHandlers} handlers Gesture callbacks.
     * @param {Partial<typeof DEFAULTS>} [options] Timing overrides.
     * @example new PressGestures(tile, { onTap: () => select(), onHoldStart: (p) => openMenu(p) });
     */
    constructor(element, handlers, options = {}) {
      this.element = element;
      this.handlers = handlers;
      this.options = Object.assign({}, DEFAULTS, options);
      this.pointerId = null;
      this.timer = null;
      this.origin = null;
      this.last = null;
      this.holding = false;
      this.moved = false;
      this.lastTapAt = 0;

      element.addEventListener('pointerdown', (e) => this._down(e));
      element.addEventListener('pointermove', (e) => this._move(e));
      element.addEventListener('pointerup', (e) => this._up(e));
      element.addEventListener('pointercancel', (e) => this._cancel(e));
      element.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    /** @param {PointerEvent} e Event. @returns {{x:number,y:number}} Viewport position. */
    _point(e) {
      return { x: e.clientX, y: e.clientY };
    }

    /** @param {PointerEvent} e Pointer went down. Starts the hold timer. */
    _down(e) {
      if (this.pointerId !== null) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      this.pointerId = e.pointerId;
      this.origin = this._point(e);
      this.last = this.origin;
      this.holding = false;
      this.moved = false;
      try {
        this.element.setPointerCapture(e.pointerId);
      } catch (err) {
        /* Capture is an improvement, not a requirement. */
      }
      this.timer = setTimeout(() => {
        this.timer = null;
        this.holding = true;
        if (this.handlers.onHoldStart) this.handlers.onHoldStart(this.last);
      }, this.options.longPressMs);
      if (this.handlers.onPress) this.handlers.onPress();
    }

    /** @param {PointerEvent} e Pointer moved. Reports drags, or cancels the hold if it drifts. */
    _move(e) {
      if (e.pointerId !== this.pointerId) return;
      this.last = this._point(e);
      if (this.holding) {
        if (this.handlers.onHoldMove) this.handlers.onHoldMove(this.last);
        return;
      }
      const dx = this.last.x - this.origin.x;
      const dy = this.last.y - this.origin.y;
      if (Math.hypot(dx, dy) > this.options.moveTolerancePx) {
        this.moved = true;
        this._clearTimer();
      }
    }

    /** @param {PointerEvent} e Pointer lifted. Ends a hold, or counts a tap or double tap. */
    _up(e) {
      if (e.pointerId !== this.pointerId) return;
      const point = this._point(e);
      const wasHolding = this.holding;
      const wasMoved = this.moved;
      this._finish();

      if (wasHolding) {
        if (this.handlers.onHoldEnd) this.handlers.onHoldEnd(point);
        return;
      }
      if (wasMoved) return;

      const now = performance.now();
      if (now - this.lastTapAt <= this.options.doubleTapMs) {
        this.lastTapAt = 0;
        if (this.handlers.onDoubleTap) this.handlers.onDoubleTap();
      } else {
        this.lastTapAt = now;
        if (this.handlers.onTap) this.handlers.onTap();
      }
    }

    /** @param {PointerEvent} e Browser cancelled the touch. */
    _cancel(e) {
      if (e.pointerId !== this.pointerId) return;
      const wasHolding = this.holding;
      this._finish();
      if (wasHolding && this.handlers.onHoldCancel) this.handlers.onHoldCancel();
    }

    /** Stops the hold timer and releases the pointer. */
    _finish() {
      this._clearTimer();
      try {
        this.element.releasePointerCapture(this.pointerId);
      } catch (err) {
        /* Already released. */
      }
      this.pointerId = null;
      this.holding = false;
      this.moved = false;
    }

    /** Clears the pending hold timer. */
    _clearTimer() {
      if (this.timer !== null) {
        clearTimeout(this.timer);
        this.timer = null;
      }
    }
  }

  PressGestures.DEFAULTS = DEFAULTS;

  root.SU = root.SU || {};
  root.SU.PressGestures = PressGestures;
})(window);
