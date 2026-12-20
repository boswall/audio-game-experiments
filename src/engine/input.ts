// Unified controller + keyboard input. Everything downstream sees an
// Xbox-style pad, whichever device is in use.
//
// Sticks: x right = +1, y UP = +1 (inverted from the Gamepad API), radial deadzone.

export type Button =
  | 'A' | 'B' | 'X' | 'Y' | 'LB' | 'RB' | 'LT' | 'RT'
  | 'Back' | 'Start' | 'LS' | 'RS' | 'Up' | 'Down' | 'Left' | 'Right'
  /** Keyboard only: N — mark a playtest note with typed text. */
  | 'Note';

export interface Stick {
  x: number;
  y: number;
}

export interface InputFrame {
  left: Stick;
  right: Stick;
  held: ReadonlySet<Button>;
  /** Went down this frame. */
  pressed: ReadonlySet<Button>;
  pad: { id: string; mapping: string; axes: readonly number[] } | null;
}

// Gamepad API "standard" mapping (Chrome; Firefox on most systems).
const STANDARD: Button[] = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'LS', 'RS', 'Up', 'Down', 'Left', 'Right'];
// Linux xpad driver raw layout (Firefox on Linux reports this for a 360 pad).
const XPAD_BUTTONS: (Button | null)[] = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'Back', 'Start', null, 'LS', 'RS'];

const KEYS: Record<string, Button> = {
  ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  KeyB: 'B', KeyX: 'X', KeyY: 'Y', Space: 'RB',
  KeyE: 'RT', KeyQ: 'LT', KeyF: 'Up', KeyM: 'Down',
  KeyV: 'Back', KeyP: 'Start', KeyC: 'RS', KeyN: 'Note',
};
// Right stick on IJKL, left stick on WASD.
const STICK_KEYS: Record<string, ['left' | 'right', 'x' | 'y', number]> = {
  KeyI: ['right', 'y', 1], KeyK: ['right', 'y', -1], KeyJ: ['right', 'x', -1], KeyL: ['right', 'x', 1],
  KeyW: ['left', 'y', 1], KeyS: ['left', 'y', -1], KeyA: ['left', 'x', -1], KeyD: ['left', 'x', 1],
};

const DEADZONE = 0.2;

function deadzone(x: number, y: number): Stick {
  const m = Math.hypot(x, y);
  if (m < DEADZONE) return { x: 0, y: 0 };
  const scaled = Math.min(1, (m - DEADZONE) / (1 - DEADZONE));
  return { x: (x / m) * scaled, y: (y / m) * scaled };
}

export class Input {
  private keys = new Set<string>();
  private prevHeld = new Set<Button>();

  constructor() {
    addEventListener('keydown', (e) => {
      if (e.code in KEYS || e.code in STICK_KEYS || e.code === 'Tab') e.preventDefault();
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
  }

  /** First connected gamepad, preferring an Xbox-ish one. */
  static pad(): Gamepad | null {
    const pads = [...navigator.getGamepads()].filter((p): p is Gamepad => !!p && p.connected);
    return pads.find((p) => /x-?box|xinput|045e/i.test(p.id)) ?? pads[0] ?? null;
  }

  poll(): InputFrame {
    const held = new Set<Button>();
    let lx = 0, ly = 0, rx = 0, ry = 0;

    const pad = Input.pad();
    if (pad) {
      const b = (i: number) => !!pad.buttons[i]?.pressed;
      const ax = (i: number) => pad.axes[i] ?? 0;
      if (pad.mapping === 'standard') {
        STANDARD.forEach((name, i) => b(i) && held.add(name));
        [lx, ly, rx, ry] = [ax(0), -ax(1), ax(2), -ax(3)];
      } else {
        XPAD_BUTTONS.forEach((name, i) => name && b(i) && held.add(name));
        [lx, ly, rx, ry] = [ax(0), -ax(1), ax(3), -ax(4)];
        if (ax(2) > 0) held.add('LT');
        if (ax(5) > 0) held.add('RT');
        if (ax(6) < -0.5) held.add('Left');
        if (ax(6) > 0.5) held.add('Right');
        if (ax(7) < -0.5) held.add('Up');
        if (ax(7) > 0.5) held.add('Down');
      }
    }

    const sticks = { left: { x: 0, y: 0 }, right: { x: 0, y: 0 } };
    for (const code of this.keys) {
      const k = KEYS[code];
      if (k) held.add(k);
      const s = STICK_KEYS[code];
      if (s) sticks[s[0]][s[1]] += s[2];
    }
    const pressed = new Set([...held].filter((b) => !this.prevHeld.has(b)));
    this.prevHeld = held;

    // Another window has focus (e.g. a second game tab): ignore the pad, which
    // the Gamepad API reports to every open page.
    if (!document.hasFocus()) {
      return { left: { x: 0, y: 0 }, right: { x: 0, y: 0 }, held: new Set(), pressed: new Set(), pad: null };
    }

    return {
      left: deadzone(lx + sticks.left.x, ly + sticks.left.y),
      right: deadzone(rx + sticks.right.x, ry + sticks.right.y),
      held,
      pressed,
      pad: pad ? { id: pad.id, mapping: pad.mapping || '(none)', axes: pad.axes } : null,
    };
  }
}
