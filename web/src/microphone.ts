import { lowCut } from './analysis/lowcut.ts'
import { downsampler } from './analysis/downsample.ts'
import { HOP, PitchFinder, SAMPLE_RATE } from './analysis/pitch.ts'
import { LiveLine } from './live-line.ts'
import { HOMECOMING } from './ribbon.ts'
import { TRACE_RATE } from './trace.ts'

const TAP = `registerProcessor('tap', class extends AudioWorkletProcessor {
  process([input]) { if (input[0]) this.port.postMessage(input[0].slice()); return true }
})`

/** Frames kept before the first word. */
const RUN_UP = 50

export class MicrophoneError extends Error {}

function explain(error: unknown): MicrophoneError {
  const name = error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError') return new MicrophoneError('The microphone is blocked. Allow it in your browser’s settings for this page, then try again.')
  if (name === 'NotFoundError') return new MicrophoneError('No microphone was found. Connect one and try again.')
  return new MicrophoneError('The microphone would not start. Close other apps that use it and try again.')
}

/** Listens to one person, sketching their line as they go. Nothing leaves the page. */
export class Microphone {
  private readonly chunks: Float32Array[] = []
  private readonly finder = new PitchFinder()
  readonly line: LiveLine
  private readonly circle: number
  private heard = 0
  private stopped = false
  private quick = new Float32Array(SAMPLE_RATE * 4)
  private filled = 0
  private taken = 0
  private loudest = 0.01
  private readonly thin: (chunk: Float32Array) => void

  private constructor(private readonly stream: MediaStream, private readonly context: AudioContext, circle: number) {
    this.circle = Math.ceil(circle * TRACE_RATE)
    this.line = new LiveLine(this.circle + Math.ceil(HOMECOMING * TRACE_RATE))
    const cut = lowCut()
    this.thin = downsampler(context.sampleRate, SAMPLE_RATE, x => {
      if (this.filled === this.quick.length) { const more = new Float32Array(this.quick.length * 2); more.set(this.quick); this.quick = more }
      this.quick[this.filled++] = cut(x)
    })
  }

  /** Call from a tap or click, or phones will refuse. */
  static async open(circle: number): Promise<Microphone> {
    if (!navigator.mediaDevices?.getUserMedia) throw new MicrophoneError('This browser cannot record here. Open the page in Safari or Chrome.')
    const context = new AudioContext()
    try {
      /* Phones tidy up calls in ways that change how a voice sounds, so ask for it untouched. */
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } })
      const microphone = new Microphone(stream, context, circle)
      const url = URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' }))
      try { await context.audioWorklet.addModule(url) } finally { URL.revokeObjectURL(url) }
      await context.resume()
      const tap = new AudioWorkletNode(context, 'tap', { numberOfOutputs: 0 })
      tap.port.onmessage = ({ data }: MessageEvent<Float32Array>) => microphone.hear(data)
      context.createMediaStreamSource(stream).connect(tap)
      return microphone
    } catch (error) {
      void context.close()
      throw explain(error)
    }
  }

  /** The circle is closed, bar the pen's last few steps home. It is counted from the first word, however long that took. */
  get full() { return this.line.ribbon.length >= this.circle }
  get secondsWaited() { return this.line.ribbon.length ? 0 : this.line.waited / TRACE_RATE }

  private hear(chunk: Float32Array) {
    if (this.stopped) return
    this.chunks.push(chunk)
    this.thin(chunk)
    while ((this.heard + 3) * HOP < this.filled) {
      const start = this.heard * HOP
      let power = 0
      for (let i = start; i < start + HOP; i++) { power += this.quick[i] ** 2; this.loudest = Math.max(this.loudest, Math.abs(this.quick[i])) }
      const best = this.finder.candidates(this.quick, start + HOP / 2, this.loudest).reduce((a, b) => (b.strength > a.strength + 0.05 ? b : a))
      this.line.push(best.hz, 10 * Math.log10(power / HOP + 1e-10))
      this.heard++
    }
  }

  /** The next few seconds nobody has asked for yet, or null until there are enough. */
  nextPiece(seconds: number): Float32Array | null {
    const end = this.taken + seconds * SAMPLE_RATE
    if (this.filled < end) return null
    const piece = this.quick.slice(this.taken, end)
    this.taken = end
    return piece
  }

  stop() {
    this.stopped = true
    this.stream.getTracks().forEach(t => t.stop())
    void this.context.close()
  }

  /** Stop and hand over the recording: 16 kHz to analyse, and a file to play back. */
  async finish(): Promise<{ samples: Float32Array; audio: Blob }> {
    const rate = this.context.sampleRate
    this.stop()
    const everything = new Float32Array(this.chunks.reduce((n, c) => n + c.length, 0))
    let at = 0
    for (const c of this.chunks) { everything.set(c, at); at += c.length }
    /* Nobody wants to hear themselves getting ready, so it starts just before the first word. */
    const skipped = Math.max(0, this.line.waited - RUN_UP)
    this.line.waited -= skipped
    const whole = everything.subarray(Math.floor((skipped / TRACE_RATE) * rate))
    const offline = new OfflineAudioContext(1, Math.max(1, Math.floor((whole.length * SAMPLE_RATE) / rate)), SAMPLE_RATE)
    const buffer = offline.createBuffer(1, Math.max(1, whole.length), rate)
    buffer.copyToChannel(whole, 0)
    const source = offline.createBufferSource()
    source.buffer = buffer
    source.connect(offline.destination)
    source.start()
    const samples = (await offline.startRendering()).getChannelData(0)
    return { samples, audio: wav(whole, rate) }
  }
}

/** Quiet microphones are brought up to a comfortable level. */
function wav(samples: Float32Array, rate: number): Blob {
  const peak = samples.reduce((a, b) => Math.max(a, Math.abs(b)), 0.001), gain = Math.min(12, 0.85 / peak)
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2))
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true)
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true)
  text(36, 'data'); view.setUint32(40, samples.length * 2, true)
  samples.forEach((s, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s * gain)) * 32767, true))
  return new Blob([view.buffer], { type: 'audio/wav' })
}
