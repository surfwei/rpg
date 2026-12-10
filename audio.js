/* =============================================================================
   Medieval Quest - procedural audio
   All sounds are synthesised with the Web Audio API, so the game ships with no
   audio files. The AudioContext is created lazily after the first user gesture.
   ============================================================================= */

/** Synthesizes the game's sound effects and ambient music on demand. */
class SoundManager {
    /** Initialize mixer settings without creating an audio context. */
    constructor() {
        /** @type {AudioContext | null} */
        this.ctx = null;
        /** @type {GainNode | null} */
        this.master = null;
        /** @type {GainNode | null} */
        this.musicGain = null;
        /** @type {GainNode | null} */
        this.sfxGain = null;
        /** @type {number} Music level on a zero-to-one scale. */
        this.musicVolume = 0.35;
        /** @type {number} Sound-effect level on a zero-to-one scale. */
        this.sfxVolume = 0.7;
        /** @type {boolean} Whether all output is muted. */
        this.muted = false;
        /** @type {boolean} Whether the ambient loop is running. */
        this.musicOn = false;
        /** @type {Array<{osc: OscillatorNode, lfo: OscillatorNode, gain: GainNode}>} */
        this.drones = [];
        /** @type {number | null} Timer for the next ambient note. */
        this.noteTimer = null;
    }

    /**
     * Create or resume the audio context from a user gesture.
     * @returns {boolean} Whether the browser supplies an audio context.
     */
    unlock() {
        /** @type {typeof AudioContext | undefined} */
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return false;
        if (!this.ctx) {
            this.ctx = new AudioCtx();
            this.master = this.ctx.createGain();
            this.master.connect(this.ctx.destination);
            this.musicGain = this.ctx.createGain();
            this.sfxGain = this.ctx.createGain();
            this.musicGain.connect(this.master);
            this.sfxGain.connect(this.master);
            this.applyVolumes();
        }
        if (this.ctx.state === 'suspended') this.ctx.resume();
        return true;
    }

    /**
     * Set music and effect levels, stopping ambient playback if music is disabled.
     * @param {number} music
     * @param {number} sfx
     */
    setVolumes(music, sfx) {
        this.musicVolume = music;
        this.sfxVolume = sfx;
        this.applyVolumes();
        if (this.musicOn && music <= 0) this.stopMusic();
    }

    /**
     * Mute or unmute all output without changing the individual volume settings.
     * @param {boolean} muted
     */
    setMuted(muted) {
        this.muted = muted;
        this.applyVolumes();
    }

    /** Apply the current master, music, and effect levels to the mixer. */
    applyVolumes() {
        if (!this.ctx) return;
        /** @type {number} Master gain, independent of the two channel levels. */
        const level = this.muted ? 0 : 1;
        this.master.gain.value = level;
        this.musicGain.gain.value = this.musicVolume * 0.5;
        this.sfxGain.gain.value = this.sfxVolume * 0.6;
    }

    /**
     * Schedule one short sound-effect oscillator and its gain envelope.
     * @param {number} freq Starting frequency in Hz.
     * @param {OscillatorType} type
     * @param {number} duration Length of the envelope in seconds.
     * @param {{delay?: number, volume?: number, slideTo?: number | null}} [options]
     */
    tone(freq, type, duration, { delay = 0, volume = 0.2, slideTo = null } = {}) {
        if (!this.ctx || this.muted || this.sfxVolume <= 0) return;
        /** @type {number} Start time on the audio context clock. */
        const start = this.ctx.currentTime + delay;
        /** @type {OscillatorNode} */
        const osc = this.ctx.createOscillator();
        /** @type {GainNode} */
        const gain = this.ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, start);
        if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, start + duration);
        gain.gain.setValueAtTime(volume, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
        osc.connect(gain);
        gain.connect(this.sfxGain);
        osc.start(start);
        osc.stop(start + duration + 0.02);
    }

    /**
     * Play a named effect using its preset sequence of tones.
     * @param {string} name
     */
    play(name) {
        if (!this.ctx) return;
        switch (name) {
            case 'click': this.tone(520, 'triangle', 0.08, { volume: 0.12 }); break;
            case 'open': this.tone(330, 'triangle', 0.15, { volume: 0.12 }); this.tone(495, 'triangle', 0.2, { delay: 0.07, volume: 0.1 }); break;
            case 'coin': this.tone(1320, 'sine', 0.12, { volume: 0.12 }); this.tone(1760, 'sine', 0.22, { delay: 0.07, volume: 0.1 }); break;
            case 'attack': this.tone(500, 'sawtooth', 0.22, { volume: 0.1, slideTo: 90 }); break;
            case 'hit': this.tone(110, 'square', 0.18, { volume: 0.18, slideTo: 55 }); break;
            case 'crit': this.tone(700, 'sawtooth', 0.12, { volume: 0.12, slideTo: 140 }); this.tone(90, 'square', 0.25, { delay: 0.05, volume: 0.2, slideTo: 45 }); break;
            case 'miss': this.tone(300, 'sine', 0.15, { volume: 0.08, slideTo: 200 }); break;
            case 'heal': this.tone(660, 'sine', 0.25, { volume: 0.12 }); this.tone(880, 'sine', 0.3, { delay: 0.1, volume: 0.1 }); break;
            case 'success': this.tone(523, 'triangle', 0.2, { volume: 0.12 }); this.tone(659, 'triangle', 0.2, { delay: 0.12, volume: 0.12 }); this.tone(784, 'triangle', 0.35, { delay: 0.24, volume: 0.12 }); break;
            case 'quest': this.tone(392, 'triangle', 0.2, { volume: 0.12 }); this.tone(587, 'triangle', 0.35, { delay: 0.14, volume: 0.12 }); break;
            case 'levelup': [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 'triangle', 0.4, { delay: i * 0.12, volume: 0.13 })); break;
            case 'error': this.tone(180, 'sawtooth', 0.2, { volume: 0.12, slideTo: 120 }); break;
            case 'defeat': this.tone(220, 'sawtooth', 0.6, { volume: 0.15, slideTo: 55 }); break;
            default: break;
        }
    }

    /** Start the ambient low drone and sparse notes in the Dorian mode. */
    startMusic() {
        if (!this.ctx || this.musicOn || this.musicVolume <= 0) return;
        this.musicOn = true;
        [55, 82.41, 110].forEach((freq, i) => {
            /** @type {OscillatorNode} Audible drone voice. */
            const osc = this.ctx.createOscillator();
            /** @type {GainNode} Level of this drone voice. */
            const gain = this.ctx.createGain();
            /** @type {BiquadFilterNode} Low-pass filter for the drone. */
            const filter = this.ctx.createBiquadFilter();
            /** @type {OscillatorNode} Low-frequency oscillator that bends the pitch. */
            const lfo = this.ctx.createOscillator();
            /** @type {GainNode} Depth of the pitch modulation. */
            const lfoGain = this.ctx.createGain();
            osc.type = i === 2 ? 'sine' : 'triangle';
            osc.frequency.value = freq;
            filter.type = 'lowpass';
            filter.frequency.value = 400;
            gain.gain.value = 0.22 / (i + 1);
            lfo.frequency.value = 0.08 + i * 0.03;
            lfoGain.gain.value = 3;
            lfo.connect(lfoGain);
            lfoGain.connect(osc.frequency);
            osc.connect(filter);
            filter.connect(gain);
            gain.connect(this.musicGain);
            osc.start();
            lfo.start();
            this.drones.push({ osc, lfo, gain });
        });
        this.scheduleNote();
    }

    /** Schedule a soft note at a random interval while ambient music is running. */
    scheduleNote() {
        /** @type {number[]} Frequencies of the ambient Dorian scale. */
        const scale = [220, 246.94, 261.63, 293.66, 329.63, 369.99, 392, 440, 493.88];
        this.noteTimer = setTimeout(() => {
            if (!this.musicOn || !this.ctx) return;
            if (!this.muted) {
                /** @type {number} Randomly selected pitch in Hz. */
                const freq = scale[Math.floor(Math.random() * scale.length)];
                /** @type {number} Start time on the audio context clock. */
                const start = this.ctx.currentTime;
                /** @type {OscillatorNode} */
                const osc = this.ctx.createOscillator();
                /** @type {GainNode} */
                const gain = this.ctx.createGain();
                osc.type = 'sine';
                osc.frequency.value = freq;
                gain.gain.setValueAtTime(0.0001, start);
                gain.gain.exponentialRampToValueAtTime(0.18, start + 0.05);
                gain.gain.exponentialRampToValueAtTime(0.0001, start + 3.2);
                osc.connect(gain);
                gain.connect(this.musicGain);
                osc.start(start);
                osc.stop(start + 3.3);
            }
            this.scheduleNote();
        }, 3500 + Math.random() * 5000);
    }

    /** Stop the ambient drones and cancel the next scheduled note. */
    stopMusic() {
        this.musicOn = false;
        clearTimeout(this.noteTimer);
        this.drones.forEach(d => {
            try { d.osc.stop(); d.lfo.stop(); } catch (e) { /* already stopped */ }
        });
        this.drones = [];
    }
}

/** Shared music and sound-effect mixer for the game. */
export const audio = new SoundManager();
