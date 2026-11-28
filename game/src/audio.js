// audio.js: every sound in Seedfall is made here, from oscillators and noise, the moment it is
// needed. No files, no music from anywhere: a soft pentatonic set of chimes for the garden, and
// duller knocks for the ground.

const PENTATONIC = [0, 3, 5, 7, 10];

export function createAudio() {
  let ctx = null;
  let master = null;
  let noiseBuffer = null;
  let muted = false;

  function ensure() {
    if (ctx) return ctx;
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return null;
    ctx = new AudioCtor();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
    const length = Math.floor(ctx.sampleRate * 1.2);
    noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    return ctx;
  }

  function resume() {
    const c = ensure();
    if (c && c.state === 'suspended') c.resume();
  }

  function tone({ freq, dur = 0.25, type = 'sine', gain = 0.2, glide = 0, delay = 0, attack = 0.005 }) {
    const c = ensure();
    if (!c || muted) return;
    const t0 = c.currentTime + delay;
    const osc = c.createOscillator();
    const env = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (glide !== 0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freq + glide), t0 + dur);
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(gain, t0 + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(env);
    env.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function noise({ dur = 0.12, gain = 0.2, cutoff = 1400, delay = 0, q = 0.8 }) {
    const c = ensure();
    if (!c || muted) return;
    const t0 = c.currentTime + delay;
    const source = c.createBufferSource();
    source.buffer = noiseBuffer;
    const filter = c.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(cutoff, t0);
    filter.frequency.exponentialRampToValueAtTime(Math.max(120, cutoff * 0.45), t0 + dur);
    filter.Q.value = q;
    const env = c.createGain();
    env.gain.setValueAtTime(gain, t0);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    source.connect(filter);
    filter.connect(env);
    env.connect(master);
    source.start(t0);
    source.stop(t0 + dur + 0.02);
  }

  /** A note of the garden scale, `step` degrees up from the base. */
  function gardenNote(step, base = 392) {
    const octave = Math.floor(step / PENTATONIC.length);
    const degree = PENTATONIC[((step % PENTATONIC.length) + PENTATONIC.length) % PENTATONIC.length];
    return base * Math.pow(2, octave + degree / 12);
  }

  return {
    resume,
    get muted() {
      return muted;
    },
    toggleMute() {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.5;
      return muted;
    },
    step() {
      noise({ dur: 0.09, gain: 0.05, cutoff: 700 + Math.random() * 400 });
    },
    land() {
      noise({ dur: 0.14, gain: 0.11, cutoff: 500 });
      tone({ freq: 110, dur: 0.12, type: 'sine', gain: 0.08, glide: -40 });
    },
    dig() {
      noise({ dur: 0.16, gain: 0.16, cutoff: 900 });
      tone({ freq: 150, dur: 0.1, type: 'triangle', gain: 0.06, glide: -50 });
    },
    place() {
      noise({ dur: 0.09, gain: 0.1, cutoff: 1800 });
      tone({ freq: 220, dur: 0.09, type: 'triangle', gain: 0.07, glide: 60 });
    },
    plant() {
      tone({ freq: 300, dur: 0.16, type: 'sine', gain: 0.13, glide: 180 });
      noise({ dur: 0.1, gain: 0.05, cutoff: 2400 });
    },
    sprout(step = 0) {
      tone({ freq: gardenNote(step), dur: 0.42, type: 'sine', gain: 0.09, attack: 0.02 });
      tone({ freq: gardenNote(step + 2), dur: 0.5, type: 'sine', gain: 0.05, delay: 0.06 });
    },
    harvest(step = 0) {
      tone({ freq: gardenNote(step + 3), dur: 0.5, type: 'sine', gain: 0.12 });
      tone({ freq: gardenNote(step + 5), dur: 0.6, type: 'sine', gain: 0.08, delay: 0.05 });
      noise({ dur: 0.2, gain: 0.05, cutoff: 3200 });
    },
    refuse() {
      tone({ freq: 120, dur: 0.18, type: 'square', gain: 0.06, glide: -20 });
    },
    deposit() {
      for (let i = 0; i < 4; i++) tone({ freq: gardenNote(i + 2), dur: 0.7, type: 'sine', gain: 0.09, delay: i * 0.07 });
      noise({ dur: 0.5, gain: 0.06, cutoff: 2600 });
    },
    win() {
      const chord = [0, 2, 4, 5, 7];
      chord.forEach((step, i) => {
        tone({ freq: gardenNote(step, 392), dur: 1.5, type: 'sine', gain: 0.11, delay: i * 0.14 });
        tone({ freq: gardenNote(step + 3, 392), dur: 1.2, type: 'triangle', gain: 0.05, delay: i * 0.14 });
      });
    },
    lose() {
      [0, -2, -4, -7].forEach((step, i) => tone({ freq: gardenNote(step, 300), dur: 1.1, type: 'sine', gain: 0.1, delay: i * 0.22, glide: -30 }));
      noise({ dur: 1.6, gain: 0.05, cutoff: 400 });
    },
    ui() {
      tone({ freq: 660, dur: 0.08, type: 'triangle', gain: 0.05 });
    },
  };
}
