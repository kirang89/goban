import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { importSgf, parseSgf, replaySgf, SgfError, SgfReplayError } from '../src/sgf.mjs';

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

test('retains the entire SGF collection independently of strict replay', () => {
  const source = String.raw` (;FF[4]SZ[11]PB[A\] B]ZZ[one][two];) (;GM[2]C[Another game]) `;
  const input = new TextEncoder().encode(source);
  const document = parseSgf(input);
  const expected = [
    { parentId: null, properties: [
      { name: 'FF', values: ['4'] }, { name: 'SZ', values: ['11'] },
      { name: 'PB', values: [String.raw`A\] B`] }, { name: 'ZZ', values: ['one', 'two'] },
    ] },
    { parentId: 0, properties: [] },
    { parentId: null, properties: [{ name: 'GM', values: ['2'] }, { name: 'C', values: ['Another game'] }] },
  ];
  assert.deepEqual(document.nodes, expected);
  assert.throws(() => replaySgf(document), SgfReplayError);
  const output = document.toBytes();
  assert.deepEqual(output, input);
  assert.deepEqual(parseSgf(output).nodes, expected);
  input.fill(0);
  output.fill(0);
  assert.equal(new TextDecoder().decode(document.toBytes()), source);
});

test('exports added moves as ordered variations and preserves original values', () => {
  const document = parseSgf('(;SZ[9]PB[Black];B[aa];W[bb]ZZ[a][b])');
  const edited = document.withMove(1, { kind: 'pass', color: 'white' });
  const expected = parseSgf('(;SZ[9]PB[Black];B[aa](;W[bb]ZZ[a][b])(;W[]))');
  const reopened = parseSgf(edited.toBytes());
  assert.deepEqual(reopened.nodes, expected.nodes);
  assert.equal(document.nodes.length, 3);
  const game = replaySgf(reopened);
  assert.equal(game.next().children.length, 2);
  assert.deepEqual(game.next(3).state.lastMove, { kind: 'pass', color: 'white' });
});

test('keeps legacy input bytes and exports edited text with a matching charset', () => {
  const source = '(;FF[4]CA[ISO-8859-1]SZ[9]PB[René])';
  const input = Uint8Array.from(source, char => char.charCodeAt(0));
  const document = parseSgf(input);
  assert.deepEqual(document.toBytes(), input);
  const edited = document.withMove(0, { kind: 'play', color: 'black', point: { x: 2, y: 2 } });
  const output = edited.toBytes();
  assert.equal(new TextDecoder('utf-8', { fatal: true }).decode(output), '(;FF[4]CA[UTF-8]SZ[9]PB[René];B[cc])');
  assert.deepEqual(parseSgf(output).nodes[0].properties.at(-1), { name: 'PB', values: ['René'] });
});

test('opens a file whose charset label is unknown and reports the fallback', () => {
  const input = new TextEncoder().encode('(;FF[4]CA[bogus]SZ[9]PB[René];B[cc])');
  const document = parseSgf(input);
  assert.deepEqual(document.decoding, { encoding: 'utf-8', declared: 'bogus', fallback: true });
  assert.deepEqual(document.nodes[0].properties.at(-1), { name: 'PB', values: ['René'] });
  assert.deepEqual(document.toBytes(), input);
  assert.equal(replaySgf(document).next().state.lastMove.point.x, 2);
  const edited = document.withMove(1, { kind: 'pass', color: 'white' }).toBytes();
  assert.equal(new TextDecoder('utf-8', { fatal: true }).decode(edited), '(;FF[4]CA[UTF-8]SZ[9]PB[René];B[cc];W[])');
});

test('opens a file whose bytes do not match its charset label', () => {
  const source = '(;FF[4]CA[UTF-8]SZ[9]PB[René])';
  const input = Uint8Array.from(source, char => char.charCodeAt(0));
  const document = parseSgf(input);
  assert.deepEqual(document.decoding, { encoding: 'windows-1252', declared: 'UTF-8', fallback: true });
  assert.deepEqual(document.nodes[0].properties.at(-1), { name: 'PB', values: ['René'] });
  assert.deepEqual(document.toBytes(), input);
  const edited = document.withComment(0, 'Read').toBytes();
  assert.equal(new TextDecoder('utf-8', { fatal: true }).decode(edited), '(;FF[4]CA[UTF-8]SZ[9]PB[René]C[Read])');
});

test('opens the mislabelled fixture: declared UTF-8, saved as Latin-1', () => {
  const input = new Uint8Array(readFileSync(new URL('fixtures/mislabelled-charset.sgf', import.meta.url)));
  assert.throws(() => new TextDecoder('utf-8', { fatal: true }).decode(input), TypeError);
  const document = parseSgf(input);
  assert.deepEqual(document.decoding, { encoding: 'windows-1252', declared: 'UTF-8', fallback: true });
  const names = document.nodes[0].properties.filter(({ name }) => name === 'PB' || name === 'PW');
  assert.deepEqual(names.map(({ values }) => values[0]), ['René Lefèvre', 'Jürgen Müller']);
  assert.deepEqual(document.toBytes(), input);
  const game = replaySgf(document);
  let moves = 0;
  while (game.getNode().children.length) { game.next(); moves += 1; }
  assert.equal(moves, 5);
});

test('decodes correctly labelled legacy encodings as declared', () => {
  const bytes = (head, name, tail) => Uint8Array.from([...head].map(c => c.charCodeAt(0)).concat(name, [...tail].map(c => c.charCodeAt(0))));
  const gb = parseSgf(bytes('(;FF[4]CA[GB2312]SZ[9]PB[', [0xba, 0xda], '])'));
  assert.deepEqual(gb.decoding, { encoding: 'gbk', declared: 'GB2312', fallback: false });
  assert.deepEqual(gb.nodes[0].properties.at(-1), { name: 'PB', values: ['黑'] });
  const sjis = parseSgf(bytes('(;FF[4]CA[Shift_JIS]SZ[9]PB[', [0x8d, 0x95], '])'));
  assert.deepEqual(sjis.decoding, { encoding: 'shift_jis', declared: 'Shift_JIS', fallback: false });
  assert.deepEqual(sjis.nodes[0].properties.at(-1), { name: 'PB', values: ['黒'] });
});

test('describes decoding only for byte input', () => {
  const unlabelled = parseSgf(new TextEncoder().encode('(;SZ[9]PB[René])'));
  assert.deepEqual(unlabelled.decoding, { encoding: 'utf-8', declared: null, fallback: false });
  assert.equal(parseSgf('(;SZ[9])').decoding, undefined);
  assert.equal(unlabelled.withComment(0, 'Edited').decoding, undefined);
});

test('distinguishes invalid syntax from a valid document with illegal moves', () => {
  assert.throws(() => parseSgf('(;C[broken'), error => error instanceof SgfError && !(error instanceof SgfReplayError));
  const document = parseSgf('(;SZ[9];B[aa];W[aa])');
  assert.throws(() => replaySgf(document), SgfReplayError);
  assert.deepEqual(parseSgf(document.toBytes()).nodes, document.nodes);
});

test('adds and edits comments on different variations without changing other properties', () => {
  const source = '(;SZ[9]PB[Black];B[aa](;W[bb]XX[one][two])(;W[cc]C[Old]LB[cc:A]))';
  const document = parseSgf(new TextEncoder().encode(source));
  const changed = document.withComment(2, 'Add ] and \\ here\nNext line').withComment(3, 'New');
  const reopened = parseSgf(changed.toBytes());
  assert.deepEqual(reopened.nodes, parseSgf(String.raw`(;SZ[9]PB[Black];B[aa](;W[bb]XX[one][two]C[Add \] and \\ here
Next line])(;W[cc]C[New]LB[cc:A]))`).nodes);
  const game = replaySgf(reopened);
  assert.equal(game.goTo(2).comment, 'Add ] and \\ here\nNext line');
  assert.equal(game.goTo(3).comment, 'New');
  assert.equal(replaySgf(document).goTo(3).comment, 'Old');
  assert.equal(document.withComment(3, 'Old'), document);
  assert.throws(() => document.withComment(99, 'Unknown'), RangeError);
});

test('reports a malformed or illegal record with useful context', () => {
  for (const source of ['(;SZ[9];B[aa];W[aa])', '(;SZ[9]C[missing)', '(;SZ[11])', '(;SZ[9](;B[aa]);B[ba])', '(;SZ[9])(;SZ[9])']) {
    assert.throws(() => importSgf(source), SgfError);
  }
});
