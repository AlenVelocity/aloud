import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { voices } from '../src/shared/timing.js'
import { score } from '../src/stage/kinetic/score.js'
import { FORMS, ARRIVALS, LIVINGS, LEAVINGS, songProfile, planSong, morphStateAt } from '../src/stage/looks/coil.js'

function loadDemo() {
  const { song, r } = JSON.parse(fs.readFileSync(new URL('../tools/looks/demo.json', import.meta.url), 'utf8'))
  return score({ ...song, ...voices(r, song.dur) })
}

describe('coil choreography planner', () => {
  it('picks 3 distinct forms from seed and varies across seeds', () => {
    const a = songProfile({ seed: 101, pace: 2 })
    const b = songProfile({ seed: 20299, pace: 1.4 })
    assert.equal(new Set([a.verseForm, a.hookForm, a.breakForm]).size, 3)
    assert.equal(new Set([b.verseForm, b.hookForm, b.breakForm]).size, 3)
    assert.ok(a.verseForm !== b.verseForm || a.hookForm !== b.hookForm || a.flowDir !== b.flowDir)
    assert.ok(FORMS.length >= 5)
  })

  it('never repeats the same arrival or full combo on consecutive scenes', () => {
    const rec = loadDemo()
    const { plan } = planSong(rec)
    assert.equal(plan.length, rec.scenes.length)
    for (let i = 0; i < plan.length; i++) {
      assert.ok(ARRIVALS.includes(plan[i].arrive))
      assert.ok(LIVINGS.includes(plan[i].live))
      assert.ok(LEAVINGS.includes(plan[i].leave))
      if (i > 0) {
        assert.notEqual(plan[i].arrive, plan[i - 1].arrive, `arrival repeated at scene ${i}`)
        const sameCombo = plan[i].arrive === plan[i - 1].arrive &&
          plan[i].live === plan[i - 1].live &&
          plan[i].leave === plan[i - 1].leave
        assert.equal(sameCombo, false, `full combo repeated at scene ${i}`)
      }
    }
  })

  it('morphs continuously across form boundaries purely from t', () => {
    const rec = loadDemo()
    const { plan } = planSong(rec)
    const boundaryIdx = rec.scenes.findIndex((s, i) => i > 0 && plan[i].form !== plan[i - 1].form)
    assert.ok(boundaryIdx > 0, 'demo song should have a form boundary')
    const boundary = rec.scenes[boundaryIdx].t
    const before = morphStateAt(rec.scenes, plan, boundary - .001, false)
    const after = morphStateAt(rec.scenes, plan, boundary + .001, false)
    assert.equal(before.formA, after.formA)
    assert.equal(before.formB, after.formB)
    assert.ok(Math.abs(before.morph - after.morph) < .05, 'morph should be continuous across scene boundary')
    const still = morphStateAt(rec.scenes, plan, boundary + .001, true)
    assert.equal(still.morph, 0)
  })
})
