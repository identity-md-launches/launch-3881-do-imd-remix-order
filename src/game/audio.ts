// Every sound is synthesised here. Nothing is created before the first call to start().
const NOTE = (n: number) => 440 * 2 ** ((n - 69) / 12);

// An original two-bar loop: bass steps and a hopping lead, in MIDI notes. 0 is a rest.
const BASS = [43, 0, 50, 0, 43, 0, 50, 47, 45, 0, 52, 0, 48, 0, 50, 0];
const LEAD = [67, 0, 0, 71, 0, 74, 0, 0, 72, 0, 69, 0, 0, 66, 0, 62];

export class Sound {
  muted: boolean;
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private music!: GainNode;
  private engine: { osc: OscillatorNode; sub: OscillatorNode; gain: GainNode } | null = null;
  private noise!: AudioBuffer;
  private nextStep = 0;
  private stepIndex = 0;
  private lastAlarm = 0;

  constructor(muted: boolean) {
    this.muted = muted;
  }

  /** Call from a click, tap or key press. */
  start() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext;
    if (!Ctx) return;
    const ctx = (this.ctx = new Ctx());
    const limiter = ctx.createDynamicsCompressor();
    limiter.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    this.master.connect(limiter);
    this.music = ctx.createGain();
    this.music.gain.value = 0;
    this.music.connect(this.master);

    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    const osc = ctx.createOscillator(), sub = ctx.createOscillator();
    osc.type = "sawtooth"; sub.type = "square";
    const low = ctx.createBiquadFilter();
    low.type = "lowpass"; low.frequency.value = 260;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    osc.connect(low); sub.connect(low); low.connect(gain); gain.connect(this.master);
    osc.start(); sub.start();
    this.engine = { osc, sub, gain };
    this.nextStep = ctx.currentTime + 0.1;
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.55, this.ctx.currentTime, 0.02);
  }

  /** Runs every frame: engine note, music and the flood alarm follow the round. */
  update(o: { playing: boolean; speed: number; flood: number; stage: number }) {
    const ctx = this.ctx;
    if (!ctx || !this.engine) return;
    const t = ctx.currentTime;
    const f = 42 + Math.abs(o.speed) * 5.5;
    this.engine.osc.frequency.setTargetAtTime(f, t, 0.06);
    this.engine.sub.frequency.setTargetAtTime(f / 2, t, 0.06);
    this.engine.gain.gain.setTargetAtTime(o.playing ? 0.07 + Math.abs(o.speed) * 0.006 : 0, t, 0.08);
    this.music.gain.setTargetAtTime(o.playing ? 0.5 : 0, t, 0.25);
    if (o.playing) {
      const gap = Math.max(0.125, 0.165 - o.stage * 0.004);
      if (this.nextStep < t) this.nextStep = t + 0.05;
      while (this.nextStep < t + 0.15) {
        const i = this.stepIndex++ % 16;
        if (BASS[i]) this.tone(NOTE(BASS[i]), gap * 1.5, "triangle", 0.3, { at: this.nextStep, out: this.music });
        const lift = Math.floor(this.stepIndex / 32) % 2 ? 5 : 0;
        if (LEAD[i]) this.tone(NOTE(LEAD[i] + lift), gap * 1.1, "square", 0.045, { at: this.nextStep, out: this.music });
        if (i % 4 === 2) this.hiss(0.04, 6000, 0.05, this.nextStep, this.music);
        this.nextStep += gap;
      }
      if (o.flood > 0.5 && t - this.lastAlarm > 0.75 - o.flood * 0.45) {
        this.lastAlarm = t;
        this.tone(620, 0.09, "square", 0.09);
        this.tone(470, 0.09, "square", 0.08, { at: t + 0.09 });
      }
    }
  }

  private tone(freq: number, len: number, type: OscillatorType, vol: number, o: { to?: number; at?: number; out?: AudioNode } = {}) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = o.at ?? ctx.currentTime;
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    osc.connect(g); g.connect(o.out ?? this.master);
    osc.start(t); osc.stop(t + len + 0.02);
  }

  private hiss(len: number, freq: number, vol: number, at?: number, out?: AudioNode) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = at ?? ctx.currentTime;
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = this.noise;
    f.type = "bandpass"; f.frequency.value = freq; f.Q.value = 0.8;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.connect(f); f.connect(g); g.connect(out ?? this.master);
    src.start(t, Math.random() * 0.5, len + 0.02);
  }

  private run(notes: number[], gap: number, type: OscillatorType, vol: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    notes.forEach((n, i) => this.tone(NOTE(n), gap * 2.2, type, vol, { at: t + i * gap }));
  }

  click() { this.tone(520, 0.07, "triangle", 0.25, { to: 760 }); }
  begin() { this.run([55, 62, 67, 74], 0.08, "triangle", 0.3); }
  throwRope() { this.hiss(0.24, 1500, 0.35); this.tone(260, 0.24, "sine", 0.2, { to: 720 }); }
  latch() { this.tone(1250, 0.07, "square", 0.12); this.tone(840, 0.16, "triangle", 0.25); }
  deny() { this.tone(200, 0.12, "square", 0.1, { to: 150 }); }
  /** Two bright pings, the second higher and longer. */
  coin() { this.tone(NOTE(88), 0.07, "square", 0.1); this.tone(NOTE(95), 0.26, "square", 0.1, { at: (this.ctx?.currentTime ?? 0) + 0.07 }); }
  coil() { this.run([72, 76, 79], 0.055, "triangle", 0.28); }
  bump(force: number) { this.tone(110, 0.14, "sine", Math.min(0.5, 0.1 + force * 0.03), { to: 50 }); this.hiss(0.08, 700, 0.14); }
  splash() { this.hiss(0.35, 900, 0.3); }
  rescue(n: number) { this.run([67, 71, 74, 79, 83, 86].slice(0, 3 + n), 0.075, "triangle", 0.34); }
  lost() { this.tone(520, 0.5, "triangle", 0.25, { to: 170 }); }
  stage() { this.tone(98, 0.6, "sawtooth", 0.12, { to: 130 }); this.hiss(0.7, 500, 0.2); }
  over(best: boolean) {
    if (best) this.run([67, 71, 74, 79, 74, 79, 83], 0.1, "triangle", 0.32);
    else this.run([62, 58, 55, 50], 0.16, "triangle", 0.3);
  }
}
