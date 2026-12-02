/**
 * Synthesized sound (RR-UI-004): no files to download. Audio starts only
 * after a user gesture, has a visible mute, stops when the view is hidden,
 * and is never the only cue for anything.
 */

type Wave = OscillatorType;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let enabled = true;

const audio = (): AudioContext | null => {
  if (!ctx) return null;
  if (ctx.state === 'suspended' && !document.hidden) {
    void ctx.resume().catch(() => undefined);
  }
  return ctx;
};

const out = (): AudioNode | null => master;

const tone = (
  from: number,
  to: number,
  seconds: number,
  wave: Wave,
  volume: number,
  delay = 0
): void => {
  const a = audio();
  const dest = out();
  if (!a || !dest) return;
  const at = a.currentTime + delay;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(from, at);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + seconds);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.linearRampToValueAtTime(volume, at + Math.min(0.02, seconds / 4));
  gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
  osc.connect(gain).connect(dest);
  osc.start(at);
  osc.stop(at + seconds + 0.05);
};

const noise = (
  from: number,
  to: number,
  seconds: number,
  volume: number,
  delay = 0,
  type: BiquadFilterType = 'lowpass'
): void => {
  const a = audio();
  const dest = out();
  if (!a || !dest) return;
  const at = a.currentTime + delay;
  const buffer = a.createBuffer(
    1,
    Math.ceil(a.sampleRate * seconds),
    a.sampleRate
  );
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  const source = a.createBufferSource();
  source.buffer = buffer;
  const filter = a.createBiquadFilter();
  filter.type = type;
  filter.frequency.setValueAtTime(from, at);
  filter.frequency.exponentialRampToValueAtTime(Math.max(40, to), at + seconds);
  const gain = a.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.linearRampToValueAtTime(volume, at + seconds * 0.15);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
  source.connect(filter).connect(gain).connect(dest);
  source.start(at);
};

const play = (make: () => void): void => {
  if (enabled && ctx) make();
};

export const sfx = {
  tap: () => play(() => tone(660, 720, 0.05, 'triangle', 0.05)),
  tick: () => play(() => tone(900, 880, 0.03, 'sine', 0.03)),
  tension: (index: number) =>
    play(() =>
      tone(220 + index * 22, 230 + index * 22, 0.06, 'triangle', 0.04)
    ),
  ready: () =>
    play(() => {
      tone(520, 520, 0.08, 'triangle', 0.07);
      tone(780, 780, 0.12, 'triangle', 0.07, 0.08);
    }),
  /** Pneumatic launcher: a hiss and a pop. */
  launch: () =>
    play(() => {
      noise(4000, 900, 0.35, 0.12, 0, 'bandpass');
      tone(180, 90, 0.18, 'sine', 0.12);
    }),
  /** Cloth stretch: a soft filtered sweep and a low give. */
  stretch: (depth: number) =>
    play(() => {
      noise(1400, 300, 0.45, 0.14);
      tone(240, 120 - depth * 120, 0.4, 'sine', 0.1);
    }),
  safe: () =>
    play(() => {
      [523, 659, 784].forEach((f, i) =>
        tone(f, f, 0.3, 'triangle', 0.08, 0.15 + i * 0.09)
      );
    }),
  thud: () =>
    play(() => {
      tone(120, 50, 0.25, 'sine', 0.22);
      noise(600, 100, 0.2, 0.12);
    }),
  twang: () =>
    play(() => {
      tone(330, 300, 0.35, 'sawtooth', 0.06);
      tone(660, 600, 0.2, 'square', 0.03);
    }),
  slide: () => play(() => noise(2400, 400, 0.4, 0.08, 0, 'bandpass')),
  fail: () =>
    play(() => {
      tone(392, 370, 0.22, 'triangle', 0.07, 0.25);
      tone(311, 294, 0.32, 'triangle', 0.07, 0.42);
    }),
  stamp: () =>
    play(() => {
      tone(140, 70, 0.12, 'square', 0.08);
      noise(1800, 500, 0.08, 0.1);
      tone(1175, 1175, 0.3, 'sine', 0.05, 0.12);
    }),
  send: () =>
    play(() => {
      noise(800, 5000, 0.5, 0.1, 0, 'bandpass');
      [392, 523, 659, 784, 1047].forEach((f, i) =>
        tone(f, f, 0.32, 'triangle', 0.07, 0.1 + i * 0.08)
      );
    }),
  deliver: () =>
    play(() => {
      [523, 659, 784, 1047, 1319].forEach((f, i) =>
        tone(f, f, 0.5, 'triangle', 0.08, i * 0.1)
      );
      tone(262, 262, 1.2, 'sine', 0.06, 0.2);
    }),
  error: () => play(() => tone(200, 150, 0.16, 'square', 0.04)),
};

/** Browsers only allow audio after a gesture, so this runs on first input. */
export const unlockAudio = (): void => {
  if (ctx || typeof window === 'undefined' || !('AudioContext' in window))
    return;
  try {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0.9;
    master.connect(ctx.destination);
  } catch {
    ctx = null;
  }
};

export const setSound = (on: boolean): void => {
  enabled = on;
  if (master && ctx)
    master.gain.setTargetAtTime(on ? 0.9 : 0, ctx.currentTime, 0.02);
};

document.addEventListener('visibilitychange', () => {
  if (!ctx) return;
  if (document.hidden) void ctx.suspend().catch(() => undefined);
  else void ctx.resume().catch(() => undefined);
});
