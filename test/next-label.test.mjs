import assert from 'node:assert/strict';
import test from 'node:test';
import { nextLabel } from '../src/ui/next-label.mjs';

const at = (x, y) => ({ x, y });

test('labels count A to Z, then on in numbers', () => {
  assert.equal(nextLabel([]), 'A');
  assert.equal(nextLabel([{ at: at(0, 0), kind: 'label', text: 'A' }, { at: at(1, 0), kind: 'circle' }]), 'B');
  const all = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((text, x) => ({ at: at(x % 19, 0), kind: 'label', text }));
  assert.equal(nextLabel(all), '1');
});
