import assert from 'node:assert/strict'
import test from 'node:test'
import { completeTaps, finishSeconds } from '../src/taps.ts'

test('a complete tap sequence keeps the end relative to the last input', () => {
  const onsets = [1, 1.5, 2]
  completeTaps(onsets, 3)
  assert.deepEqual(onsets, [1, 1.5, 2])
  assert.equal(finishSeconds(2000, onsets[2]), 2.42)
})

test('missing taps inherit the mean interval without moving the recorded end', () => {
  const onsets = [2, 2.25, 3]
  completeTaps(onsets, 5)
  assert.deepEqual(onsets, [2, 2.25, 3, 3.5, 4])
  assert.equal(finishSeconds(3000, onsets[4]), 3.42)
})

test('one tap uses the default 400 ms spacing', () => {
  const onsets = [1]
  completeTaps(onsets, 2)
  assert.deepEqual(onsets, [1, 1.4])
})
