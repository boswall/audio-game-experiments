// Top-down debug view. Purely for the developer — the game is meant to be
// played blindfolded (Back / V). North is up.

import { COMMON_CONTROLS, type Game } from '../game/game';
import { DISTRICT_IDS } from '../sim/config';
import { dayFraction, foodDays, idleWorkers, isNight, people, seasonOf } from '../sim/village';

/** Minimum metres shown from centre to edge; grows to fit the furthest district (far option). */
const MIN_WORLD_RADIUS = 45;
const PANEL_W = 430;

export class DebugView {
  private readonly c: CanvasRenderingContext2D;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.c = canvas.getContext('2d')!;
  }

  draw(g: Game): void {
    const { canvas, c } = this;
    const dpr = devicePixelRatio || 1;
    const w = innerWidth;
    const h = innerHeight;
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = '#000';
    c.fillRect(0, 0, w, h);

    if (g.blindfold) {
      c.fillStyle = '#333';
      c.font = '14px system-ui';
      c.fillText(`Blindfolded — Back / V to see${g.paused ? '   [PAUSED]' : ''}`, 16, h - 16);
      return;
    }

    this.drawMap(g, PANEL_W, 0, w - PANEL_W, h);
    this.drawPanel(g, 16, 24);
  }

  private drawMap(g: Game, x0: number, y0: number, w: number, h: number) {
    const { c } = this;
    const cx = x0 + w / 2;
    const cy = y0 + h / 2;
    let WORLD_RADIUS = MIN_WORLD_RADIUS;
    for (const d of g.soundscape.districts.values()) {
      WORLD_RADIUS = Math.max(WORLD_RADIUS, (Math.hypot(d.center.x, d.center.y) + d.def.spread) * 1.1);
    }
    const scale = (Math.min(w, h) / 2 - 20) / WORLD_RADIUS;
    const sx = (x: number) => cx + x * scale;
    const sy = (y: number) => cy - y * scale;
    const now = g.audio.now;

    c.strokeStyle = '#1d1d1d';
    const ring = WORLD_RADIUS > 60 ? 20 : 10;
    for (let r = ring; r < WORLD_RADIUS; r += ring) {
      c.beginPath();
      c.arc(cx, cy, r * scale, 0, Math.PI * 2);
      c.stroke();
    }
    c.fillStyle = '#555';
    c.font = '13px system-ui';
    c.textAlign = 'center';
    c.fillText('N', cx, cy - WORLD_RADIUS * scale - 4);
    c.fillText('S', cx, cy + WORLD_RADIUS * scale + 14);
    c.fillText('E', cx + WORLD_RADIUS * scale + 8, cy + 4);
    c.fillText('W', cx - WORLD_RADIUS * scale - 8, cy + 4);

    // Districts
    for (const d of g.soundscape.districts.values()) {
      const st = g.state.districts[d.def.id];
      const px = sx(d.center.x);
      const py = sy(d.center.y);
      c.fillStyle = `hsla(${st.health * 120}, 65%, 40%, 0.35)`;
      c.beginPath();
      c.arc(px, py, d.def.spread * scale, 0, Math.PI * 2);
      c.fill();
      const focused = g.focus.amount * (g.focus.closeness[d.def.id] ?? 0);
      if (focused > 0) {
        c.strokeStyle = `rgba(255,255,255,${focused})`;
        c.lineWidth = 3;
        c.stroke();
        c.lineWidth = 1;
        c.strokeStyle = `rgba(255,255,255,${focused * 0.4})`;
        c.beginPath();
        c.moveTo(cx, cy);
        c.lineTo(px, py);
        c.stroke();
      }
      if (g.aim === d.def.id) {
        c.setLineDash([6, 6]);
        c.strokeStyle = '#8cf';
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(cx, cy);
        c.lineTo(px, py);
        c.stroke();
        c.setLineDash([]);
        c.lineWidth = 1;
      }
      c.fillStyle = '#ddd';
      c.font = 'bold 14px system-ui';
      c.fillText(d.def.label, px, py - 6);
      c.font = '12px system-ui';
      c.fillStyle = '#aaa';
      c.fillText(`${st.workers}/${g.cfg.districts[d.def.id].need} workers · ${Math.round(st.health * 100)}% · ${st.band}`, px, py + 10);
    }

    // Recent one-shots
    c.font = '11px system-ui';
    for (const r of g.soundscape.recent) {
      const a = Math.max(0, 1 - (now - r.at) / 3);
      c.fillStyle = `rgba(255,220,120,${a})`;
      c.beginPath();
      c.arc(sx(r.pos.x), sy(r.pos.y), 3, 0, Math.PI * 2);
      c.fill();
      c.fillText(r.name, sx(r.pos.x), sy(r.pos.y) - 6);
    }

    // The lord
    const yaw = g.headYaw;
    c.save();
    c.translate(cx, cy);
    c.rotate(yaw);
    c.fillStyle = '#fff';
    c.beginPath();
    c.moveTo(0, -12);
    c.lineTo(7, 8);
    c.lineTo(-7, 8);
    c.closePath();
    c.fill();
    c.restore();
    c.textAlign = 'left';
  }

  private drawPanel(g: Game, x: number, y: number) {
    const { c } = this;
    const s = g.state;
    const lines: [string, string?][] = [];
    const add = (t: string, color?: string) => lines.push([t, color]);
    const f = dayFraction(s);
    const hour = Math.floor(f * 24);

    add(g.exp.title, '#fff');
    for (const l of wrap(g.exp.question, 60)) add(l, '#9ab');
    add(`Layout: ${g.opts.layout.id} · rear cue: ${g.soundscape.rearCue ? 'on' : 'off'}`, '#9ab');
    add('');
    add(`Day ${Math.floor(s.day) + 1} · ${seasonOf(s, g.cfg)} · ${String(hour).padStart(2, '0')}:00 ${isNight(s, g.cfg) ? '(night)' : ''} ${s.raining ? '· raining' : ''}`);
    add(`People ${people(s)} (idle ${idleWorkers(s)}) · morale ${Math.round(s.morale * 100)}%`);
    add(`Food ${s.food.toFixed(1)} (${foodDays(s, g.cfg).toFixed(1)} days) · wood ${s.wood.toFixed(1)} · coin ${s.coin.toFixed(1)}`);
    for (const id of DISTRICT_IDS) {
      const d = s.districts[id];
      add(`  ${id.padEnd(7)} ${'█'.repeat(Math.round(d.health * 20)).padEnd(20, '·')} ${d.workers}w`, '#8a8');
    }
    add('');
    if (g.paused) add('[PAUSED]', '#f88');
    if (g.timeScale !== 1) add(`[fast ×${g.timeScale}]`, '#fc8');
    add('Controls', '#fff');
    for (const l of [...g.opts.sticks.controls, ...g.exp.controls, ...COMMON_CONTROLS]) for (const w of wrap(l, 62)) add(w, '#999');
    add('');
    add(`Steward voice: ${g.voice.status}`, '#777');
    if (g.voice.subtitle) for (const l of wrap(`“${g.voice.subtitle}”`, 60)) add(l, '#fd9');
    add('');
    const pad = g.lastInput?.pad;
    add(pad ? `Pad: ${pad.id.slice(0, 50)}` : 'Pad: none — press a button on the controller', '#777');
    if (pad) add(`  mapping ${pad.mapping} · axes ${pad.axes.map((a) => a.toFixed(1)).join(' ')}`, '#666');
    add(`Log: playtests/${g.log.session}.jsonl`, '#666');

    c.font = '13px ui-monospace, monospace';
    lines.forEach(([t, color], i) => {
      c.fillStyle = color ?? '#ccc';
      c.fillText(t, x, y + i * 17);
    });
  }
}

function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    if ((line + ' ' + word).trim().length > width) {
      out.push(line);
      line = '  ' + word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) out.push(line);
  return out;
}
