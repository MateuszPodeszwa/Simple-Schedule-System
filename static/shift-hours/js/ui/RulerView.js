/**
 * @file RulerView.js
 * Draws the time ruler on a canvas, in the style of a Dynamic Island timer picker:
 * a strip of ticks that slides under a fixed centre pointer. Small ticks every 15 minutes,
 * tall labelled ticks every hour. In the minutes stage the ticks spread out and the hour
 * being refined is lit, so the zoom is obvious.
 *
 * @author Mateusz Podeszwa (https://github.com/MateuszPodeszwa)
 */
(function (root) {
  'use strict';

  const { TimeMath } = root.SU;

  /**
   * Tick colours on the black Dynamic Island pill. Lit ticks are SU Secondary-700 pink,
   * the rest are the same pink dimmed, as in the iOS timer picker.
   */
  const COLOURS = Object.freeze({
    lit: '#ff66ba',
    plain: 'rgba(255, 102, 186, 0.38)',
    label: '#ffffff',
    minor: 'rgba(235, 235, 245, 0.7)',
  });

  /** Pixel spacing between 15 minute ticks in each stage. Example: 9px shows 36px per hour. */
  const SPACING = Object.freeze({ coarse: 9, fine: 44 });

  /**
   * Canvas renderer for the ruler.
   */
  class RulerView {
    /**
     * @param {HTMLCanvasElement} canvas Canvas to draw on.
     * @example const view = new RulerView(document.querySelector('canvas'));
     */
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.width = 0;
      this.height = 0;
    }

    /**
     * Matches the canvas to its CSS size at the device pixel ratio, for sharp ticks.
     * @param {number} width CSS width. @param {number} height CSS height.
     */
    resize(width, height) {
      const ratio = Math.min(window.devicePixelRatio || 1, 3);
      this.width = width;
      this.height = height;
      this.canvas.width = Math.round(width * ratio);
      this.canvas.height = Math.round(height * ratio);
      this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    }

    /**
     * Draws one frame.
     * @param {Object} frame
     * @param {number} frame.display Value (unwrapped minutes) under the centre pointer.
     * @param {number} frame.spacing Current pixels per 15 minutes (animates between stages).
     * @param {'coarse'|'fine'} frame.mode Current stage.
     * @param {number|null} frame.fineHour Hour being refined.
     * @param {number} frame.lo Lowest reachable value. @param {number} frame.hi Highest.
     * @example view.draw({ display: 780, spacing: 9, mode: 'coarse', fineHour: null, lo: 420, hi: 1140 })
     */
    draw({ display, spacing, mode, fineHour, lo, hi }) {
      const ctx = this.ctx;
      const w = this.width;
      const base = this.height - 4;
      const cx = w / 2;
      ctx.clearRect(0, 0, w, this.height);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';

      const half = (cx / spacing) * 15;
      const first = Math.floor((display - half) / 15);
      const last = Math.ceil((display + half) / 15);
      const showQuarterLabels = spacing > 30;

      for (let q = first; q <= last; q++) {
        const m = q * 15;
        const x = cx + ((m - display) / 15) * spacing;
        const edge = Math.max(0, Math.min(1, (1 - Math.abs(x - cx) / cx) * 1.8));
        const reachable = m >= lo && m <= hi;
        const isHour = ((m % 60) + 60) % 60 === 0;
        const lit = mode === 'fine' ? m >= fineHour && m <= fineHour + 60 : true;

        let alpha = edge * (reachable ? 1 : 0.25);
        let length = isHour ? 30 : mode === 'fine' ? 20 : 12;
        if (!isHour && mode === 'coarse') alpha *= 0.55;
        ctx.globalAlpha = alpha;
        ctx.fillStyle = lit ? COLOURS.lit : COLOURS.plain;
        ctx.fillRect(Math.round(x) - 1, base - length, 2, length);

        if (isHour) {
          ctx.fillStyle = COLOURS.label;
          ctx.font = '600 15px ui-rounded, "SF Pro Rounded", Nunito, system-ui, sans-serif';
          ctx.fillText(String(TimeMath.wrap(m) / 60).padStart(2, '0'), x, base - 38);
        } else if (showQuarterLabels) {
          ctx.globalAlpha = alpha * Math.min(1, (spacing - 30) / 10);
          ctx.fillStyle = COLOURS.minor;
          ctx.font = '500 12px ui-rounded, "SF Pro Rounded", Nunito, system-ui, sans-serif';
          ctx.fillText(':' + String(TimeMath.wrap(m) % 60).padStart(2, '0'), x, base - 38);
        }
      }
      ctx.globalAlpha = 1;
    }
  }

  RulerView.SPACING = SPACING;

  root.SU.RulerView = RulerView;
})(window);
