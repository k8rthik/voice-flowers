/** Radix-2 FFT with its tables worked out once. */
export class Fft {
  readonly size: number
  private readonly reversed: Uint32Array
  private readonly cos: Float64Array
  private readonly sin: Float64Array
  private readonly re: Float64Array
  private readonly im: Float64Array

  constructor(size: number) {
    if (size & (size - 1)) throw new Error('FFT size must be a power of two')
    this.size = size
    const bits = Math.log2(size)
    this.reversed = Uint32Array.from({ length: size }, (_, i) => {
      let r = 0
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b)
      return r
    })
    this.cos = Float64Array.from({ length: size / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / size))
    this.sin = Float64Array.from({ length: size / 2 }, (_, i) => -Math.sin((2 * Math.PI * i) / size))
    this.re = new Float64Array(size)
    this.im = new Float64Array(size)
  }

  /** Power at each of size / 2 + 1 frequencies. Input shorter than size is padded with silence. */
  power(input: ArrayLike<number>, out: Float64Array = new Float64Array(this.size / 2 + 1)): Float64Array {
    const { size, reversed, cos, sin, re, im } = this
    for (let i = 0; i < size; i++) { const j = reversed[i]; re[i] = j < input.length ? input[j] : 0; im[i] = 0 }
    for (let half = 1; half < size; half *= 2) {
      const step = size / (2 * half)
      for (let start = 0; start < size; start += 2 * half) {
        for (let k = 0; k < half; k++) {
          const a = start + k, b = a + half, c = cos[k * step], s = sin[k * step]
          const x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c
          re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y
        }
      }
    }
    for (let i = 0; i <= size / 2; i++) out[i] = re[i] * re[i] + im[i] * im[i]
    return out
  }

  /** The even real sequence behind a spectrum of size / 2 + 1 real values, such as an autocorrelation or cepstrum. */
  evenInverse(spectrum: Float64Array, mirrored: Float64Array, out: Float64Array): Float64Array {
    const { size, re } = this
    for (let i = 0; i <= size / 2; i++) { mirrored[i] = spectrum[i]; if (i && i < size / 2) mirrored[size - i] = spectrum[i] }
    this.power(mirrored, out)
    for (let i = 0; i <= size / 2; i++) out[i] = re[i] / size
    return out
  }
}

export const hann = (n: number) => Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n))
