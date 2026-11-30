#!/usr/bin/env node
// A bridge between a browser and KataGo's analysis engine. KataGo speaks JSON lines on stdin and
// stdout, which a page can't reach; this runs KataGo and answers its queries over HTTP. No
// dependencies: Node 20 or later.
//
//   node examples/katago/bridge.mjs [--port 8780] [--host 127.0.0.1] -- katago analysis -config analysis.cfg -model model.bin.gz
//   node examples/katago/bridge.mjs     (Homebrew's katago, with the config and model it installs)
//
// GET  /status  → { ready, version } once KataGo answers query_version.
// POST /query   → one KataGo query (without id); the reply is KataGo's final response for it.
//                 Closing the request terminates the query in KataGo.
//
// Winrates, score leads and ownership are reported from Black's side: the bridge adds
// reportAnalysisWinratesAs=BLACK to KataGo's command line, so the page needn't know KataGo's config.

import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';

const argv = process.argv.slice(2);
const split = argv.indexOf('--');
const own = split === -1 ? argv : argv.slice(0, split);
const command = split === -1 ? [] : argv.slice(split + 1);
/** @param {string} name @param {string} fallback */
const option = (name, fallback) => { const at = own.indexOf(name); return at === -1 ? fallback : own[at + 1]; };
const port = Number(option('--port', '8780'));
const host = option('--host', '127.0.0.1');

// Without a command, use the config and newest kata1 model Homebrew's katago installs.
if (command.length === 0) {
  const share = ['/opt/homebrew/share/katago', '/usr/local/share/katago'].find(dir => existsSync(`${dir}/configs/analysis_example.cfg`));
  const model = share && readdirSync(share).filter(name => /^kata1-.*\.bin\.gz$/.test(name)).sort().at(-1);
  if (!share || !model) {
    process.stderr.write('Usage: node examples/katago/bridge.mjs [--port 8780] [--host 127.0.0.1] -- katago analysis -config <cfg> -model <model>\n');
    process.stderr.write('(With no command it uses Homebrew\'s katago: brew install katago.)\n');
    process.exit(2);
  }
  command.push('katago', 'analysis', '-config', `${share}/configs/analysis_example.cfg`, '-model', `${share}/${model}`);
}

// Report everything from Black's side, merged into an -override-config the command already has.
const overrideAt = command.indexOf('-override-config');
if (overrideAt === -1) { command.push('-override-config', 'reportAnalysisWinratesAs=BLACK'); }
else if (!command[overrideAt + 1]?.includes('reportAnalysisWinratesAs')) { command[overrideAt + 1] += ',reportAnalysisWinratesAs=BLACK'; }

const katago = spawn(command[0], command.slice(1), { stdio: ['pipe', 'pipe', 'inherit'] });
let exited = /** @type {string|null} */ (null);
let version = /** @type {string|null} */ (null);
let next = 0;
/** @type {Map<string, (response: any) => void>} */
const pending = new Map();

katago.on('error', error => { exited = error.message; process.stderr.write(`Couldn't start ${command[0]}: ${error.message}\n`); });
katago.on('exit', (code, signal) => {
  exited = `KataGo exited (${signal ?? code})`;
  process.stderr.write(`${exited}\n`);
  for (const resolve of pending.values()) { resolve({ error: exited }); }
  pending.clear();
});

createInterface({ input: katago.stdout }).on('line', line => {
  let response;
  try { response = JSON.parse(line); } catch { return process.stderr.write(`Not JSON from KataGo: ${line}\n`); }
  // A warning comes before the query's real response, under the same id.
  if (response.warning) { return process.stderr.write(`KataGo warning (${response.id}): ${response.warning}\n`); }
  if (response.isDuringSearch) { return; }
  const resolve = pending.get(response.id);
  if (!resolve) { return; }
  pending.delete(response.id);
  resolve(response);
});

/** @param {object} query @returns {[string, Promise<any>]} */
function send(query) {
  const id = `q${++next}`;
  const reply = new Promise(resolve => { pending.set(id, resolve); });
  katago.stdin.write(`${JSON.stringify({ ...query, id })}\n`);
  return [id, reply];
}

const loaded = send({ action: 'query_version' })[1];

/** @param {import('node:http').ServerResponse} res @param {number} status @param {unknown} body */
function reply(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

createServer(async (req, res) => {
  // Any page may use the bridge, including one served over HTTPS (Chrome's private network access).
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-headers', 'content-type');
  res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
  res.setHeader('access-control-allow-private-network', 'true');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

  if (req.method === 'GET' && req.url === '/status') { return reply(res, 200, { ready: Boolean(version) && !exited, version, error: exited }); }
  if (req.method !== 'POST' || req.url !== '/query') { return reply(res, 404, { error: 'GET /status or POST /query' }); }
  if (exited) { return reply(res, 503, { error: exited }); }

  let query;
  try {
    let body = '';
    for await (const chunk of req) { body += chunk; }
    query = JSON.parse(body);
  } catch {
    return reply(res, 400, { error: 'The body is one KataGo query, as JSON.' });
  }
  if (query === null || typeof query !== 'object' || Array.isArray(query)) { return reply(res, 400, { error: 'The body is one KataGo query, as JSON.' }); }
  if (Array.isArray(query.analyzeTurns) && query.analyzeTurns.length > 1) { return reply(res, 400, { error: 'One turn per query: analyzeTurns has at most one entry.' }); }

  const [id, answer] = send(query);
  // The page moved on (a new game, or it navigated away): stop KataGo searching for nothing.
  res.on('close', () => { if (!res.writableEnded && pending.has(id)) { pending.delete(id); send({ action: 'terminate', terminateId: id }); } });
  const response = await answer;
  if (res.destroyed) { return; }
  reply(res, response.error ? 400 : 200, response);
}).listen(port, host, () => process.stderr.write(`Bridge listening on http://${host}:${port}; waiting for KataGo to load.\n`));

for (const signal of /** @type {const} */ (['SIGINT', 'SIGTERM'])) {
  process.on(signal, () => { katago.kill(); process.exit(0); });
}

// KataGo loads its model before it reads queries; the first answer says it's ready.
const first = await loaded;
if (!first.error) {
  version = first.version;
  process.stderr.write(`KataGo ${version} ready. Bridge on http://${host}:${port}\n`);
}
