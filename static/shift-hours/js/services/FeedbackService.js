/**
 * @file FeedbackService.js
 * Sound and haptic feedback. Sound uses the Web Audio API (no audio files). Haptics use
 * navigator.vibrate where it exists (most Android browsers) and a best effort switch-input
 * trick on iOS Safari, which has no vibrate API. Everything fails silently when unsupported.
 *
 * @author Mateusz Podeszwa (https://github.com/MateuszPodeszwa)
 */
(function (root) {
  'use strict';

  /** Storage key for the sound on/off choice. */
  const MUTE_KEY = 'su-shift-hours:muted';

  /**
   * One tone in a sound cue.
   * @typedef {Object} Tone
   * @property {number} freq Frequency in hertz.
   * @property {number} ms Length in milliseconds.
   * @property {number} [at] Delay before it starts, in milliseconds.
   * @property {number} [gain] Volume from 0 to 1. Kept low on purpose.
   */

  /**
   * Plays short cues for taps, the quick picker and adjustments.
   */
  class FeedbackService {
    /**
     * @param {Object} [options]
     * @param {{getItem:Function,setItem:Function}} [options.storage] Where the mute choice is kept.
     * @example new FeedbackService({ storage: window.localStorage })
     */
    constructor(options = {}) {
      this.storage = options.storage || null;
      this.context = null;
      this.canVibrate = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
      this.iosSwitch = null;
      this.muted = this._readMuted();
    }

    /**
     * Prepares audio and haptics. Browsers only allow this inside a user gesture, so call it
     * from the first pointerdown or click. Safe to call repeatedly.
     * @example button.addEventListener('pointerdown', () => feedback.unlock());
     */
    unlock() {
      try {
        if (!this.context) {
          const Ctor = window.AudioContext || window.webkitAudioContext;
          if (Ctor) this.context = new Ctor();
        }
        if (this.context && this.context.state === 'suspended') this.context.resume();
      } catch (e) {
        this.context = null;
      }
      if (!this.canVibrate && !this.iosSwitch) this._createIosSwitch();
    }

    /**
     * @param {boolean} muted True to silence sound. Haptics stay on.
     * @example feedback.setMuted(true)
     */
    setMuted(muted) {
      this.muted = muted;
      try {
        if (this.storage) this.storage.setItem(MUTE_KEY, muted ? '1' : '0');
      } catch (e) {
        /* Storage may be blocked. The choice lasts until reload. */
      }
    }

    /**
     * Plays the named cue: its sound (unless muted) and its haptic pulse.
     * @param {'select'|'open'|'tick'|'commit'|'cancel'|'up'|'down'|'clear'|'zoom'|'unzoom'} name Cue name.
     * @param {number} [detail] For 'tick', the step number (-24..24) that sets the pitch.
     * @example feedback.cue('tick', 6) // 90 minutes later
     */
    cue(name, detail = 0) {
      const cue = this._cues(name, detail);
      if (!cue) return;
      this._buzz(cue.haptic);
      if (!this.muted) cue.tones.forEach((tone) => this._tone(tone));
    }

    /**
     * @param {string} name Cue name.
     * @param {number} detail Extra value for the cue.
     * @returns {{tones:Tone[],haptic:number|number[]}|null} The cue definition.
     */
    _cues(name, detail) {
      switch (name) {
        case 'select':
          return { tones: [{ freq: 520, ms: 45 }], haptic: 8 };
        case 'open':
          return { tones: [{ freq: 392, ms: 60 }, { freq: 587, ms: 80, at: 55 }], haptic: 20 };
        case 'tick':
          return { tones: [{ freq: 600 + detail * 12, ms: 28, gain: 0.05 }], haptic: 6 };
        case 'commit':
          return { tones: [{ freq: 660, ms: 70 }, { freq: 880, ms: 110, at: 65 }], haptic: [12, 40, 16] };
        case 'cancel':
          return { tones: [{ freq: 300, ms: 90, gain: 0.05 }], haptic: 6 };
        case 'up':
          return { tones: [{ freq: 740, ms: 40 }], haptic: 8 };
        case 'down':
          return { tones: [{ freq: 560, ms: 40 }], haptic: 8 };
        case 'clear':
          return { tones: [{ freq: 440, ms: 60 }, { freq: 330, ms: 80, at: 55 }], haptic: 14 };
        case 'zoom':
          return { tones: [{ freq: 700, ms: 40 }, { freq: 940, ms: 60, at: 40 }], haptic: [10, 30, 10] };
        case 'unzoom':
          return { tones: [{ freq: 940, ms: 40 }, { freq: 700, ms: 60, at: 40 }], haptic: [10, 30, 10] };
        default:
          return null;
      }
    }

    /**
     * Plays one tone with a short fade so it does not click.
     * @param {Tone} tone Tone to play.
     */
    _tone(tone) {
      const ctx = this.context;
      if (!ctx || ctx.state === 'closed') return;
      try {
        const start = ctx.currentTime + (tone.at || 0) / 1000;
        const end = start + tone.ms / 1000;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = tone.freq;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(tone.gain || 0.07, start + 0.005);
        gain.gain.exponentialRampToValueAtTime(0.0001, end);
        osc.connect(gain).connect(ctx.destination);
        osc.start(start);
        osc.stop(end + 0.02);
      } catch (e) {
        /* Audio is a nice to have. */
      }
    }

    /**
     * Fires a haptic pulse where the device allows it.
     * @param {number|number[]} pattern Milliseconds on, or an on/off/on pattern.
     */
    _buzz(pattern) {
      try {
        if (this.canVibrate) {
          navigator.vibrate(pattern);
        } else if (this.iosSwitch) {
          this.iosSwitch.click();
        }
      } catch (e) {
        /* Haptics are a nice to have. */
      }
    }

    /**
     * Creates an off screen switch checkbox. Clicking its label gives a light tap on recent
     * iOS Safari versions. It only works when called straight from a user gesture, so some
     * cues (such as the hold timer) may be silent on iPhone.
     */
    _createIosSwitch() {
      try {
        const label = document.createElement('label');
        label.setAttribute('aria-hidden', 'true');
        label.style.cssText = 'position:fixed;left:-100px;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.setAttribute('switch', '');
        input.tabIndex = -1;
        label.appendChild(input);
        document.body.appendChild(label);
        this.iosSwitch = label;
      } catch (e) {
        this.iosSwitch = null;
      }
    }

    /** @returns {boolean} The saved mute choice, false when nothing is saved. */
    _readMuted() {
      try {
        return !!this.storage && this.storage.getItem(MUTE_KEY) === '1';
      } catch (e) {
        return false;
      }
    }
  }

  root.SU = root.SU || {};
  root.SU.FeedbackService = FeedbackService;
})(window);
