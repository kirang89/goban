import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createSession, nextLabel } from '../src/session.mjs';

const at = (x, y) => ({ x, y });
const play = (session, x, y) => session.apply({ type: 'play', at: at(x, y) });

test('plays by the rules and reports why a move is rejected without changing anything', () => {
  const session = createSession(9);
  assert.equal(play(session, 4, 4).ok, true);
  const occupied = play(session, 4, 4);
  assert.deepEqual([occupied.ok, occupied.error], [false, 'occupied']);
  assert.equal(occupied.state.moveNumber, 1);
  assert.equal(session.apply({ type: 'play', at: at(9, 0) }).error, 'out-of-bounds');
  assert.equal(session.apply({ type: 'play', at: at(1.5, 0) }).error, 'out-of-bounds');
  assert.equal(session.apply({ type: 'fly' }).error, 'unknown-action');
  assert.equal(session.snapshot().moveNumber, 1);
});

test('captures, passes, and records every move in the SGF document', () => {
  const session = createSession(9);
  for (const [x, y] of [[1, 0], [0, 0], [0, 1]]) play(session, x, y);
  const state = session.snapshot();
  assert.equal(state.captures.black, 1);
  assert.equal(state.stones.some(s => s.x === 0 && s.y === 0), false);
  session.apply({ type: 'pass' });
  const sgf = session.apply({ type: 'saveSgf' }).sgf;
  assert.match(sgf, /;B\[ba\];W\[aa\];B\[ab\];W\[\]/);
});

test('navigates, and playing from an earlier move starts a variation', () => {
  const session = createSession(9);
  play(session, 2, 2); play(session, 6, 6);
  assert.equal(session.apply({ type: 'previous' }).state.moveNumber, 1);
  play(session, 6, 2);
  const state = session.snapshot();
  assert.equal(state.tree.length, 4);
  assert.deepEqual(state.tree.filter(node => node.parentId === 1).map(node => node.id), [2, 3]);
  assert.equal(session.apply({ type: 'goTo', node: 2 }).state.lastMove.point.y, 6);
  assert.equal(session.apply({ type: 'goTo', node: 99 }).error, 'unknown-node');
  // Replaying an existing continuation moves to it instead of copying it.
  session.apply({ type: 'goTo', node: 1 });
  play(session, 6, 6);
  assert.equal(session.snapshot().tree.length, 4);
  assert.equal(session.snapshot().node.id, 2);
  assert.equal(session.apply({ type: 'next' }).ok, true);
});

test('marks, labels, and unmark keep one mark per point and save into the SGF', () => {
  const session = createSession(9);
  play(session, 3, 3);
  session.apply({ type: 'mark', at: at(3, 3), kind: 'triangle' });
  session.apply({ type: 'mark', at: at(3, 3), kind: 'circle' });
  session.apply({ type: 'label', at: at(5, 5), text: ' A ' });
  assert.deepEqual(session.snapshot().node.marks, [
    { at: at(3, 3), kind: 'circle' }, { at: at(5, 5), kind: 'label', text: 'A' },
  ]);
  session.apply({ type: 'unmark', at: at(3, 3) });
  assert.deepEqual(session.snapshot().node.marks.map(mark => mark.kind), ['label']);
  assert.equal(session.apply({ type: 'mark', at: at(1, 1), kind: 'star' }).error, 'invalid-mark');
  assert.equal(session.apply({ type: 'label', at: at(1, 1), text: '  ' }).error, 'invalid-label');
  assert.match(session.apply({ type: 'saveSgf' }).sgf, /;B\[dd\]LB\[ff:A\]/);
  // Marks belong to the move they were placed on.
  session.apply({ type: 'previous' });
  assert.deepEqual(session.snapshot().node.marks, []);
});

test('comments are saved on the current move and survive navigation', () => {
  const session = createSession(9);
  play(session, 3, 3);
  session.apply({ type: 'comment', text: 'Strong [shape]' });
  session.apply({ type: 'previous' });
  assert.equal(session.snapshot().node.comment, null);
  session.apply({ type: 'next' });
  assert.equal(session.snapshot().node.comment, 'Strong [shape]');
  assert.match(session.apply({ type: 'saveSgf' }).sgf, /C\[Strong \[shape\\\]\]/);
});

test('loads SGF records, rejects bad ones without losing the game, and saves untouched files byte for byte', () => {
  const session = createSession(19);
  play(session, 3, 3);
  for (const name of ['capture', 'handicap', 'marked-variation']) {
    const bytes = new Uint8Array(readFileSync(new URL(`../examples/sgf/${name}.sgf`, import.meta.url)));
    const result = session.apply({ type: 'loadSgf', text: bytes });
    assert.equal(result.ok, true, name);
    assert.equal(result.state.node.id, 0);
    assert.deepEqual(session.toBytes(), bytes, `${name} saves byte for byte`);
  }
  const before = session.snapshot();
  const broken = session.apply({ type: 'loadSgf', text: '(;GM[1]SZ[9];B[zz' });
  assert.deepEqual([broken.ok, broken.error], [false, 'invalid-sgf']);
  assert.deepEqual(session.snapshot(), before);
  assert.equal(session.apply({ type: 'loadSgf', text: '(;GM[1]SZ[9];B[aa];W[aa])' }).error, 'unreplayable-sgf');
});

test('a new game clears the board at the chosen size', () => {
  const session = createSession(19);
  play(session, 3, 3);
  const state = session.apply({ type: 'newGame', size: 9 }).state;
  assert.deepEqual([state.size, state.stones.length, state.tree.length], [9, 0, 1]);
  assert.equal(session.apply({ type: 'newGame', size: 15 }).error, 'invalid-size');
});

test('snapshots are frozen', () => {
  const state = createSession(9).snapshot();
  assert.equal(Object.isFrozen(state), true);
  assert.equal(Object.isFrozen(state.node), true);
  assert.equal(Object.isFrozen(state.tree), true);
});

test('labels count A to Z, then on in numbers', () => {
  assert.equal(nextLabel([]), 'A');
  assert.equal(nextLabel([{ at: at(0, 0), kind: 'label', text: 'A' }, { at: at(1, 0), kind: 'circle' }]), 'B');
  const all = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((text, x) => ({ at: at(x % 19, 0), kind: 'label', text }));
  assert.equal(nextLabel(all), '1');
});

test('undo and redo reverse record edits and show the edited move', () => {
  const session = createSession(9);
  play(session, 2, 2); play(session, 6, 6);
  // Undoing a new move removes it and shows where it was played from.
  let state = session.apply({ type: 'undo' }).state;
  assert.deepEqual([state.tree.length, state.node.id, state.moveNumber], [2, 1, 1]);
  // Redo brings it back and shows it.
  state = session.apply({ type: 'redo' }).state;
  assert.deepEqual([state.tree.length, state.node.id], [3, 2]);
  // Marks and comments undo too, one edit at a time.
  session.apply({ type: 'mark', at: at(6, 6), kind: 'circle' });
  session.apply({ type: 'comment', text: 'Hm' });
  assert.equal(session.apply({ type: 'undo' }).state.node.comment, null);
  assert.deepEqual(session.apply({ type: 'undo' }).state.node.marks, []);
  assert.equal(session.apply({ type: 'redo' }).state.node.marks.length, 1);
});

test('navigation is not an edit, and a new edit clears redo', () => {
  const session = createSession(9);
  play(session, 2, 2); play(session, 6, 6);
  session.apply({ type: 'previous' });
  // Undo reverses the last edit (the move to G3), not the step back.
  const state = session.apply({ type: 'undo' }).state;
  assert.deepEqual([state.tree.length, state.node.id], [2, 1]);
  assert.equal(session.canRedo, true);
  play(session, 4, 4);
  assert.equal(session.canRedo, false);
  assert.equal(session.apply({ type: 'redo' }).error, 'unknown-action');
  // Replaying an existing continuation and saving an unchanged comment are not edits.
  session.apply({ type: 'previous' });
  const before = session.snapshot().tree.length;
  play(session, 4, 4);
  session.apply({ type: 'comment', text: '' });
  assert.equal(session.snapshot().tree.length, before);
  assert.equal(session.apply({ type: 'undo' }).state.tree.length, before - 1);
});

test('a new game or an opened file starts a fresh history, which keeps 200 edits', () => {
  const session = createSession(9);
  play(session, 2, 2);
  session.apply({ type: 'newGame' });
  assert.equal(session.canUndo, false);
  play(session, 2, 2);
  session.apply({ type: 'loadSgf', text: '(;GM[1]SZ[9])' });
  assert.equal(session.canUndo, false);
  for (let i = 0; i < 205; i++) session.apply({ type: 'comment', text: String(i) });
  let undone = 0;
  while (session.canUndo) { session.apply({ type: 'undo' }); undone++; }
  assert.equal(undone, 200);
  assert.equal(session.snapshot().node.comment, '4');
  assert.equal(session.apply({ type: 'undo' }).error, 'unknown-action');
});
