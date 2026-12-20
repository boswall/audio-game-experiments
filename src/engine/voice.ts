// Text-to-speech behind a small interface so the backend can be swapped
// (browser speechSynthesis today; Piper/other neural TTS later — see CLAUDE.md).

import { bearingToVec, type AudioEngine } from './audio';

export interface Voice {
  say(text: string, opts?: { interrupt?: boolean }): void;
  cancel(): void;
  readonly speaking: boolean;
  /** Last thing said — shown in the debug view as a subtitle. */
  readonly subtitle: string;
  readonly status: string;
}

/** Browser Web Speech API. On Linux this goes through speech-dispatcher (espeak-ng). */
export class BrowserVoice implements Voice {
  subtitle = '';
  private voice: SpeechSynthesisVoice | null = null;
  private pending = 0;

  constructor(
    private readonly audio: AudioEngine,
    /** Browser voice name from the start-screen dropdown ('' = first en-GB voice). */
    private readonly voiceName = '',
    private readonly opts = { lang: 'en-GB', rate: 1.0, pitch: 0.9, duck: 0.35 },
  ) {
    if (!('speechSynthesis' in globalThis)) return;
    const pick = () => {
      const voices = speechSynthesis.getVoices();
      this.voice =
        voices.find((v) => v.name === voiceName) ??
        voices.find((v) => v.lang === opts.lang) ??
        voices.find((v) => v.lang.startsWith(opts.lang.slice(0, 2))) ??
        voices[0] ??
        null;
    };
    pick();
    speechSynthesis.addEventListener('voiceschanged', pick);
  }

  get speaking() {
    return this.pending > 0;
  }

  get status() {
    if (!('speechSynthesis' in globalThis)) return 'no speechSynthesis in this browser';
    const n = speechSynthesis.getVoices().length;
    return n ? `${this.voice?.name ?? '?'} (${n} voices)` : 'NO VOICES (Chrome on Linux: launch with --enable-speech-dispatcher, or use Firefox)';
  }

  say(text: string, { interrupt = false } = {}): void {
    this.subtitle = text;
    console.info('[steward]', text);
    if (!('speechSynthesis' in globalThis)) return;
    if (interrupt) this.cancel();
    const u = new SpeechSynthesisUtterance(text);
    if (this.voice) u.voice = this.voice;
    u.lang = this.voice?.lang ?? this.opts.lang;
    u.rate = this.opts.rate;
    u.pitch = this.opts.pitch;
    this.pending++;
    this.audio.setDuck(this.opts.duck);
    const done = () => {
      this.pending = Math.max(0, this.pending - 1);
      if (!this.pending) this.audio.setDuck(1);
    };
    u.onend = done;
    u.onerror = done;
    speechSynthesis.speak(u);
  }

  cancel(): void {
    if ('speechSynthesis' in globalThis) speechSynthesis.cancel();
    this.pending = 0;
    this.audio.setDuck(1);
  }
}

export interface StewardVoice {
  /** `piper:<model>` (e.g. piper:en_GB-alan-medium) or an espeak voice file (gmw/en). '' = server default. */
  voice: string;
  /** Piper: speaker id in a multi-speaker model. espeak: a variant, e.g. grandpa, m3. '' = none. */
  variant: string;
}

export function ttsUrl(text: string, v: StewardVoice): string {
  const q = new URLSearchParams({ text });
  if (v.voice) q.set('voice', v.voice);
  if (v.variant) q.set('variant', v.variant);
  return `/__tts?${q}`;
}

/**
 * The steward as a place in the world: speech rendered by Piper or espeak-ng on
 * the dev server (/__tts, see vite.config.ts) and played through an HRTF panner at `headBearing` (degrees
 * from where the lord faces; 225 = south-west, behind the left shoulder).
 * Falls back to the browser voice if the server can't render.
 */
export class PositionalVoice implements Voice {
  subtitle = '';
  private readonly fallback: BrowserVoice;
  private readonly cache = new Map<string, Promise<AudioBuffer>>();
  private readonly out: GainNode;
  private playing: AudioBufferSourceNode[] = [];
  /** When the queue of utterances will finish (audio clock). */
  private queueEnd = 0;
  private failed = false;
  private generation = 0;
  /** Playback is chained so utterances keep their order even if they render out of order. */
  private tail: Promise<void> = Promise.resolve();

  constructor(
    private readonly audio: AudioEngine,
    /** Voice + character, from the start-screen dropdowns (/__tts/voices). */
    readonly tts: StewardVoice = { voice: '', variant: '' },
    readonly headBearing = 225,
    readonly dist = 0.6,
    private readonly opts = { gain: 2.2, duck: 0.35 },
  ) {
    this.fallback = new BrowserVoice(audio);
    this.out = new GainNode(audio.ctx, { gain: opts.gain });
    // Not ducked: the steward goes straight to the UI bus.
    this.out.connect(audio.ui);
  }

  get speaking() {
    return this.audio.now < this.queueEnd || this.fallback.speaking;
  }

  get status() {
    const v = `${this.tts.voice || 'default'}${this.tts.variant ? ` #${this.tts.variant}` : ''}`;
    return this.failed ? `TTS server failed, browser fallback: ${this.fallback.status}` : `${v}, ${this.dist} m at ${this.headBearing}° (SW)`;
  }

  private render(text: string): Promise<AudioBuffer> {
    let p = this.cache.get(text);
    if (!p) {
      p = fetch(ttsUrl(text, this.tts))
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`tts ${r.status}`))))
        .then((b) => this.audio.ctx.decodeAudioData(b));
      p.catch(() => this.cache.delete(text));
      this.cache.set(text, p);
    }
    return p;
  }

  say(text: string, { interrupt = false } = {}): void {
    this.subtitle = text;
    console.info('[steward]', text);
    if (this.failed) return this.fallback.say(text, { interrupt });
    if (interrupt) this.cancel();
    const gen = this.generation;
    const rendered = this.render(text);
    this.tail = this.tail.then(() => rendered).then(
      (buf) => {
        if (gen !== this.generation) return;
        const e = this.audio;
        const yawDeg = (e.yaw * 180) / Math.PI;
        const p = e.panner(bearingToVec(yawDeg + this.headBearing, this.dist), this.out, { ref: 1 });
        const src = new AudioBufferSourceNode(e.ctx, { buffer: buf });
        src.connect(p);
        const t = Math.max(e.now + 0.02, this.queueEnd + 0.15);
        src.start(t);
        this.queueEnd = t + buf.duration;
        this.playing.push(src);
        e.setDuck(this.opts.duck);
        src.onended = () => {
          p.disconnect();
          this.playing = this.playing.filter((s) => s !== src);
          if (!this.playing.length) e.setDuck(1);
        };
      },
      (err) => {
        console.warn('[steward] positional TTS failed, using browser voice', err);
        this.failed = true;
        this.fallback.say(text, { interrupt });
      },
    );
  }

  cancel(): void {
    this.generation++;
    for (const s of this.playing) s.stop();
    this.playing = [];
    this.queueEnd = 0;
    this.fallback.cancel();
    this.audio.setDuck(1);
  }
}
