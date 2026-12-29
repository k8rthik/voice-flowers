/** A rough running copy at a lower rate, for sketching with. Averages whatever falls in each step, across chunk edges. */
export function downsampler(from: number, to: number, emit: (sample: number) => void) {
  const step = from / to
  let sum = 0, count = 0, phase = 0
  return (chunk: Float32Array) => {
    for (const x of chunk) {
      sum += x; count++; phase++
      if (phase < step) continue
      emit(sum / count)
      sum = 0; count = 0; phase -= step
    }
  }
}
