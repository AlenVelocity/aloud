import assert from 'node:assert/strict'
import test from 'node:test'
import { publishedVersion, files } from '../src/release.ts'

test('update links only when both release archives are present', () => {
  const assets = Object.values(files).map((file) => ({ name: file('0.1.3') }))
  assert.equal(publishedVersion({ tag_name: 'v0.1.3', assets }), '0.1.3')
  for (const release of [
    null,
    {},
    { tag_name: 12, assets },
    { tag_name: 'v0.1.3', assets: [assets[1], null] },
    { tag_name: 'v0.1.3-beta', assets },
  ]) {
    assert.equal(publishedVersion(release), undefined)
  }
})
