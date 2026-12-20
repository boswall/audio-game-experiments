// Text-to-speech behind a small interface so the backend can be swapped
// (browser speechSynthesis today; Piper/other neural TTS later — see CLAUDE.md).

import type { AudioEngine } from './audio';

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
    private readonly opts = { lang: 'en-GB', rate: 1.0, pitch: 0.9, duck: 0.35 },
  ) {
    if (!('speechSynthesis' in globalThis)) return;
    const pick = () => {
      const voices = speechSynthesis.getVoices();
      this.voice =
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
