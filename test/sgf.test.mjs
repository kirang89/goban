import assert from 'node:assert/strict';
import test from 'node:test';
import { importSgf, SgfError } from '../src/sgf.mjs';

test('opens setup, variations, captures and comments as navigable nodes', () => {
  const game = importSgf(String.raw`(;FF[4]GM[1]SZ[9]AB[ba]PL[W]C[Start\] here];W[aa](;B[ab]C[Capture]LB[ab:A\:1])(;B[]C[Pass]))`);
  assert.equal(game.getNode().comment, 'Start] here');
  assert.equal(game.getState().next, 'white');
  assert.deepEqual(game.getState().stones, [{ x: 1, y: 0, color: 'black' }]);
  const fork = game.next();
  assert.equal(fork.children.length, 2);
  const capture = game.next();
  assert.equal(capture.state.captures.black, 1);
  assert.equal(capture.state.stones.length, 2);
  assert.deepEqual(capture.marks, [{ at: { x: 0, y: 1 }, kind: 'label', text: 'A:1' }]);
  game.previous();
  const pass = game.next(fork.children[1]);
  assert.equal(pass.comment, 'Pass');
  assert.deepEqual(pass.state.lastMove, { kind: 'pass', color: 'black' });
  assert.deepEqual(pass.state.stones, fork.state.stones);
});

test('keeps identical variations and setup-only or empty nodes separate', () => {
  const game = importSgf('(;SZ[9]AB[aa:ab]HA[2];AE[ab]TR[aa:ab]SL[ba];(;W[cc]C[one])(;W[cc]C[two]))');
  assert.equal(game.getState().next, 'white');
  assert.equal(game.getState().stones.length, 2);
  const setup = game.next();
  assert.equal(setup.state.stones.length, 1);
  assert.equal(setup.state.moveNumber, 0);
  assert.equal(setup.marks.length, 3);
  assert.equal(game.next().comment, null);
  const fork = game.getNode();
  assert.equal(fork.children.length, 2);
  assert.equal(game.next(fork.children[1]).comment, 'two');
  assert.equal(game.goTo(fork.children[0]).comment, 'one');
});

test('decodes a UTF-16 file before parsing its comments', () => {
  const source = '(;FF[4]SZ[9]C[棋譜];B[ee])';
  const bytes = new Uint8Array([255, 254, ...Array.from(source).flatMap(c => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])]);
  const game = importSgf(bytes);
  assert.equal(game.getNode().comment, '棋譜');
  assert.equal(game.next().state.moveNumber, 1);
});

test('reports a malformed or illegal record with useful context', () => {
  for (const source of ['(;SZ[9];B[aa];W[aa])', '(;SZ[9]C[missing)', '(;SZ[11])', '(;SZ[9](;B[aa]);B[ba])', '(;SZ[9])(;SZ[9])']) {
    assert.throws(() => importSgf(source), SgfError);
  }
});
