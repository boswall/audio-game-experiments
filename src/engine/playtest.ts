// Sends playtest events to the Vite dev server, which appends them to
// playtests/<session>.jsonl (see vite.config.ts). Lets an agent read what
// happened in a session, and the moments you marked as interesting.

export class Playtest {
  readonly session: string;
  private queue: object[] = [];

  /** prefix 'smoke-' marks automated runs so they're easy to tell from real playtests. */
  constructor(experimentId: string, prefix = '') {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    this.session = `${prefix}${stamp}_${experimentId}`;
    setInterval(() => this.flush(), 2000);
    addEventListener('pagehide', () => this.flush(true));
  }

  event(type: string, data: Record<string, unknown> = {}): void {
    this.queue.push({ t: new Date().toISOString(), type, ...data });
  }

  flush(beacon = false): void {
    if (!this.queue.length) return;
    const body = JSON.stringify({ session: this.session, lines: this.queue });
    this.queue = [];
    if (beacon) navigator.sendBeacon('/__playtest', new Blob([body], { type: 'application/json' }));
    else fetch('/__playtest', { method: 'POST', headers: { 'content-type': 'application/json' }, body }).catch(() => {});
  }
}
