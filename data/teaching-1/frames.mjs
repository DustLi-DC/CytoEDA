// Teaching artwork, not a physical model. The curve is sampled at integer frames.
function interpolate(values, f) {
  const j = Math.floor(f / 5)
  return values[j] + ((values[j+1] ?? values[j]) - values[j]) * (f/5 - j)
}

export function series(playback, example, i, noise) {
  const {wave, intro, jitter, profile} = playback
  return Array.from({length:101}, (_, f) => {
    const shift = noise ? interpolate(jitter, f) : 0
    if (!example.truth) {
      const phase = f * Math.PI * (wave.cycles / 50) - (noise ? wave.offset : 0)
      return wave.center + wave.amplitude * Math.sin(phase) + shift
    }
    const expected = Number(example.truth[i])
    const target = noise ? example.end[i] : expected
    if (f === 100) return target
    const base = intro[expected] + (target-intro[expected]) * interpolate(profile, f)
    return Math.min(1, Math.max(0, base + (i === 2 ? -shift : shift)))
  })
}
