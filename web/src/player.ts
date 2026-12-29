/** Audio with a clock smooth enough to animate by. Media elements only update theirs a few times a second. */
export class Player {
  private readonly audio = new Audio()
  private readonly url: string
  private anchorMedia = 0
  private anchorWall = 0

  constructor(source: Blob) {
    this.url = URL.createObjectURL(source)
    this.audio.src = this.url
    this.audio.preload = 'auto'
  }

  get playing() { return !this.audio.paused && !this.audio.ended }

  /** Seconds into the recording at this moment of the page's clock. */
  now(wall: number): number {
    const reported = this.audio.currentTime
    const predicted = this.anchorMedia + (wall - this.anchorWall)
    const drift = reported - predicted
    this.anchorMedia = !this.playing || Math.abs(drift) > 0.15 ? reported : predicted + drift * 0.08
    this.anchorWall = wall
    return this.anchorMedia
  }

  async play(from?: number) {
    if (from !== undefined || this.audio.ended) this.audio.currentTime = from ?? 0
    await this.audio.play()
  }
  pause() { this.audio.pause() }
  dispose() { this.audio.pause(); this.audio.removeAttribute('src'); URL.revokeObjectURL(this.url) }
}
