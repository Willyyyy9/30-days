import { Injectable, signal } from '@angular/core';
import { Note, Score, degreeToMidi, melody, midiToHz } from '../engine/music';
import { Rng } from '../engine/rng';

export type Timbre = 'harp' | 'bells' | 'flute' | 'march';

/**
 * Plays a world's score with the Web Audio API: a slow drone that follows the
 * chord progression, and a lead voice whose timbre follows the map mode.
 * Nothing sounds until the visitor turns it on.
 */
@Injectable({ providedIn: 'root' })
export class Soundtrack {
  readonly playing = signal(false);
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private wet: GainNode | null = null;
  private drone: { oscs: OscillatorNode[]; gain: GainNode } | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private score: Score | null = null;
  private notes: Generator<Note & { bar: number }> | null = null;
  private nextTime = 0;
  private bar = -1;
  private timbre: Timbre = 'harp';

  /** Sets the music for a world (keeps playing if already on). */
  load(score: Score, seed: string): void {
    const same = this.score?.description === score.description && this.score?.root === score.root;
    this.score = score;
    this.notes = melody(score, new Rng(`melody:${seed}`));
    this.bar = -1;
    if (this.playing() && !same) {
      this.stopVoices();
      this.startVoices();
    }
  }

  setTimbre(t: Timbre): void {
    this.timbre = t;
  }

  toggle(): void {
    if (this.playing()) this.stop();
    else this.start();
  }

  start(): void {
    if (!this.score || typeof AudioContext === 'undefined') return;
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0;
      this.master.connect(this.ctx.destination);
      this.wet = this.makeEcho(this.ctx, this.master);
    }
    void this.ctx.resume();
    this.master!.gain.cancelScheduledValues(this.ctx.currentTime);
    this.master!.gain.setTargetAtTime(0.5, this.ctx.currentTime, 0.8);
    this.playing.set(true);
    this.startVoices();
  }

  stop(): void {
    if (!this.ctx || !this.master) return;
    this.playing.set(false);
    this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.4);
    const ctx = this.ctx;
    setTimeout(() => {
      if (!this.playing()) {
        this.stopVoices();
        void ctx.suspend();
      }
    }, 1500);
  }

  private startVoices(): void {
    const ctx = this.ctx!;
    const s = this.score!;
    // Drone: root and fifth, slightly detuned, through a slowly breathing low-pass.
    const gain = ctx.createGain();
    gain.gain.value = 0.11;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 0.07;
    lfoGain.gain.value = 180;
    lfo.connect(lfoGain).connect(filter.frequency);
    const oscs: OscillatorNode[] = [lfo];
    for (const [interval, detune, type] of [
      [0, -6, 'sawtooth'],
      [0, 5, 'sawtooth'],
      [7, 0, 'triangle'],
      [-12, 0, 'sine'],
    ] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = midiToHz(s.root + interval);
      o.detune.value = detune;
      o.connect(filter);
      oscs.push(o);
    }
    filter.connect(gain).connect(this.master!);
    gain.connect(this.wet!);
    for (const o of oscs) o.start();
    this.drone = { oscs, gain };
    this.nextTime = ctx.currentTime + 0.3;
    this.timer = setInterval(() => this.schedule(), 100);
  }

  private stopVoices(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.drone) {
      for (const o of this.drone.oscs) {
        try {
          o.stop();
        } catch {
          /* already stopped */
        }
      }
      this.drone.gain.disconnect();
      this.drone = null;
    }
  }

  /** Schedules notes up to half a second ahead, the standard Web Audio look-ahead pattern. */
  private schedule(): void {
    const ctx = this.ctx;
    const s = this.score;
    if (!ctx || !s || !this.notes) return;
    const beat = 60 / s.tempo;
    while (this.nextTime < ctx.currentTime + 0.5) {
      const n = this.notes.next().value as Note & { bar: number };
      if (n.bar !== this.bar) {
        this.bar = n.bar;
        this.moveDrone(s.progression[n.bar % s.progression.length], this.nextTime);
        if (this.timbre === 'march') this.drum(this.nextTime, beat);
      }
      if (n.accent > 0) this.pluck(midiToHz(degreeToMidi(s, n.degree, 1)), this.nextTime, n.beats * beat, n.accent);
      this.nextTime += n.beats * beat;
    }
  }

  private moveDrone(degree: number, at: number): void {
    if (!this.drone || !this.score) return;
    const base = degreeToMidi(this.score, degree) ;
    const [, a, b, fifth, sub] = this.drone.oscs;
    for (const [o, m] of [[a, base], [b, base], [fifth, base + 7], [sub, base - 12]] as const) {
      o.frequency.setTargetAtTime(midiToHz(m), at, 0.6);
    }
  }

  private pluck(freq: number, at: number, length: number, accent: number): void {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    const o = ctx.createOscillator();
    const peak = 0.16 * accent;
    let decay = Math.min(2.4, length * 1.6);
    if (this.timbre === 'bells') {
      o.type = 'sine';
      const over = ctx.createOscillator();
      const og = ctx.createGain();
      over.frequency.value = freq * 2.76;
      og.gain.value = 0.35;
      over.connect(og).connect(g);
      over.start(at);
      over.stop(at + 3.2);
      decay = 3;
    } else if (this.timbre === 'flute') {
      o.type = 'sine';
      const vib = ctx.createOscillator();
      const vg = ctx.createGain();
      vib.frequency.value = 5.2;
      vg.gain.value = freq * 0.006;
      vib.connect(vg).connect(o.frequency);
      vib.start(at);
      vib.stop(at + length + 0.6);
      decay = length + 0.4;
    } else {
      o.type = 'triangle';
    }
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(peak, at + (this.timbre === 'flute' ? 0.12 : 0.008));
    g.gain.exponentialRampToValueAtTime(0.0005, at + decay);
    o.connect(g);
    g.connect(this.master!);
    g.connect(this.wet!);
    o.start(at);
    o.stop(at + decay + 0.1);
  }

  /** A soft frame drum on each bar for the Realms view. */
  private drum(at: number, beat: number): void {
    const ctx = this.ctx!;
    for (let k = 0; k < 2; k++) {
      const t = at + k * beat * 2;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(110, t);
      o.frequency.exponentialRampToValueAtTime(48, t + 0.25);
      g.gain.setValueAtTime(k ? 0.12 : 0.2, t);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.35);
      o.connect(g).connect(this.master!);
      o.start(t);
      o.stop(t + 0.4);
    }
  }

  /** Feedback delay with a darkening filter: a cheap, warm hall. */
  private makeEcho(ctx: AudioContext, out: AudioNode): GainNode {
    const input = ctx.createGain();
    input.gain.value = 0.5;
    const delay = ctx.createDelay(2);
    delay.delayTime.value = 0.42;
    const fb = ctx.createGain();
    fb.gain.value = 0.45;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 1800;
    input.connect(delay);
    delay.connect(tone).connect(fb).connect(delay);
    tone.connect(out);
    return input;
  }
}
