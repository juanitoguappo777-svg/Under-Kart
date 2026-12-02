export class SoundEngine {
  private ac: AudioContext | null = null;
  private eng: OscillatorNode | null = null;
  private engGain: GainNode | null = null;
  private engFilter: BiquadFilterNode | null = null;
  private muted = false;

  init(): void {
    if (this.ac) {
      if (this.ac.state === 'suspended') {
        void this.ac.resume();
      }
      return;
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ac = new AudioCtx();
      this.eng = this.ac.createOscillator();
      this.eng.type = 'sawtooth';
      this.engFilter = this.ac.createBiquadFilter();
      this.engFilter.type = 'lowpass';
      this.engFilter.frequency.value = 500;
      this.engGain = this.ac.createGain();
      this.engGain.gain.value = 0;
      this.eng.connect(this.engFilter);
      this.engFilter.connect(this.engGain);
      this.engGain.connect(this.ac.destination);
      this.eng.start();
    } catch {
      this.ac = null;
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted && this.engGain) {
      this.engGain.gain.value = 0;
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  beep(freq: number, dur: number, type: OscillatorType = 'square', vol = 0.08): void {
    if (!this.ac || this.muted) return;
    try {
      const o = this.ac.createOscillator();
      const g = this.ac.createGain();
      o.type = type;
      o.frequency.value = freq;
      g.gain.value = vol;
      o.connect(g);
      g.connect(this.ac.destination);
      o.start();
      g.gain.exponentialRampToValueAtTime(0.001, this.ac.currentTime + dur);
      o.stop(this.ac.currentTime + dur);
    } catch {
      // ignore audio context interruptions
    }
  }

  sweep(f0: number, f1: number, dur: number, vol = 0.07): void {
    if (!this.ac || this.muted) return;
    try {
      const o = this.ac.createOscillator();
      const g = this.ac.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f0, this.ac.currentTime);
      o.frequency.exponentialRampToValueAtTime(f1, this.ac.currentTime + dur);
      g.gain.value = vol;
      o.connect(g);
      g.connect(this.ac.destination);
      o.start();
      g.gain.exponentialRampToValueAtTime(0.001, this.ac.currentTime + dur);
      o.stop(this.ac.currentTime + dur);
    } catch {
      // ignore audio context interruptions
    }
  }

  updateEngine(speedRatio: number, active: boolean, boosting: boolean): void {
    if (!this.ac || !this.engGain || !this.eng || !this.engFilter) return;
    if (this.muted || !active) {
      this.engGain.gain.value = 0;
      return;
    }
    this.engGain.gain.value = 0.025 + speedRatio * 0.03;
    this.eng.frequency.value = 55 + speedRatio * 140 + (boosting ? 35 : 0);
    this.engFilter.frequency.value = 350 + speedRatio * 900;
  }

  dispose(): void {
    if (this.eng) {
      try {
        this.eng.stop();
        this.eng.disconnect();
      } catch {
        // ignore
      }
    }
    if (this.ac) {
      void this.ac.close();
    }
    this.ac = null;
    this.eng = null;
    this.engGain = null;
    this.engFilter = null;
  }
}
