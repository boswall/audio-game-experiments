import { execFile, spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/**
 * Dev-server endpoint the game POSTs playtest events to.
 * Each session is appended to playtests/<session>.jsonl so an agent can read
 * what happened (and the notes you marked) after a play session.
 */
function playtestLog(): Plugin {
  return {
    name: 'playtest-log',
    configureServer(server) {
      server.middlewares.use('/__playtest', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        let body = '';
        req.on('data', (chunk) => (body += chunk));
        req.on('end', () => {
          try {
            const { session, lines } = JSON.parse(body) as { session: string; lines: unknown[] };
            if (!/^[\w-]+$/.test(session)) throw new Error('bad session id');
            const dir = join(server.config.root, 'playtests');
            mkdirSync(dir, { recursive: true });
            appendFileSync(join(dir, `${session}.jsonl`), lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
            res.end('ok');
          } catch (err) {
            res.statusCode = 400;
            res.end(String(err));
          }
        });
      });
    },
  };
}

interface TtsCharacter {
  id: string;
  name: string;
}

interface TtsVoice {
  /** espeak: a voice file (gmw/en). piper: `piper:<model name>`. */
  id: string;
  name: string;
  engine: 'piper' | 'espeak';
  /** Piper multi-speaker models: their speakers. espeak voices use `espeakVariants` instead. */
  characters?: TtsCharacter[];
}

/** Parse `espeak-ng --voices=<x>` output, keeping entries whose voice file starts with `filePrefix`. */
function espeakList(arg: string, filePrefix: string): Promise<{ lang: string; name: string; gender: string; file: string }[]> {
  return new Promise((resolve) => {
    execFile('espeak-ng', [`--voices=${arg}`], (err, out) => {
      if (err) return resolve([]);
      const rows = [];
      for (const line of out.split('\n').slice(1)) {
        const [, lang, ag, name, file] = line.trim().split(/\s+/);
        if (!lang || !name || !file?.startsWith(filePrefix)) continue;
        rows.push({ lang, name: name.replace(/_/g, ' '), gender: ag?.split('/')[1] ?? '', file });
      }
      resolve(rows);
    });
  });
}

const PIPER_DIR = join(import.meta.dirname, '.piper');
const PIPER_BIN = join(PIPER_DIR, 'venv/bin/piper');

/** Installed Piper voices (scripts/piper-setup.sh puts them in .piper/voices). */
function piperVoices(): TtsVoice[] {
  const dir = join(PIPER_DIR, 'voices');
  if (!existsSync(PIPER_BIN) || !existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.onnx') && existsSync(join(dir, `${f}.json`)))
    .sort()
    .map((f) => {
      const model = f.slice(0, -5);
      const cfg = JSON.parse(readFileSync(join(dir, `${f}.json`), 'utf8')) as { speaker_id_map?: Record<string, number> };
      const speakers = Object.entries(cfg.speaker_id_map ?? {});
      const [, region, who, quality] = /^en_(\w+)-(.+)-(\w+)$/.exec(model) ?? [];
      return {
        id: `piper:${model}`,
        name: who ? `Piper: ${who.replace(/_/g, ' ')} (${region}, ${quality})` : `Piper: ${model}`,
        engine: 'piper' as const,
        characters: speakers.length > 1 ? speakers.map(([name, id]) => ({ id: String(id), name: `speaker ${name}` })) : undefined,
      };
    });
}

/** Run a command with `input` on stdin; resolve its stdout. */
function run(cmd: string, args: string[], input: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    let err = '';
    p.stdout.on('data', (c: Buffer) => out.push(c));
    p.stderr.on('data', (c: Buffer) => (err += c));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`${cmd} exited ${code}: ${err.slice(-300)}`))));
    p.stdin.end(input);
  });
}

/** WAVs written to a pipe can carry placeholder sizes; set the RIFF and data chunk sizes from the real length. */
function fixWav(wav: Buffer): Buffer {
  wav.writeUInt32LE(wav.length - 8, 4);
  const data = wav.indexOf('data', 12);
  if (data > 0) wav.writeUInt32LE(wav.length - data - 8, data + 4);
  return wav;
}

/**
 * Dev-server TTS, so the steward's voice can go through an HRTF panner
 * (browser speechSynthesis can't):
 *   GET /__tts/voices                                  → { voices, espeakVariants } (Piper first)
 *   GET /__tts?text=...&voice=piper:<model>&variant=<speaker id>
 *   GET /__tts?text=...&voice=gmw/en&variant=<espeak variant>   → WAV
 */
function tts(): Plugin {
  const SAFE = /^[\w/:-]{1,60}$/;
  return {
    name: 'tts',
    configureServer(server) {
      server.middlewares.use('/__tts/voices', (_req, res) => {
        void Promise.all([espeakList('en', 'gmw/'), espeakList('variant', '!v/')]).then(([accents, variants]) => {
          const espeak: TtsVoice[] = accents
            .filter((a) => a.lang !== 'en-shaw')
            // Variants only apply to a voice *file* (gmw/en+f3); a language code (en-gb+f3) silently ignores them.
            .map((a) => ({ id: a.file, name: `espeak: ${a.name}`, engine: 'espeak' }));
          const espeakVariants = variants.map((v) => ({ id: v.file.slice(3), name: `${v.name} (${v.gender})` }));
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ voices: [...piperVoices(), ...espeak], espeakVariants }));
        });
      });
      server.middlewares.use('/__tts', (req, res) => {
        const q = new URL(req.url ?? '', 'http://x').searchParams;
        const text = q.get('text')?.slice(0, 500) ?? '';
        const voice = q.get('voice') ?? 'gmw/en';
        const variant = q.get('variant') ?? '';
        if (!SAFE.test(voice) || (variant && !SAFE.test(variant))) {
          res.statusCode = 400;
          res.end('bad voice');
          return;
        }
        let job: Promise<Buffer>;
        if (voice.startsWith('piper:')) {
          const model = join(PIPER_DIR, 'voices', `${voice.slice(6)}.onnx`);
          if (!existsSync(model) || (variant && !/^\d+$/.test(variant))) {
            res.statusCode = 404;
            res.end('no such piper voice');
            return;
          }
          job = run(PIPER_BIN, ['-m', model, '-f', '-', ...(variant ? ['-s', variant] : [])], text);
        } else {
          job = run('espeak-ng', ['-v', variant ? `${voice}+${variant}` : voice, '-s', '160', '-p', '40', '--stdout', '--', text], '');
        }
        job.then(
          (wav) => {
            if (wav.length < 44) throw new Error('no audio');
            res.setHeader('Content-Type', 'audio/wav');
            res.end(fixWav(wav));
          },
        ).catch((err: unknown) => {
          res.statusCode = 500;
          res.end(String(err));
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [playtestLog(), tts()],
  server: { port: 5173, watch: { ignored: ['**/playtests/**'] } },
});
