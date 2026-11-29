import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  acceptScore, apply, clearMark, goToMove, labelPoint, markGroup, markPoint, newGame, nextMove, openSgf, pass, play,
  previousMove, resign, resumePlay, saveSgf, setComment, setMode,
} from '../src/game.mjs';
import { key, score as count } from '../src/scoring.mjs';

const at = (x, y) => ({ x, y });
/** The game from an ok result; fails the test with the reason otherwise. */
const must = result => {
  assert.equal(result.ok, true, result.error?.message);
  return result.game;
};
/** Plays a list of [x, y] points (null passes), each of which must be legal. */
const moves = (game, points) => points.reduce((g, p) => must(p ? play(g, at(...p)) : pass(g)), game);
const review = size => newGame({ size, mode: 'review' });
const errorOf = result => {
  assert.equal(result.ok, false, 'expected a refusal');
  return result.error;
};
const idAt = (game, index) => game.moves[index].id;
const toEnd = game => must(goToMove(game, game.moves.at(-1).id));

// ---- Ported from the session tests -----------------------------------------------------------

test('plays by the rules and reports why a move is refused without changing anything', () => {
  const start = newGame({ size: 9 });
  const one = must(play(start, at(4, 4)));
  const occupied = play(one, at(4, 4));
  assert.deepEqual(occupied, { ok: false, error: { code: 'occupied', point: at(4, 4), message: 'That point already has a stone.' } });
  assert.equal(one.moveNumber, 1);
  assert.equal(start.moveNumber, 0);
  assert.deepEqual(errorOf(play(one, at(9, 0))), { code: 'off-board', point: at(9, 0), message: 'That point is off the board.' });
  assert.equal(errorOf(play(one, at(-1, 3))).code, 'off-board');
  assert.throws(() => play(one, at(1.5, 0)), TypeError);
  assert.equal(errorOf(apply(one, { type: 'fly' })).code, 'invalid-action');
});

test('captures, passes, and records every move in the SGF document', () => {
  const game = moves(newGame({ size: 9 }), [[1, 0], [0, 0], [0, 1]]);
  assert.equal(game.prisoners.black, 1);
  assert.equal(game.stones.some(s => s.x === 0 && s.y === 0), false);
  assert.match(saveSgf(must(pass(game))), /;B\[ba\];W\[aa\];B\[ab\];W\[\]/);
});

test('navigates, and in review playing from an earlier move starts a variation', () => {
  const two = moves(review(9), [[2, 2], [6, 6]]);
  const back = must(previousMove(two));
  assert.equal(back.moveNumber, 1);
  const branched = must(play(back, at(6, 2)));
  assert.equal(branched.moves.length, 4);
  const first = idAt(branched, 1);
  assert.deepEqual(branched.moves.filter(m => m.parentId === first).map(m => m.id), [idAt(branched, 2), idAt(branched, 3)]);
  assert.equal(must(goToMove(branched, idAt(branched, 2))).lastMove.point.y, 6);
  assert.deepEqual(errorOf(goToMove(branched, 'nowhere')), { code: 'unknown-move', move: 'nowhere', message: 'That move isn’t in this game.' });
  // Replaying an existing continuation moves to it instead of copying it.
  const again = must(play(must(goToMove(branched, first)), at(6, 6)));
  assert.equal(again.moves.length, 4);
  assert.equal(again.current.id, idAt(branched, 2));
  assert.equal(must(nextMove(must(previousMove(again)))).current.id, again.current.id);
});

test('marks, labels, and clearMark keep one mark per point and save into the SGF', () => {
  let game = moves(review(9), [[3, 3]]);
  game = must(markPoint(game, at(3, 3), 'triangle'));
  game = must(markPoint(game, at(3, 3), 'circle'));
  game = must(labelPoint(game, at(5, 5), ' A '));
  assert.deepEqual(game.current.marks, [{ at: at(3, 3), kind: 'circle' }, { at: at(5, 5), kind: 'label', text: 'A' }]);
  const cleared = must(clearMark(game, at(3, 3)));
  assert.deepEqual(cleared.current.marks.map(mark => mark.kind), ['label']);
  assert.throws(() => markPoint(game, at(1, 1), 'star'), TypeError);
  assert.throws(() => labelPoint(game, at(1, 1), '  '), TypeError);
  assert.match(saveSgf(cleared), /;B\[dd\]LB\[ff:A\]/);
  // Marks belong to the move they were placed on.
  assert.deepEqual(must(previousMove(cleared)).current.marks, []);
});

test('comments are saved on the current move and survive navigation', () => {
  const game = must(setComment(moves(review(9), [[3, 3]]), 'Strong [shape]'));
  const back = must(previousMove(game));
  assert.equal(back.current.comment, null);
  assert.equal(must(nextMove(back)).current.comment, 'Strong [shape]');
  assert.match(saveSgf(game), /C\[Strong \[shape\\\]\]/);
});

test('opens SGF records, refuses bad ones with details, and saves untouched files byte for byte', () => {
  for (const name of ['capture', 'handicap', 'marked-variation']) {
    const bytes = new Uint8Array(readFileSync(new URL(`../examples/sgf/${name}.sgf`, import.meta.url)));
    const game = must(openSgf(bytes));
    assert.equal(game.current.parentId, null, `${name} opens at the start`);
    assert.deepEqual(new TextEncoder().encode(saveSgf(game)), bytes, `${name} saves byte for byte`);
  }
  const broken = errorOf(openSgf('(;GM[1]SZ[9];B[zz'));
  assert.equal(broken.code, 'invalid-sgf');
  assert.equal(typeof broken.at, 'number');
  assert.ok(broken.at > 0);
  const unplayable = errorOf(openSgf('(;GM[1]SZ[9];B[aa];W[aa])'));
  assert.deepEqual([unplayable.code, unplayable.move], ['unplayable-sgf', 2]);
});

test('an untouched UTF-8 file with a byte-order mark saves with it', () => {
  const text = '(;FF[4]GM[1]CA[UTF-8]SZ[9]C[Fuseki — 布石];B[ee])';
  const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(text)]);
  const game = must(openSgf(bytes));
  assert.deepEqual(new TextEncoder().encode(saveSgf(game)), bytes);
  // Edited, it's written as UTF-8 text again.
  assert.match(saveSgf(must(setComment(game, 'x'))), /C\[x\]/);
});

const ascii = text => [...new TextEncoder().encode(text)];

test('a file in another encoding saves as UTF-8 text that says so, and reopens the same', () => {
  // 黑棋 in GBK, declared as GBK.
  const gbk = new Uint8Array([...ascii('(;FF[4]CA[GBK]SZ[9]C['), 0xba, 0xda, 0xc6, 0xe5, ...ascii('];B[ee])')]);
  // René in Latin-1, wrongly declared as UTF-8.
  const mislabelled = new Uint8Array([...ascii('(;FF[4]CA[UTF-8]SZ[9]PB[Ren'), 0xe9, ...ascii('];B[ee])')]);
  for (const [bytes, expected] of [[gbk, '(;FF[4]CA[UTF-8]SZ[9]C[黑棋];B[ee])'], [mislabelled, '(;FF[4]CA[UTF-8]SZ[9]PB[René];B[ee])']]) {
    const saved = saveSgf(must(openSgf(bytes)));
    assert.equal(saved, expected);
    // The board writes the text as UTF-8; reopened, it reads the same.
    assert.equal(saveSgf(must(openSgf(new TextEncoder().encode(saved)))), expected);
  }
});

test('a new game has an empty board at the chosen size', () => {
  const game = newGame({ size: 9 });
  assert.deepEqual([game.size, game.stones.length, game.moves.length], [9, 0, 1]);
  assert.throws(() => newGame({ size: 15 }), RangeError);
});

test('games, their fields and results are frozen', () => {
  const game = newGame({ size: 9 });
  for (const value of [game, game.current, game.moves, game.prisoners, game.current.marks]) { assert.equal(Object.isFrozen(value), true); }
  const result = play(game, at(0, 0));
  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(errorOf(play(result.game, at(0, 0)))), true);
  assert.throws(() => { 'use strict'; game.size = 13; }, TypeError);
});

// Black walls column E and White column F on a 9×9 board, by alternating moves.
const split = game => moves(game, Array.from({ length: 9 }, (_, y) => [[4, y], [5, y]]).flat());

test('two passes start scoring; moves wait until play resumes', () => {
  const walls = split(review(9));
  const once = must(pass(walls));
  assert.equal(once.phase, 'playing');
  const scoring = must(pass(once));
  assert.equal(scoring.phase, 'scoring');
  assert.deepEqual([scoring.score.black, scoring.score.white, scoring.score.result], [36, 33.5, 'B+2.5']);
  assert.equal(errorOf(play(scoring, at(0, 0))).code, 'scoring');
  assert.equal(errorOf(pass(scoring)).code, 'scoring');
  const resumed = must(resumePlay(scoring));
  assert.equal(resumed.phase, 'playing');
  const played = must(play(resumed, at(0, 0)));
  assert.equal(errorOf(resumePlay(played)).code, 'not-scoring');
});

test('in either mode, resuming keeps both passes and play goes on after them', () => {
  for (const mode of ['play', 'review']) {
    const scoring = moves(split(newGame({ size: 9, mode })), [null, null]);
    assert.equal(scoring.phase, 'scoring');
    const resumed = must(resumePlay(scoring));
    assert.deepEqual([resumed.phase, resumed.current.id, resumed.toPlay], ['playing', scoring.current.id, 'black'], mode);
    const played = must(play(resumed, at(0, 0)));
    assert.equal(played.moveNumber, scoring.moveNumber + 1, mode);
    assert.equal(played.current.parentId, scoring.current.id, mode);
    assert.match(saveSgf(played), /;B\[\];W\[\];B\[aa\]\)$/, mode);
  }
});

test('markGroup sets a whole group’s status, and the count follows', () => {
  // Black invades White's area at H2, and White invades Black's at B8.
  const scoring = moves(split(newGame({ size: 9 })), [[7, 7], [1, 1], null, null]);
  assert.equal(scoring.phase, 'scoring');
  // With both invaders alive, both areas touch both colours: nobody has territory.
  assert.deepEqual([scoring.score.territory.black.length, scoring.score.territory.white.length], [0, 0]);
  assert.equal(scoring.score.groups.every(group => group.status === 'alive'), true);
  // White's invader dead gives Black the whole area back, plus a prisoner.
  const dead = must(markGroup(scoring, at(1, 1), 'dead'));
  assert.deepEqual(dead.score.groups.filter(g => g.status === 'dead').map(g => g.stones), [[at(1, 1)]]);
  assert.deepEqual([dead.score.territory.black.length, dead.score.black], [36, 37]);
  const alive = must(markGroup(dead, at(1, 1), 'alive'));
  assert.deepEqual([alive.score.territory.black.length, alive.score.black], [0, 0]);
  // The same status again changes nothing.
  assert.equal(must(markGroup(dead, at(1, 1), 'dead')), dead);
  assert.deepEqual(errorOf(markGroup(scoring, at(0, 0), 'dead')), { code: 'not-a-group', point: at(0, 0), message: 'There are no stones there.' });
  assert.equal(errorOf(markGroup(scoring, at(9, 0), 'dead')).code, 'off-board');
  assert.throws(() => markGroup(scoring, at(1, 1), 'neutral'), TypeError);
  assert.equal(errorOf(markGroup(must(previousMove(must(setMode(scoring, 'review')))), at(1, 1), 'dead')).code, 'not-scoring');
});

test('seki: under Japanese rules the empty areas a seki group touches count for nobody; under Chinese nothing changes', () => {
  for (const rules of ['japanese', 'chinese']) {
    const scoring = moves(split(newGame({ size: 9, rules })), [null, null]);
    const seki = must(markGroup(scoring, at(5, 0), 'seki'));
    const wall = seki.score.groups.find(group => group.color === 'white');
    assert.deepEqual([wall.status, wall.stones.length], ['seki', 9]);
    if (rules === 'japanese') {
      // White's 27 points of area become dame; Black's area is untouched.
      assert.deepEqual([seki.score.territory.white.length, seki.score.dame.length, seki.score.white], [0, 27, 6.5]);
      assert.deepEqual([seki.score.territory.black.length, seki.score.black], [36, 36]);
    } else {
      assert.deepEqual([seki.score.black, seki.score.white], [scoring.score.black, scoring.score.white]);
      assert.deepEqual(seki.score.territory, scoring.score.territory);
    }
    // A seki group is never taken off as dead: no prisoners change.
    assert.equal(seki.score.black, rules === 'japanese' ? 36 : scoring.score.black);
  }
});

test('seki eyes: markGroup counts the same as marking the eyes neutral by hand', () => {
  // A seki with an eye each in the top corner: A9 is Black's eye, E9 White's.
  const rows = ['.X.O.OX..', 'XXXOOOX..', 'OOOXXXX..', ...Array(6).fill('..OX.....')];
  const game = fromPicture(rows, { after: ';B[];W[]' });
  for (const rules of ['japanese', 'chinese']) {
    const scoring = toEnd(rules === 'chinese' ? fromPicture(rows, { rules: 'Chinese', km: 7.5, after: ';B[];W[]' }) : game);
    const seki = [at(1, 0), at(3, 0)].reduce((g, p) => must(markGroup(g, p, 'seki')), scoring);
    const state = { size: 9, stones: scoring.stones, captures: scoring.prisoners };
    const neutral = rules === 'japanese' ? new Set([key(0, 0), key(4, 0)]) : new Set();
    const expected = count(state, { rules, komi: scoring.komi, dead: new Set(), neutral });
    assert.deepEqual([seki.score.black, seki.score.white, seki.score.dame.length], [expected.black, expected.white, expected.neutral.length], rules);
  }
});

test('accepting the score ends the game and records it in the SGF', () => {
  const scoring = moves(split(newGame({ size: 9 })), [null, null]);
  const over = must(acceptScore(scoring));
  assert.deepEqual([over.phase, over.score.result], ['over', 'B+2.5']);
  const sgf = saveSgf(over);
  for (const property of [/RE\[B\+2\.5\]/, /KM\[6\.5\]/, /RU\[Japanese\]/, /TB\[aa\]/, /TW\[ga\]/]) { assert.match(sgf, property); }
  assert.equal(errorOf(play(over, at(0, 0))).code, 'game-over');
  assert.equal(errorOf(acceptScore(over)).code, 'not-scoring');
  // Resuming takes the result back and returns to scoring.
  const resumed = must(resumePlay(over));
  assert.equal(resumed.phase, 'scoring');
  assert.doesNotMatch(saveSgf(resumed), /RE\[|TB\[/);
});

test('accepting the score records the game’s own rules', () => {
  const scoring = moves(split(newGame({ size: 9, rules: 'chinese' })), [null, null]);
  const sgf = saveSgf(must(acceptScore(scoring)));
  assert.match(sgf, /RU\[Chinese\]/);
  assert.doesNotMatch(sgf, /RU\[Japanese\]/);
});

test('a game ends only at the latest move of its main line, in review mode too', () => {
  const scored = must(acceptScore(moves(split(review(9)), [null, null])));
  // Back before the passes, a variation can't end the game: the file has one result, at the end
  // of its main line.
  const earlier = must(previousMove(must(previousMove(scored))));
  const variation = must(play(earlier, at(0, 0)));
  assert.equal(errorOf(resign(variation)).code, 'not-at-latest-move');
  const passed = moves(variation, [null, null]);
  assert.equal(passed.phase, 'scoring');
  assert.equal(errorOf(acceptScore(passed)).code, 'not-at-latest-move');
  assert.match(saveSgf(passed), /TB\[aa\]/);
});

test('a live game doesn\u2019t go on past a result recorded in review mode', () => {
  // Found by the TLA+ model (tla/Game.tla, LiveGameStopsAtResult): resigning at an earlier move in
  // review mode, then playing on from the latest move in play mode.
  const back = must(previousMove(moves(review(9), [[0, 0]])));
  assert.equal(errorOf(resign(back)).code, 'not-at-latest-move');
  const resigned = must(resign(must(nextMove(back))));
  const live = must(setMode(resigned, 'play'));
  assert.equal(live.phase, 'over');
  assert.equal(errorOf(play(live, at(1, 1))).code, 'game-over');
});

test('a result saved and opened again is at the same move', () => {
  for (const ended of [
    must(resign(moves(review(9), [[2, 2], [6, 6]]))),
    must(acceptScore(moves(split(review(9)), [null, null]))),
  ]) {
    const opened = toEnd(must(openSgf(saveSgf(ended))));
    assert.equal(opened.current.children.length, 0);
    assert.equal(opened.moveNumber, ended.moveNumber);
    assert.deepEqual([opened.phase, opened.score.result], ['over', ended.score.result]);
  }
});

test('the player to move resigns, and resuming takes it back', () => {
  const resigned = must(resign(moves(newGame({ size: 9 }), [[2, 2]])));
  assert.deepEqual([resigned.phase, resigned.score.result, resigned.score.black, resigned.score.groups], ['over', 'B+R', null, []]);
  assert.match(saveSgf(resigned), /RE\[B\+R\]/);
  assert.equal(errorOf(resign(resigned)).code, 'game-over');
  const resumed = must(resumePlay(resigned));
  assert.equal(resumed.phase, 'playing');
  assert.equal(play(resumed, at(6, 6)).ok, true);
});

test('rules and komi come from newGame or the file, with each ruleset’s default komi', () => {
  assert.deepEqual([newGame().rules, newGame().komi], ['japanese', 6.5]);
  const chinese = newGame({ rules: 'chinese' });
  assert.deepEqual([chinese.rules, chinese.komi], ['chinese', 7.5]);
  const low = newGame({ size: 9, rules: 'chinese', komi: 0.5 });
  assert.deepEqual([low.rules, low.komi], ['chinese', 0.5]);
  assert.match(saveSgf(low), /KM\[0\.5\]RU\[Chinese\]/);
  assert.throws(() => newGame({ komi: 6.3 }), RangeError);
  assert.throws(() => newGame({ rules: 'ing' }), TypeError);
  const aga = must(openSgf('(;GM[1]SZ[9]KM[5.5]RU[AGA])'));
  assert.deepEqual([aga.rules, aga.komi], ['chinese', 5.5]);
  const bare = must(openSgf('(;GM[1]SZ[9])'));
  assert.deepEqual([bare.rules, bare.komi], ['japanese', 6.5]);
});

// A file from a picture (X black, O white, row 9 at the top), plus moves after the setup.
function fromPicture(rows, { km = 6.5, rules = 'Japanese', after = '' } = {}) {
  const L = 'abcdefghi';
  const points = c => rows.flatMap((row, y) => [...row].flatMap((v, x) => (v === c ? [`[${L[x]}${L[y]}]`] : []))).join('');
  return must(openSgf(`(;FF[4]SZ[9]KM[${km}]RU[${rules}]AB${points('X')}AW${points('O')}${after})`));
}
const halves = Array(9).fill('....XO...');

test('a ko fight: the retake waits, the capture is a prisoner, and two passes score it', () => {
  // Black's F8 stone sits in White's area with E8 as the ko point.
  const game = fromPicture(['....XO...', '...X.XO..', ...halves.slice(2)], { after: 'PL[W]' });
  const taken = must(play(game, at(4, 1)));
  assert.equal(taken.prisoners.white, 1);
  assert.deepEqual(errorOf(play(taken, at(5, 1))), { code: 'ko', point: at(5, 1), message: 'Ko: that recapture has to wait a move.' });
  const scoring = moves(taken, [null, null]);
  assert.deepEqual([scoring.phase, scoring.score.black, scoring.score.white, scoring.score.result], ['scoring', 35, 34.5, 'B+0.5']);
});

test('jigo: a drawn count is accepted as RE[0]', () => {
  // Played, not opened: a file is a finished record, whose count can't be accepted.
  const scoring = moves(split(newGame({ size: 9, komi: 9 })), [null, null]);
  assert.equal(scoring.score.result, '0');
  const over = must(acceptScore(scoring));
  assert.equal(over.phase, 'over');
  assert.match(saveSgf(over), /RE\[0\]/);
});

test('scoring statuses stay with their move through navigation, resuming and passing again', () => {
  const scoring = toEnd(fromPicture(halves.map((row, y) => (y === 6 ? '.OOOXO...' : row)), { after: ';B[];W[]' }));
  const end = scoring.current.id;
  const marked = must(markGroup(scoring, at(2, 6), 'dead'));
  assert.equal(marked.score.result, 'B+5.5');
  const back = must(previousMove(marked));
  assert.deepEqual([back.phase, back.score], ['playing', null]);
  assert.equal(errorOf(markGroup(back, at(2, 6), 'dead')).code, 'not-scoring');
  const returned = must(goToMove(back, end));
  assert.equal(returned.score.groups.find(g => g.status === 'dead').stones.length, 3);
  // Resuming plays on after the passes; two more passes score a new move, where every group starts alive.
  const resumed = must(resumePlay(returned));
  assert.deepEqual([resumed.current.id, resumed.toPlay], [end, 'black']);
  const once = must(pass(resumed));
  assert.equal(once.phase, 'playing', 'one pass after resuming started scoring again');
  const again = must(pass(once));
  assert.equal(again.phase, 'scoring');
  assert.notEqual(again.current.id, end);
  assert.ok(again.score.groups.every(g => g.status === 'alive'));
});

test('handicap: under Chinese rules White gets a point for each handicap stone', () => {
  const chinese = toEnd(fromPicture(halves, { km: 0.5, rules: 'Chinese', after: 'HA[3];W[];B[];W[]' }));
  // Black 9 stones + 36, White 9 stones + 27 + 0.5 komi + 3 handicap.
  assert.deepEqual([chinese.score.black, chinese.score.white], [45, 39.5]);
  const japanese = toEnd(fromPicture(halves, { km: 0.5, after: 'HA[3];W[];B[];W[]' }));
  assert.equal(japanese.score.white, 27.5);
});

test('an opened file’s result ends the game at its last move; earlier moves stay open', () => {
  const game = must(openSgf('(;FF[4]SZ[9]RE[W+R];B[ee];W[cc](;B[gg])(;B[dd]))'));
  assert.equal(game.phase, 'playing');
  const end = must(goToMove(game, idAt(game, 3)));
  assert.deepEqual([end.phase, end.score.result, end.score.black], ['over', 'W+R', null]);
  assert.equal(errorOf(play(end, at(0, 0))).code, 'game-over');
  // A variation from an earlier move can be played without touching the result.
  const variation = must(play(must(goToMove(game, idAt(game, 2))), at(1, 1)));
  assert.match(saveSgf(variation), /RE\[W\+R\]/);
  // The side branch isn't where the game ended.
  assert.equal(must(goToMove(game, idAt(game, 4))).phase, 'playing');
});

const statuses = s => s.groups.map(g => `${g.color}:${g.status}:${g.stones.length}`).sort();

test('a scored game saves and reopens with the same count, dead groups, and seki areas', () => {
  // Played, not opened: halves, and White at B3, C3 and D3 while Black passes, then two passes.
  const scoring = moves(split(newGame({ size: 9 })), [null, [1, 6], null, [2, 6], null, [3, 6], null, null]);
  const marked = must(markGroup(must(markGroup(scoring, at(2, 6), 'dead')), at(5, 0), 'seki'));
  const over = must(acceptScore(marked));
  const before = over.score;
  const after = toEnd(must(openSgf(saveSgf(over)))).score;
  assert.deepEqual([after.result, after.black, after.white, after.dame.length, statuses(after)],
    [before.result, before.black, before.white, 27, statuses(before)]);
  assert.equal(after.groups.filter(g => g.status === 'dead').flatMap(g => g.stones).length, 3);
  // Resuming takes the result and its territory out of the record; an opened file keeps them.
  const resumed = must(resumePlay(over));
  assert.equal(resumed.phase, 'scoring');
  assert.doesNotMatch(saveSgf(resumed), /RE\[|TB\[|TW\[/);
  assert.equal(errorOf(resumePlay(toEnd(must(openSgf(saveSgf(over)))))).code, 'finished-record');
});

test('compressed TB and TW point lists are read, and a file’s own result text stands', () => {
  const text = saveSgf(fromPicture(halves, { after: ';B[];W[]TB[aa:di]TW[ga:ii]' })).replace('(;FF[4]', '(;FF[4]RE[B+3]');
  const { score } = toEnd(must(openSgf(text)));
  assert.deepEqual([score.result, score.black, score.territory.black.length, score.territory.white.length], ['B+3', 36, 36, 27]);
});

// ---- New: immutability, mode, move IDs, apply, errors, JSON ------------------------------------

const snapshot = game => JSON.stringify(game);

test('no function changes the game it is given', () => {
  let game = review(9);
  const steps = [
    g => play(g, at(2, 2)), g => play(g, at(6, 6)), g => markPoint(g, at(2, 2), 'circle'), g => labelPoint(g, at(3, 3), 'A'),
    g => clearMark(g, at(2, 2)), g => setComment(g, 'note'), g => previousMove(g), g => nextMove(g), g => pass(g), g => pass(g),
    g => markGroup(g, at(2, 2), 'dead'), g => markGroup(g, at(6, 6), 'seki'), g => acceptScore(g), g => resumePlay(g),
    g => resumePlay(g), g => resign(g), g => resumePlay(g), g => goToMove(g, g.moves[0].id), g => setMode(g, 'play'),
    g => apply(g, { type: 'nextMove' }),
  ];
  for (const step of steps) {
    const before = snapshot(game);
    const result = step(game);
    assert.equal(snapshot(game), before);
    if (result.ok) { game = result.game; }
  }
  assert.equal(game.mode, 'play');
});

test('a new game starts in play mode, and an opened file is a finished record in review mode', () => {
  assert.equal(newGame().mode, 'play');
  assert.equal(newGame({ mode: 'review' }).mode, 'review');
  const opened = must(openSgf('(;GM[1]SZ[9];B[ee];W[cc])'));
  assert.deepEqual([opened.mode, opened.moveNumber], ['review', 0]);
  // Never played on: play mode is refused, with or without a result, and openSgf has no mode.
  for (const text of ['(;GM[1]SZ[9];B[ee];W[cc])', '(;GM[1]SZ[9]RE[B+R];B[ee])', '(;GM[1]SZ[9];B[aa];W[];B[];W[])']) {
    const game = must(openSgf(text));
    assert.deepEqual(errorOf(setMode(toEnd(game), 'play')), { code: 'finished-record', message: 'This game was opened from a file: it\u2019s a finished record, so it stays in review mode and its result stays as it is.' });
  }
  assert.throws(() => openSgf('(;GM[1]SZ[9])', { mode: 'play' }), TypeError);
  // The openSgf action is the same: a finished record, whatever else it carries.
  const viaApply = must(apply(newGame(), { type: 'openSgf', text: '(;GM[1]SZ[9];B[ee])', mode: 'play' }));
  assert.deepEqual([viaApply.mode, errorOf(setMode(viaApply, 'play')).code], ['review', 'finished-record']);
  // Review works as for any review game: variations, from the end too, and on from them.
  assert.equal(must(play(toEnd(opened), at(0, 0))).moveNumber, 3);
  assert.throws(() => newGame({ mode: 'edit' }), TypeError);
  assert.throws(() => setMode(opened, 'edit'), TypeError);
  assert.equal(must(setMode(opened, 'review')), opened);
});

test('review-only functions are refused in play mode', () => {
  const game = moves(newGame({ size: 9 }), [[2, 2]]);
  for (const result of [markPoint(game, at(2, 2), 'circle'), labelPoint(game, at(2, 2), 'A'), clearMark(game, at(2, 2)), setComment(game, 'x')]) {
    assert.deepEqual(errorOf(result), { code: 'not-in-review', message: 'Marks and comments are for review mode.' });
  }
});

test('play mode is a live game: moves only at the latest move; review mode branches instead', () => {
  const live = moves(newGame({ size: 9 }), [[2, 2], [6, 6]]);
  const back = must(previousMove(live));
  for (const result of [play(back, at(4, 4)), pass(back), resign(back)]) { assert.equal(errorOf(result).code, 'not-at-latest-move'); }
  // Navigation is still allowed, and the latest move plays on.
  assert.equal(must(play(must(nextMove(back)), at(4, 4))).moveNumber, 3);
  const branched = must(play(must(setMode(back, 'review')), at(4, 4)));
  assert.deepEqual([branched.moves.length, branched.current.parentId], [4, back.current.id]);
});

test('back to play mode is back to the live game: the latest move, with review variations kept', () => {
  const live = moves(newGame({ size: 9 }), [[2, 2], [6, 6], [2, 6], [6, 2]]);
  const reviewed = must(previousMove(must(previousMove(must(setMode(live, 'review'))))));
  assert.equal(reviewed.moveNumber, 2);
  const branched = must(play(reviewed, at(4, 4)));
  const back = must(setMode(branched, 'play'));
  assert.deepEqual([back.mode, back.current.id, back.moves.length], ['play', live.current.id, branched.moves.length]);
  assert.equal(must(play(back, at(0, 0))).moveNumber, 5);
  // Going to review stays where the game is.
  assert.equal(must(setMode(reviewed, 'review')), reviewed);
  assert.equal(must(setMode(must(previousMove(live)), 'review')).moveNumber, 3);
});

test('review never changes a live game: its latest move is play mode\u2019s', () => {
  const live = moves(newGame({ size: 9 }), [[2, 2], [6, 6]]);
  const reviewing = must(setMode(live, 'review'));
  for (const result of [play(reviewing, at(4, 4)), pass(reviewing), resign(reviewing)]) {
    assert.deepEqual(errorOf(result), { code: 'live-game', message: 'This is a live game: it goes on from its latest move in play mode.' });
  }
  // Analysis mid-game: a variation from an earlier move, and on from there.
  const tried = must(play(must(play(must(previousMove(reviewing)), at(4, 4))), at(5, 5)));
  assert.equal(must(setMode(tried, 'play')).current.id, live.current.id);
  // A result can't be taken back in review: the move after it would join the game.
  const resigned = must(setMode(must(resign(live)), 'review'));
  assert.equal(errorOf(resumePlay(resigned)).code, 'live-game');
  // Nor can a count be changed or accepted.
  const scoring = must(setMode(moves(split(newGame({ size: 9 })), [[7, 7], [1, 1], null, null]), 'review'));
  for (const result of [acceptScore(scoring), resumePlay(scoring), markGroup(scoring, at(1, 1), 'dead')]) { assert.equal(errorOf(result).code, 'live-game'); }
  // A review game isn't live until it's played: then the same holds.
  const file = moves(review(9), [[2, 2], [6, 6]]);
  const extended = must(play(file, at(4, 4)));
  const played = must(setMode(must(setMode(extended, 'play')), 'review'));
  assert.equal(errorOf(play(played, at(0, 0))).code, 'live-game');
  // Off the main line, review can still decline scoring in its own variations.
  const variation = moves(must(previousMove(must(setMode(moves(live, [[2, 6]]), 'review')))), [[4, 4], null, null]);
  assert.equal(variation.phase, 'scoring');
  assert.equal(must(resumePlay(variation)).phase, 'playing');
});

test('a game saved and opened again is a finished record: what review does to it can\u2019t reach play', () => {
  // Saved, a resumed game's passes lose their resumption: the file ends in three passes. Opened,
  // review may decline scoring anywhere, since the record never goes back to play mode.
  const resumed = moves(must(resumePlay(moves(newGame({ size: 9 }), [[2, 2], null, null]))), [null, null]);
  const opened = toEnd(must(openSgf(saveSgf(resumed))));
  assert.equal(opened.phase, 'scoring');
  const declined = must(resumePlay(must(previousMove(opened))));
  assert.equal(errorOf(setMode(declined, 'play')).code, 'finished-record');
});

test('a finished record keeps its result: review can play on from its end, but not end the game', () => {
  // A record without a result: review tries moves after its end, but can't resign or accept a count.
  const open = toEnd(must(openSgf('(;GM[1]SZ[9];B[ee];W[cc])')));
  const tried = must(play(open, at(2, 6)));
  assert.equal(errorOf(resign(tried)).code, 'finished-record');
  const scoring = moves(tried, [null, null]);
  assert.equal(scoring.phase, 'scoring');
  assert.equal(errorOf(acceptScore(scoring)).code, 'finished-record');
  assert.equal(must(resumePlay(scoring)).phase, 'playing', 'declining scoring isn\u2019t a result');
  // A record with a result: it can't be taken back.
  const resigned = toEnd(must(openSgf('(;GM[1]SZ[9]RE[W+R];B[ee];W[cc])')));
  assert.deepEqual([resigned.phase, errorOf(resumePlay(resigned)).code], ['over', 'finished-record']);
  assert.match(saveSgf(must(play(must(previousMove(resigned)), at(6, 6)))), /RE\[W\+R\]/);
});

test('move IDs are never reused: another move from an earlier value gets a new ID', () => {
  const start = newGame({ size: 9 });
  const a = must(play(start, at(2, 2)));
  const b = must(play(start, at(6, 6)));
  assert.notEqual(a.current.id, b.current.id);
  // Each ID still names its own move in the values that hold it.
  assert.deepEqual(must(goToMove(must(previousMove(a)), a.current.id)).lastMove.point, at(2, 2));
  assert.deepEqual(must(goToMove(must(previousMove(b)), b.current.id)).lastMove.point, at(6, 6));
  // An ID from another game isn't this game's.
  assert.equal(errorOf(goToMove(b, a.current.id)).code, 'unknown-move');
  assert.equal(errorOf(goToMove(newGame({ size: 9 }), start.current.id)).code, 'unknown-move');
});

test('navigation at the ends returns the same game', () => {
  const game = moves(newGame({ size: 9 }), [[2, 2]]);
  assert.equal(must(nextMove(game)), game);
  const start = must(previousMove(game));
  assert.equal(must(previousMove(start)), start);
  assert.equal(must(goToMove(game, game.current.id)), game);
});

test('apply calls the function each action names', () => {
  const base = moves(review(9), [[2, 2], [6, 6]]);
  const scoring = moves(base, [null, null]);
  const cases = [
    [base, { type: 'play', point: at(3, 3) }, g => play(g, at(3, 3))],
    [base, { type: 'pass' }, pass],
    [base, { type: 'resign' }, resign],
    [base, { type: 'goToMove', move: base.moves[1].id }, g => goToMove(g, base.moves[1].id)],
    [base, { type: 'nextMove' }, nextMove],
    [base, { type: 'previousMove' }, previousMove],
    [base, { type: 'markPoint', point: at(2, 2), shape: 'square' }, g => markPoint(g, at(2, 2), 'square')],
    [base, { type: 'labelPoint', point: at(2, 2), text: 'B' }, g => labelPoint(g, at(2, 2), 'B')],
    [base, { type: 'clearMark', point: at(2, 2) }, g => clearMark(g, at(2, 2))],
    [base, { type: 'setComment', text: 'hm' }, g => setComment(g, 'hm')],
    [scoring, { type: 'markGroup', point: at(2, 2), status: 'dead' }, g => markGroup(g, at(2, 2), 'dead')],
    [scoring, { type: 'acceptScore' }, acceptScore],
    [scoring, { type: 'resumePlay' }, resumePlay],
    [base, { type: 'setMode', mode: 'play' }, g => setMode(g, 'play')],
  ];
  for (const [game, action, call] of cases) {
    // oxlint-disable-next-line unicorn/prefer-structured-clone -- A JSON round trip on purpose: it checks what survives as plain data.
    assert.deepEqual(JSON.parse(JSON.stringify(apply(game, action))), JSON.parse(JSON.stringify(call(game))), action.type);
  }
  // openSgf makes a new game; the one given isn't used.
  const opened = apply(base, { type: 'openSgf', text: '(;GM[1]SZ[13];B[aa])' });
  assert.deepEqual([opened.game.size, opened.game.mode, opened.game.moves.length], [13, 'review', 2]);
});

test('apply turns any malformed action into invalid-action, and still throws for a non-game', () => {
  const game = newGame({ size: 9, mode: 'review' });
  const malformed = [
    null, 'play', 42, [], {}, { type: 7 }, { type: 'fly' }, { type: 'toString' }, { type: 'play' }, { type: 'play', point: [1, 1] },
    { type: 'play', point: { x: '1', y: 1 } }, { type: 'markPoint', point: at(1, 1), shape: 'star' }, { type: 'labelPoint', point: at(1, 1), text: '' },
    { type: 'labelPoint', point: at(1, 1) }, { type: 'setComment', text: 3 }, { type: 'markGroup', point: at(1, 1), status: 'neutral' },
    { type: 'goToMove', move: 3 }, { type: 'setMode', mode: 'edit' }, { type: 'openSgf', text: 5 }, { type: 'openSgf' },
  ];
  for (const action of malformed) {
    const error = errorOf(apply(game, action));
    assert.equal(error.code, 'invalid-action', JSON.stringify(action));
    assert.equal(typeof error.message, 'string');
  }
  // Well-formed but refused actions keep their own codes.
  assert.equal(errorOf(apply(game, { type: 'play', point: at(20, 0) })).code, 'off-board');
  // oxlint-disable-next-line unicorn/prefer-structured-clone -- A JSON round trip on purpose: it checks what survives as plain data.
  for (const notAGame of [{}, null, JSON.parse(JSON.stringify(game)), { ...game }, Object.create(game)]) {
    assert.throws(() => apply(notAGame, { type: 'pass' }), TypeError);
  }
});

test('every refusal is a typed GoError with its details', () => {
  const live = moves(newGame({ size: 9 }), [[2, 2]]);
  const scoring = moves(newGame({ size: 9 }), [null, null]);
  // Black's stone at A9 (0,0) is surrounded on B9 and A8, so playing back in is suicide.
  const suicide = moves(newGame({ size: 9 }), [[5, 5], [1, 0], [6, 6], [0, 1]]);
  const ko = fromPicture(['....XO...', '...X.XO..', ...halves.slice(2)], { after: 'PL[W]' });
  const cases = [
    [play(live, at(2, 2)), { code: 'occupied', point: at(2, 2) }],
    [play(suicide, at(0, 0)), { code: 'suicide', point: at(0, 0) }],
    [play(must(play(ko, at(4, 1))), at(5, 1)), { code: 'ko', point: at(5, 1) }],
    [play(live, at(0, 9)), { code: 'off-board', point: at(0, 9) }],
    [play(must(resign(live)), at(0, 0)), { code: 'game-over' }],
    [play(scoring, at(0, 0)), { code: 'scoring' }],
    [acceptScore(live), { code: 'not-scoring' }],
    [play(must(previousMove(live)), at(4, 4)), { code: 'not-at-latest-move' }],
    [markGroup(moves(live, [null, null]), at(0, 0), 'dead'), { code: 'not-a-group', point: at(0, 0) }],
    [setComment(live, 'x'), { code: 'not-in-review' }],
    [goToMove(live, 'gone'), { code: 'unknown-move', move: 'gone' }],
    [openSgf('(;GM[1]SZ[9]'), { code: 'invalid-sgf', at: 12 }],
    [openSgf('(;GM[1]SZ[9];B[aa];W[ab];B[ba];W[aa])'), { code: 'unplayable-sgf', move: 4 }],
    [apply(live, { type: 'nope' }), { code: 'invalid-action' }],
  ];
  for (const [result, expected] of cases) {
    const error = errorOf(result);
    const { message, ...details } = error;
    assert.deepEqual(details, expected);
    assert.equal(typeof message, 'string');
    assert.ok(message.length > 0);
  }
  assert.equal(new Set(cases.map(([, e]) => e.code)).size, 14, 'every GoError code is covered');
});

test('programmer errors throw: forged values, wrong argument types, and bad newGame options', () => {
  const game = newGame({ size: 9, mode: 'review' });
  // oxlint-disable-next-line unicorn/prefer-structured-clone -- A JSON round trip on purpose: it checks what survives as plain data.
  const forged = [{}, null, undefined, 3, JSON.parse(JSON.stringify(game)), { ...game }, Object.create(game), structuredClone(JSON.parse(JSON.stringify(game)))];
  const calls = [play, pass, resign, nextMove, previousMove, acceptScore, resumePlay, saveSgf, g => goToMove(g, 'x'), g => setMode(g, 'play'),
    g => markPoint(g, at(0, 0), 'circle'), g => labelPoint(g, at(0, 0), 'A'), g => clearMark(g, at(0, 0)), g => setComment(g, ''),
    g => markGroup(g, at(0, 0), 'dead')];
  for (const value of forged) { for (const call of calls) { assert.throws(() => call(value, at(0, 0)), TypeError); } }
  for (const point of [undefined, null, [1, 1], { x: 1 }, { x: 1.5, y: 0 }, { x: '1', y: 1 }, { x: Number.NaN, y: 0 }]) {
    assert.throws(() => play(game, point), TypeError, JSON.stringify(point));
  }
  assert.throws(() => goToMove(game, 1), TypeError);
  assert.throws(() => setComment(game, null), TypeError);
  assert.throws(() => openSgf(42), TypeError);
  assert.throws(() => openSgf('(;GM[1])', { mode: 'review' }), TypeError);
  for (const options of [null, 'big', { size: 15 }, { size: '19' }, { rules: 'ing' }, { komi: 6.3 }, { komi: '6.5' }, { komi: 1000 }, { mode: 'edit' }]) {
    assert.throws(() => newGame(options), error => error instanceof TypeError || error instanceof RangeError, JSON.stringify(options));
  }
  assert.throws(() => newGame({ size: 15 }), RangeError);
  assert.throws(() => newGame({ komi: 6.3 }), RangeError);
});

test('the public fields serialise with JSON.stringify, including moves and the score', () => {
  const scoring = moves(split(newGame({ size: 9 })), [null, null]);
  // oxlint-disable-next-line unicorn/prefer-structured-clone -- A JSON round trip on purpose: it checks what survives as plain data.
  const json = JSON.parse(JSON.stringify(scoring));
  assert.deepEqual(Object.keys(json), ['size', 'rules', 'komi', 'mode', 'stones', 'toPlay', 'prisoners', 'lastMove', 'moveNumber', 'current', 'moves', 'phase', 'score']);
  assert.equal(json.moves.length, scoring.moves.length);
  // oxlint-disable-next-line unicorn/prefer-structured-clone -- A JSON round trip on purpose: it checks what survives as plain data.
  assert.deepEqual(json.score, JSON.parse(JSON.stringify(scoring.score)));
  assert.deepEqual(Object.keys(json.score), ['result', 'black', 'white', 'territory', 'dame', 'groups']);
  assert.deepEqual(json.stones, scoring.stones.map(s => ({ ...s })));
  assert.deepEqual(json.current, { ...scoring.current, children: [], marks: [] });
});

test('the core loads without the board or the DOM', () => {
  // Follow game.mjs's imports: none reach the board, its UI, the renderers, or the DOM.
  const seen = new Set();
  const visit = file => {
    if (seen.has(file)) { return; }
    seen.add(file);
    const source = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
    for (const [, target] of source.matchAll(/^import [^;]*? from '\.\/([^']+)'/gm)) { visit(target); }
  };
  visit('game.mjs');
  assert.deepEqual([...seen].sort(), ['engine.mjs', 'game.mjs', 'scoring.mjs', 'sgf.mjs']);
  assert.equal(typeof globalThis.document, 'undefined');
});
