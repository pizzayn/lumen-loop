// All sound is synthesized with the Web Audio API — no external audio files to load,
// so the game has zero network dependency for its audio layer.
let ctx = null;
let musicNodes = null;
let musicOn = false;

function ensureCtx() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === "suspended") ctx.resume();
  return ctx;
}

function envGain(ac, t0, attack, hold, release, peak = 0.3) {
  const g = ac.createGain();
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(peak, t0 + attack);
  g.gain.setValueAtTime(peak, t0 + attack + hold);
  g.gain.linearRampToValueAtTime(0, t0 + attack + hold + release);
  return g;
}

export function playClick() {
  const ac = ensureCtx();
  const t0 = ac.currentTime;
  const osc = ac.createOscillator();
  osc.type = "square";
  osc.frequency.setValueAtTime(1200, t0);
  osc.frequency.exponentialRampToValueAtTime(400, t0 + 0.06);
  const g = envGain(ac, t0, 0.002, 0.02, 0.05, 0.18);
  osc.connect(g).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + 0.12);
}

export function playConnectHum() {
  const ac = ensureCtx();
  const t0 = ac.currentTime;
  const osc = ac.createOscillator();
  osc.type = "sawtooth";
  osc.frequency.setValueAtTime(180, t0);
  osc.frequency.exponentialRampToValueAtTime(520, t0 + 0.35);
  const filt = ac.createBiquadFilter();
  filt.type = "lowpass";
  filt.frequency.setValueAtTime(2200, t0);
  const g = envGain(ac, t0, 0.05, 0.22, 0.3, 0.22);
  osc.connect(filt).connect(g).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + 0.65);
}

export function playSyncChord() {
  const ac = ensureCtx();
  const t0 = ac.currentTime;
  const freqs = [523.25, 659.25, 783.99, 1046.5]; // C5 E5 G5 C6
  freqs.forEach((f, i) => {
    const osc = ac.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(f, t0 + i * 0.03);
    const g = envGain(ac, t0 + i * 0.03, 0.01, 0.14, 0.35, 0.16);
    osc.connect(g).connect(ac.destination);
    osc.start(t0 + i * 0.03);
    osc.stop(t0 + i * 0.03 + 0.6);
  });
}

export function playWinFanfare() {
  const ac = ensureCtx();
  const t0 = ac.currentTime;
  const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
  notes.forEach((f, i) => {
    const osc = ac.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(f, t0 + i * 0.09);
    const g = envGain(ac, t0 + i * 0.09, 0.01, 0.18, 0.4, 0.2);
    osc.connect(g).connect(ac.destination);
    osc.start(t0 + i * 0.09);
    osc.stop(t0 + i * 0.09 + 0.7);
  });
}

export function playBuzz() {
  const ac = ensureCtx();
  const t0 = ac.currentTime;
  const osc = ac.createOscillator();
  osc.type = "sawtooth";
  osc.frequency.setValueAtTime(90, t0);
  const g = envGain(ac, t0, 0.005, 0.08, 0.12, 0.15);
  osc.connect(g).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + 0.25);
}

// Low, calm ambient drone loop — nocturnal control-room mood, no melody hooks.
export function startAmbient() {
  if (musicOn) return;
  const ac = ensureCtx();
  const master = ac.createGain();
  master.gain.value = 0.05;
  master.connect(ac.destination);

  const oscs = [110, 165, 220].map((f, i) => {
    const osc = ac.createOscillator();
    osc.type = "sine";
    osc.frequency.value = f;
    const lfo = ac.createOscillator();
    lfo.frequency.value = 0.05 + i * 0.02;
    const lfoGain = ac.createGain();
    lfoGain.gain.value = 0.02;
    lfo.connect(lfoGain).connect(master.gain);
    lfo.start();
    osc.connect(master);
    osc.start();
    return { osc, lfo };
  });
  musicNodes = { master, oscs };
  musicOn = true;
}

export function stopAmbient() {
  if (!musicOn || !musicNodes) return;
  musicNodes.oscs.forEach(({ osc, lfo }) => { osc.stop(); lfo.stop(); });
  musicNodes.master.disconnect();
  musicNodes = null;
  musicOn = false;
}

export function isAmbientOn() { return musicOn; }
