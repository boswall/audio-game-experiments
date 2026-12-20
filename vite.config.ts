import { appendFileSync, mkdirSync } from 'node:fs';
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

export default defineConfig({
  plugins: [playtestLog()],
  server: { port: 5173, watch: { ignored: ['**/playtests/**'] } },
});
