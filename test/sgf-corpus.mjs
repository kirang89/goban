import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSgf, replaySgf, SgfReplayError } from '../src/sgf.mjs';

const directory = process.argv[2];
if (!directory) { throw new Error('Usage: node test/sgf-corpus.mjs <download-directory>'); }
const verify = fileURLToPath(new URL('../verify/', import.meta.url));
const open = name => {
  const input = new Uint8Array(readFileSync(join(directory, `${name}.sgf`)));
  const document = parseSgf(input);
  const output = document.toBytes();
  assert.deepEqual(output, input, name);
  assert.deepEqual(parseSgf(output).nodes, document.nodes, name);
  return replaySgf(document);
};

for (const [index, expected] of [187, 211, 176, 180, 280].entries()) {
  const name = `lee-${index + 1}`;
  const game = open(name);
  const states = [];
  const moves = [];
  for (;;) {
    const node = game.getNode();
    const move = node.state.lastMove;
    if (move) {
      moves.push(move.kind === 'play' ? move.point : null);
      states.push({ state: node.state });
    }
    if (!node.children.length) { break; }
    assert.equal(node.children.length, 1, name);
    game.next();
  }
  assert.equal(states.length, expected, name);
  const trace = execFileSync('lake', ['env', 'lean', '--run', 'Main.lean'], {
    cwd: verify, input: JSON.stringify({ size: 19, moves }), encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
  });
  assert.deepEqual(states, JSON.parse(trace), name);
  console.log(`${name}: ${states.length} moves match Lean`);
}

const examples = [
  ['sabaki-complex', 287, 26], ['sabaki-japanese', 3, 0],
  ['sabaki-utf16le', 165, 0], ['sabaki-utf8bom', 165, 0],
];
for (const [name, nodes, forks] of examples) {
  const game = open(name);
  const pending = [game.getNode().id];
  const visited = new Set();
  let branches = 0;
  while (pending.length) {
    const node = game.getNode(pending.pop());
    assert(!visited.has(node.id), `${name}: duplicate node`);
    visited.add(node.id);
    if (node.children.length > 1) { branches++; }
    for (const id of node.children) {
      assert.equal(game.getNode(id).parentId, node.id, name);
      pending.push(id);
    }
  }
  assert.deepEqual([visited.size, branches], [nodes, forks], name);
  if (name === 'sabaki-japanese') {
    game.next();
    assert.match(game.next().comment, /囲碁.*is fun/u);
  }
  console.log(`${name}: ${nodes} nodes, ${forks} branch points`);
}

assert.throws(() => open('kogo'), { name: SgfReplayError.name, message: /node 48950: Illegal move: suicide/ });
console.log('kogo: document round-trips; strict replay rejects the suicide at node 48950');
console.log('All ten untouched SGF files round-trip byte-for-byte and retain their parsed trees.');
