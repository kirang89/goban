import assert from 'node:assert/strict';
import test from 'node:test';
import art from '../src/plate-assets.mjs';
import { axisX, origin, spriteSize } from '../src/plate-layout.mjs';

test('plate-layout matches the artwork geometry', () => {
  assert.deepEqual(origin, art.origin);
  assert.deepEqual(axisX, art.axisX);
  assert.equal(spriteSize, art.spriteSize);
});
