import type { ClipRequest, MakerBridge } from '../shared/clips.js'
import {
  AudioBufferSource,
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  Quality,
} from '/lib/mediabunny/dist/bundles/mediabunny.min.mjs'
import { framesPerSecond, SHAPES } from '../shared/clips.js'
import { excerpt, framing } from '/stage/looks/excerpt.js'
import { frameFor } from '/stage/looks/frame.js'
import { loadLook } from '/stage/looks/index.js'
import { inks, sample } from '/stage/kinetic/ink.js'
import { setTongue } from '/stage/index.js'
import { cutSound, readSound } from './clip-audio.js'
import { prepareSong } from './prepare-song.js'
import { typeReady } from './type-setup.js'

// The page of a window that nobody sees. It draws a clip frame by frame, as fast as it goes, and hands over the file.

declare global {
  interface Window {
    maker: MakerBridge
  }
}

const videoBitsPerSecond = 16_000_000
// In Dust thousands of grains move at once. With less than this, Windows leaves blocks in the paper behind them.
const grainyBitsPerSecond = 24_000_000
const soundBitsPerSecond = 192_000
const reportEveryFrames = 15

async function picture(src: string | null) {
  if (!src) return null
  const image = new Image()
  image.src = src
  // A song can do without its cover, and then has the colours it has without one in the app too.
  return image.decode().then(
    () => image,
    () => null,
  )
}

async function make({ song, look, shape, wild, heldNotes, still, first, last, span, sound }: ClipRequest) {
  const { w, h, dpr } = SHAPES[shape],
    { from, to } = span
  await typeReady()
  let prepared = prepareSong(song, () => true)
  if (prepared.fonts) {
    await prepared.fonts
    prepared = prepareSong(song, () => true)
  }
  const record = excerpt(prepared.record, song.lyrics, first, last, to),
    cover = await picture(song.art),
    ink = inks(record.seed, sample(cover)),
    frame = framing(w, h)
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h })
  setTongue(prepared.tongue)
  const view = (await loadLook(look)).open(canvas, look)
  view.cover?.(cover)
  view.song(record)

  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
    target: new BufferTarget(),
  })
  const video = new CanvasSource(canvas, {
    codec: 'avc',
    // High, level 4.2. By itself it would say 4.0, which is only for 30 frames a second at this size.
    fullCodecString: 'avc1.64002a',
    quality: new Quality({ bitrate: look === 'dust' ? grainyBitsPerSecond : videoBitsPerSecond }),
  })
  output.addVideoTrack(video, { frameRate: framesPerSecond })
  const heard =
    sound && (await cutSound(await readSound(`aloud://app/sound/${sound.id}`), from + sound.shift, to - from))
  const audio =
    heard && new AudioBufferSource({ codec: 'aac', quality: new Quality({ bitrate: soundBitsPerSecond }) })
  if (audio) output.addAudioTrack(audio)
  output.setMetadataTags({ title: song.name, artist: song.artist })
  await output.start()
  if (audio) {
    await audio.add(heard)
    audio.close()
  }
  const frames = Math.round((to - from) * framesPerSecond)
  let before: number | undefined
  for (let i = 0; i < frames; i++) {
    const t = from + i / framesPerSecond
    view.draw(frameFor(record, ink, canvas, t, before, { dpr, wild, heldNotes, still, ...frame }))
    before = t
    // Taken in the same breath as it was drawn. A WebGL canvas is empty again after that.
    await video.add(i / framesPerSecond, 1 / framesPerSecond)
    if (i % reportEveryFrames === 0) window.maker.say('progress', i / frames)
  }
  video.close()
  await output.finalize()
  if (!output.target.buffer) throw new Error('No video came out')
  return new Uint8Array(output.target.buffer)
}

window.maker.on((request) => {
  make(request).then(
    (bytes) => window.maker.say('done', bytes),
    (e) => window.maker.say('failed', e instanceof Error ? (e.stack ?? e.message) : String(e)),
  )
})
window.maker.say('ready')
