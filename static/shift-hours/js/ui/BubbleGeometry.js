/**
 * @file BubbleGeometry.js
 * Pure layout and direction rules for the bubble menu. No DOM access.
 *
 *            [ Now 15:15 ]          up: set the field to the current rounded time
 *                 |
 *              ( core )--( x )      right: clear the field
 *                 |
 *              ( ruler )            down: morphs into the time ruler
 *
 * Left of the core, and the core itself, select nothing: lifting there cancels.
 *
 * @author Mateusz Podeszwa (https://github.com/MateuszPodeszwa)
 */
(function (root) {
  'use strict';

  /** Sizes and distances in CSS pixels. */
  const B = Object.freeze({
    MARGIN: 16, // Minimum gap to the screen edge.
    TIP_ROOM: 56, // Space kept above the cluster for the hint banner.
    DEAD_ZONE: 28, // Finger movement below this selects nothing.
    SLIDER_ENTER: 64, // Dragging this far down turns the menu into the ruler.
    SLIDER_EXIT: 24, // Coming back above this (from the ruler) returns to the bubbles.
    OFFSET: 84, // Distance from the core centre to each satellite centre.
    CORE: 56, // Core bubble diameter.
    SAT: 52, // Clear and ruler bubble diameter.
    NOW_W: 132, // "Now" pill width.
    NOW_H: 48, // "Now" pill height.
    CORE_FOLLOW: 22, // How far the core stretches towards the finger.
    PILL_H: 160, // Ruler pill height.
    PILL_SIDE: 12, // Ruler pill side margin.
    PILL_GAP: 56, // Gap between the ruler pill and the finger below it.
  });

  /**
   * @param {number} v Value. @param {number} lo Lower bound. @param {number} hi Upper bound.
   * @returns {number} v limited to lo..hi.
   */
  function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  }

  /**
   * Static layout helpers.
   */
  class BubbleGeometry {
    /**
     * Places the cluster around the finger, nudged inwards so every bubble stays on screen.
     * Direction is always measured from the real finger point, not this visual centre.
     * @param {number} width Viewport width.
     * @param {number} height Viewport height.
     * @param {{x:number,y:number}} finger Where the hold started.
     * @returns {{core:Object, now:Object, clear:Object, pick:Object}} Boxes as {x, y, w, h} centres.
     * @example BubbleGeometry.cluster(390, 844, { x: 290, y: 700 })
     */
    static cluster(width, height, finger) {
      const x = clamp(finger.x, B.MARGIN + B.NOW_W / 2, width - B.MARGIN - B.OFFSET - B.SAT / 2);
      const y = clamp(
        finger.y,
        B.MARGIN + B.TIP_ROOM + B.OFFSET + B.NOW_H / 2,
        height - B.MARGIN - B.OFFSET - B.SAT / 2
      );
      return {
        core: { x, y, w: B.CORE, h: B.CORE },
        now: { x, y: y - B.OFFSET, w: B.NOW_W, h: B.NOW_H },
        clear: { x: x + B.OFFSET, y, w: B.SAT, h: B.SAT },
        pick: { x, y: y + B.OFFSET, w: B.SAT, h: B.SAT },
      };
    }

    /**
     * Which bubble a drag points at.
     * @param {number} dx Finger x minus hold x.
     * @param {number} dy Finger y minus hold y.
     * @returns {'now'|'clear'|'pick'|null} Target, or null (lifting cancels).
     * @example BubbleGeometry.direction(0, -60) // 'now'
     * @example BubbleGeometry.direction(-60, 0) // null (left does nothing)
     */
    static direction(dx, dy) {
      if (Math.hypot(dx, dy) < B.DEAD_ZONE) return null;
      if (dy < 0 && -dy >= Math.abs(dx) * 0.8) return 'now';
      if (dx > 0 && dx > Math.abs(dy)) return 'clear';
      if (dy > 0 && dy >= Math.abs(dx) * 0.8) return 'pick';
      return null;
    }

    /**
     * Where the ruler pill sits: full width, just above the finger so the thumb never covers it.
     * @param {number} width Viewport width.
     * @param {number} height Viewport height.
     * @param {number} fingerY Finger y when the ruler opens.
     * @returns {{x:number,y:number,w:number,h:number}} Pill box as a centre.
     * @example BubbleGeometry.pill(390, 844, 780) // { x: 195, y: 644, w: 366, h: 160 }
     */
    static pill(width, height, fingerY) {
      const top = clamp(fingerY - B.PILL_GAP - B.PILL_H, B.MARGIN, height - B.MARGIN - B.PILL_H);
      const w = Math.min(width - B.PILL_SIDE * 2, 456);
      return { x: width / 2, y: top + B.PILL_H / 2, w, h: B.PILL_H };
    }
  }

  BubbleGeometry.CONSTANTS = B;

  root.SU = root.SU || {};
  root.SU.BubbleGeometry = BubbleGeometry;
  if (typeof module !== 'undefined' && module.exports) module.exports = BubbleGeometry;
})(typeof window !== 'undefined' ? window : globalThis);
