import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { dotFragment, dotVertex, finishFragment, lineFragment, lineVertex, silkFragment, silkVertex } from './shaders.ts'
import { MOST_RINGS, oklch, shapeOf, type Form, type Rgb, type Ring } from './form.ts'
import { LineGeometry } from './line.ts'
import type { LiveLine } from './live-line.ts'
import { loopOf } from './ribbon.ts'
import { TRACE_RATE, type Line } from './trace.ts'

/** Everything that decides one image. The same moment always draws the same picture. */
export interface Moment {
  time: number
  grow: number          // 0.34 is the closed bud, 1 is open
  colour: number        // 0 before a voice is known, 1 after
  line: number          // how visible the drawn line is
  drawn: number         // seconds of the line drawn so far, from the first sound
  lap: number           // seconds that fill one lap of the circle
  pinch: number         // 1 while the ribbon is running through the pen
  ahead: number         // how visible the rest of the line is
  swell: number         // how strongly the petals by the pen respond
  listening: number     // 1 while a voice plays; the rest of the flower dims
  yaw: number
  pitch: number
  zoom: number
  /** Closer still, by lens and not by moving nearer, so nothing distorts and the petals never reach the eye. */
  lens?: number
  roll?: number
  breeze?: Breeze
}

/** A hand passing over the petals: where it is round the flower, how much it stirs them (0 to 1), and a running clock. */
export interface Breeze { angle: number; strength: number; seconds: number }

export interface Quality { strands: number; segments: number }
export const QUALITY = {
  phone: { strands: 6000, segments: 56 },
  desktop: { strands: 16000, segments: 84 },
  photo: { strands: 36000, segments: 150 },
} satisfies Record<string, Quality>

const FIELD_OF_VIEW = 32
const REFERENCE_STRANDS = 9000
/** How fast the ribbon turns over along its length, in radians a second. */
const TURNING = 0.8
const RESTING_FRAME = 1.34, DRAWING_FRAME = 1.62
const TAU = Math.PI * 2
const KEPT = 3
/** Where a lap starts, and how far it goes: from the top, all the way round. */
const ARC = [Math.PI / 2, TAU] as const

/** Small seeded generator, so a flower's strands never reshuffle. */
function generator(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function strips(segments: number) {
  const index: number[] = []
  for (let i = 0; i < segments; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
  return index
}

function strandGeometry(rings: readonly Ring[], strands: number, segments: number) {
  const corner = Float32Array.from({ length: (segments + 1) * 4 }, (_, i) => [Math.floor(i / 4) / segments, -1, Math.floor(i / 4) / segments, 1][i % 4])
  const total = rings.reduce((sum, r) => sum + r.silk, 0)
  /* Thread i is always the same thread, so changing how many there are never reshuffles the rest. */
  const random = generator(7), most = strands
  const across = Float32Array.from({ length: most }, (_, i) => ((i * 0.6180339887 + 0.5) % 1) * 2 - 1)
  const shade = Float32Array.from({ length: most }, random)
  const data: number[] = []
  rings.forEach(({ silk, count }, ring) => {
    const each = Math.max(5, Math.round((strands * silk) / total / Math.ceil(count - 1e-3)))
    for (let petal = 0; petal < Math.ceil(count - 1e-3); petal++) for (let i = 0; i < each; i++) data.push(ring, petal, across[i], shade[i])
  })
  const geometry = new THREE.InstancedBufferGeometry()
  geometry.setAttribute('corner', new THREE.BufferAttribute(corner, 2))
  geometry.setAttribute('strand', new THREE.InstancedBufferAttribute(new Float32Array(data), 4))
  geometry.setIndex(strips(segments))
  geometry.instanceCount = data.length / 4
  return geometry
}

const vec3 = (c: Rgb) => new THREE.Vector3(...c)
const u = <T>(value: T) => ({ value })

export class Flower {
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 0.1, 30)
  private readonly composer: EffectComposer
  private readonly bloom: UnrealBloomPass
  private readonly finish: ShaderPass
  private readonly shared = { uTime: u(0), uGrow: u(1), uPen: u(new THREE.Vector4()), uBreeze: u(new THREE.Vector3()), uViewport: u(new THREE.Vector2(1, 1)), uPixel: u(1), uFocalDepth: u(4), uGlow: u(new THREE.Vector3(1, 1, 1)), uColour: u(1) }
  private readonly form = {
    uRing: u(Array.from({ length: MOST_RINGS }, () => new THREE.Vector4())), uPart: u(Array.from({ length: MOST_RINGS }, () => new THREE.Vector4())), uLight: u(Array(MOST_RINGS).fill(0) as number[]),
    uRoot: u(Array.from({ length: MOST_RINGS }, () => new THREE.Vector3())), uHeart: u(Array.from({ length: MOST_RINGS }, () => new THREE.Vector3())), uTip: u(Array.from({ length: MOST_RINGS }, () => new THREE.Vector3())),
    uPoint: u(0), uFray: u(0), uSweep: u(0), uWave: u(0), uUneven: u(0), uPleats: u(1),
  }
  private readonly silk: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  private readonly veil: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  private readonly line: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  private readonly heart: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>
  private size = { width: 1, height: 1 }
  private built = ''
  /** The last few sets of threads, so going back and forth between flowers does not make them again. */
  private readonly spun = new Map<string, readonly [silk: THREE.BufferGeometry, veil: THREE.BufferGeometry]>()
  private tilt = 0
  private across = 1

  constructor(canvas: HTMLCanvasElement, private readonly quality: Quality) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true })
    this.renderer.setClearColor(0x000000, 1)
    const material = (vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, vertexShader, fragmentShader, uniforms: { ...this.shared, ...uniforms },
    })
    const threads = (veil: number) => material(silkVertex, silkFragment, { ...this.form, uVeil: u(veil), uWidth: u(1), uGain: u(1) })
    const empty = () => new THREE.BufferGeometry()
    this.veil = new THREE.Mesh(empty(), threads(1))
    this.silk = new THREE.Mesh(empty(), threads(0))
    this.line = new THREE.Mesh(empty(), material(lineVertex, lineFragment, { uCentre: u(4), uDrawn: u(0), uShow: u(0), uAhead: u(0), uTwist: u(TURNING), uHair: u(0.003), uPinch: u(0), uEdge: u(new THREE.Vector3(1, 1, 1)), uLap: u(1), uArc: u(new THREE.Vector2(...ARC)) }))
    const seeds = Array.from({ length: 700 }, (_, i) => { const r = 0.0064 * Math.sqrt(i), a = i * 2.39996; return [Math.cos(a) * r, Math.sin(a) * r, 0.2 - r * r * 2.8, 1.4 + (i % 5) * 0.2] })
    this.heart = new THREE.Points(empty().setAttribute('grain', new THREE.Float32BufferAttribute(seeds.flat(), 4)), material(dotVertex, dotFragment, {}))
    this.heart.geometry.setDrawRange(0, seeds.length)
    for (const object of [this.veil, this.silk, this.heart, this.line]) { object.frustumCulled = false; this.scene.add(object) }
    this.line.visible = false

    this.composer = new EffectComposer(this.renderer)
    this.composer.addPass(new RenderPass(this.scene, this.camera))
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.14, 0, 0)
    /* Keep the halo close to the silk; the widest rings only fog the black. */
    ;(this.bloom.compositeMaterial as THREE.ShaderMaterial).uniforms.bloomFactors.value = [1.3, 1.1, 0.7, 0.22, 0.05]
    this.composer.addPass(this.bloom)
    this.finish = new ShaderPass({
      uniforms: { tDiffuse: u(null), uExposure: u(1.15), uTime: u(0) },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: finishFragment,
    })
    this.composer.addPass(this.finish)
  }

  /** Take on a form. Cheap enough to call every frame, except when the number of petals or rings steps up or down. */
  shape(form: Form) {
    const shape = shapeOf(form), { rings } = shape, build = rings.map(r => Math.ceil(r.count - 1e-3)).join('/')
    if (this.built !== build) {
      this.built = build
      const { strands, segments } = this.quality
      /* The share of silk in each ring also decides which thread goes where. */
      const kind = build + rings.map(r => `/${r.silk.toFixed(4)}`).join('')
      const threads = this.spun.get(kind) ?? [strandGeometry(rings, strands, segments), strandGeometry(rings, Math.round(strands / 7), Math.round(segments / 2))]
      this.spun.delete(kind)
      this.spun.set(kind, threads)
      ;[this.silk.geometry, this.veil.geometry] = threads
      for (const [old, pair] of [...this.spun].slice(0, -KEPT)) { pair.forEach(g => g.dispose()); this.spun.delete(old) }
    }
    this.tilt = shape.tilt
    const f = this.form
    rings.forEach((ring, i) => {
      f.uRing.value[i].set(ring.reach, ring.offset, ring.base, ring.tip)
      f.uPart.value[i].set(ring.stamen ? 1 : 0, ring.count, ring.width, ring.phase)
      f.uLight.value[i] = ring.light
      f.uRoot.value[i].set(...ring.colours.root); f.uHeart.value[i].set(...ring.colours.heart); f.uTip.value[i].set(...ring.colours.tip)
    })
    f.uPoint.value = shape.point; f.uFray.value = shape.fray; f.uSweep.value = shape.sweep
    f.uWave.value = shape.ripple; f.uUneven.value = shape.uneven; f.uPleats.value = shape.pleats
    this.line.material.uniforms.uEdge.value.copy(vec3(oklch(0.74, 0.17, form.rimHue)))
    this.shared.uGlow.value.copy(vec3(oklch(0.86, 0.11, form.heartHue)))
    const gain = (REFERENCE_STRANDS / this.quality.strands)
    this.silk.material.uniforms.uGain.value = 0.07 * gain
    this.veil.material.uniforms.uGain.value = 0.0045 * gain * 0.6
  }

  /** The finished line for a recording. */
  trace(trace: Line) {
    const loop = loopOf(trace)
    this.draws(new LineGeometry(loop.length, loop), loop.length)
  }
  /** An empty line, with room for this many points in a lap, to be drawn as someone talks. */
  beginLine(points: number) { this.draws(new LineGeometry(points), points) }

  private draws(line: LineGeometry, points: number) {
    /* A whole number of turns, so the ribbon is the same way up where the circle closes. */
    const seconds = points / TRACE_RATE
    this.line.material.uniforms.uTwist.value = (TAU * Math.max(1, Math.round((TURNING * seconds) / TAU))) / seconds
    this.replace(this.line, line)
    this.line.visible = true
  }
  extendLine(live: LiveLine) { (this.line.geometry as LineGeometry).extend(live.ribbon) }

  private replace(mesh: THREE.Mesh, geometry: THREE.BufferGeometry) { mesh.geometry.dispose(); mesh.geometry = geometry }

  resize(width: number, height: number, pixelRatio: number) {
    this.size = { width, height }
    this.renderer.setPixelRatio(pixelRatio)
    this.renderer.setSize(width, height, false)
    this.composer.setPixelRatio(pixelRatio)
    this.composer.setSize(width, height)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    const across = this.across = Math.min(width, height) * pixelRatio
    this.shared.uViewport.value.set(width * pixelRatio, height * pixelRatio)
    /* About a pixel and a half on a small screen, and a fine hair on a large one. */
    this.line.material.uniforms.uHair.value = Math.max(0.0021, 1.9 / across)
  }

  /** Slide the flower off centre, as fractions of the screen: left by x, up by y. */
  aim(x: number, y: number) {
    const { width, height } = this.size
    this.camera.setViewOffset(width, height, x * width, y * height, width, height)
  }

  draw(m: Moment) {
    const { sin, cos } = Math
    /* The bud is seen from the side; the view swings round to face the flower as it opens. */
    const furled = 1 - THREE.MathUtils.smoothstep(m.grow, 0.34, 0.95)
    const pitch = m.pitch + this.tilt * (1 - furled) + 0.72 * furled, yaw = m.yaw * (1 - 0.85 * furled)
    const half = Math.tan((FIELD_OF_VIEW * Math.PI) / 360) * Math.min(1, this.camera.aspect)
    const distance = (RESTING_FRAME + (DRAWING_FRAME - RESTING_FRAME) * Math.min(1, m.line)) / half / m.zoom
    this.camera.up.set(0, 1, 0)
    this.camera.position.set(sin(yaw) * cos(pitch), -sin(pitch), cos(yaw) * cos(pitch)).multiplyScalar(distance)
    this.camera.lookAt(0, 0, 0.12 + 0.3 * furled)
    const lens = m.lens ?? 1
    if (m.roll) this.camera.rotateZ(m.roll)
    if (this.camera.zoom !== lens) { this.camera.zoom = lens; this.camera.updateProjectionMatrix() }
    /* Threads thicken as they come closer, but less than the flower grows, so there is finer silk to find. */
    this.silk.material.uniforms.uWidth.value = Math.max(1.15, this.across / 900) * Math.sqrt(Math.max(1, lens))
    this.veil.material.uniforms.uWidth.value = (this.across / 42) * lens
    this.shared.uPixel.value = (this.across / 900) * lens
    const s = this.shared, l = this.line.material.uniforms
    s.uTime.value = this.finish.uniforms.uTime.value = m.time
    s.uGrow.value = m.grow
    s.uColour.value = m.colour
    s.uPen.value.set(ARC[0] - (ARC[1] * m.drawn) / m.lap, m.swell, m.listening, m.swell * m.listening)
    s.uBreeze.value.set(m.breeze?.angle ?? 0, m.breeze?.strength ?? 0, m.breeze?.seconds ?? 0)
    s.uFocalDepth.value = distance - 0.2
    l.uCentre.value = distance
    l.uDrawn.value = m.drawn; l.uLap.value = m.lap; l.uShow.value = m.line; l.uAhead.value = m.ahead; l.uPinch.value = m.pinch
    this.composer.render()
  }

  /** Where on the open flower a point on the screen falls, in petal lengths from its centre. Null when it is seen too nearly edge-on to say. */
  under(x: number, y: number): { x: number; y: number } | null {
    const { width, height } = this.size
    this.camera.updateMatrixWorld()
    const from = this.camera.position, towards = new THREE.Vector3((x / width) * 2 - 1, 1 - (y / height) * 2, 0.5).unproject(this.camera).sub(from).normalize()
    const far = -from.z / towards.z
    return Math.abs(towards.z) < 0.12 || far < 0 ? null : { x: from.x + towards.x * far, y: from.y + towards.y * far }
  }

  dispose() {
    for (const pair of this.spun.values()) for (const g of pair) g.dispose()
    for (const o of [this.silk, this.veil, this.line, this.heart]) { o.geometry.dispose(); o.material.dispose() }
    this.bloom.dispose()
    this.composer.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }
}
