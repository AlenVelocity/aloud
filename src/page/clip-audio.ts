// The sound of a clip, from a file somebody has. What is heard in the preview is what ends up in the video.

export const sampleRate = 48_000
const fadeInSeconds = 0.12
const fadeOutSeconds = 0.3

export async function readSound(url: string) {
  const answer = await fetch(url)
  if (!answer.ok) throw new Error('sound ' + answer.status)
  return new OfflineAudioContext(2, 1, sampleRate).decodeAudioData(await answer.arrayBuffer())
}

/** This much of it from there on. A clip can begin before the file does, and that part is silent. */
export function cutSound(sound: AudioBuffer, from: number, seconds: number) {
  const studio = new OfflineAudioContext(2, Math.max(1, Math.round(seconds * sampleRate)), sampleRate),
    source = studio.createBufferSource(),
    level = studio.createGain()
  source.buffer = sound
  level.gain.setValueAtTime(0, 0)
  level.gain.linearRampToValueAtTime(1, Math.min(fadeInSeconds, seconds / 3))
  level.gain.setValueAtTime(1, Math.max(seconds - fadeOutSeconds, (seconds * 2) / 3))
  level.gain.linearRampToValueAtTime(0, seconds)
  source.connect(level).connect(studio.destination)
  if (from < sound.duration) source.start(Math.max(0, -from), Math.max(0, from))
  return studio.startRendering()
}
