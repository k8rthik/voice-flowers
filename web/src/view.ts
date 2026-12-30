/** How someone is looking at the flower. Angles in radians, x and y in pixels from where it normally sits. */
export interface View { yaw: number; pitch: number; roll: number; zoom: number; x: number; y: number }
export interface Point { x: number; y: number }

export const REST: View = { yaw: 0.16, pitch: 0.36, roll: 0, zoom: 1, x: 0, y: 0 }
const NEAREST = 6, FURTHEST = 0.6
/** Short of straight up and down, where turning would lose its way. */
const STEEPEST = 1.1
/** How far the flower can be moved, as a share of its own size, so some of it is always in the middle. */
const STRAY = 0.4
const TAU = Math.PI * 2
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))

/** Keep a view within reach. `across` is the shorter side of the screen. */
export function within(view: View, across: number): View {
  const zoom = clamp(view.zoom, FURTHEST, NEAREST), most = across * STRAY * zoom, off = Math.hypot(view.x, view.y), hold = off > most ? most / off : 1
  return { ...view, zoom, pitch: clamp(view.pitch, -STEEPEST - 0.2, STEEPEST), x: view.x * hold, y: view.y * hold }
}

/** Turn by pixels of drag. The closer the view, the finer the turn. */
export const turned = (view: View, dx: number, dy: number, across: number): View => {
  const each = Math.PI / across / Math.sqrt(Math.max(1, view.zoom)), { cos, sin } = Math
  /* Follow the hand even when the flower has been twisted round. */
  const along = dx * cos(view.roll) + dy * sin(view.roll), down = dy * cos(view.roll) - dx * sin(view.roll)
  return within({ ...view, yaw: view.yaw - along * each, pitch: view.pitch + down * each }, across)
}
export const moved = (view: View, dx: number, dy: number, across: number): View => within({ ...view, x: view.x + dx, y: view.y + dy }, across)

/** Come closer or twist about a point on the screen, given from the flower's usual centre. What is under it stays there. */
export function about(view: View, at: Point, closer: number, twist: number, across: number): View {
  const zoom = clamp(view.zoom * closer, FURTHEST, NEAREST), by = zoom / view.zoom
  const x = (view.x - at.x) * by, y = (view.y - at.y) * by, c = Math.cos(twist), s = Math.sin(twist)
  return within({ ...view, zoom, roll: view.roll + twist, x: at.x + x * c - y * s, y: at.y + x * s + y * c }, across)
}

/** Part of the way from one view to another. Position and zoom move together, so a point being zoomed into holds still. */
export const nearer = (from: View, to: View, t: number): View =>
  Object.fromEntries(Object.entries(from).map(([k, v]) => [k, v + (to[k as keyof View] - v) * t])) as unknown as View

/** Home, by the shortest way round. */
export const homeFrom = ({ yaw, roll }: View): View => ({ ...REST, yaw: REST.yaw + TAU * Math.round((yaw - REST.yaw) / TAU), roll: TAU * Math.round(roll / TAU) })

export const isHome = (view: View) => {
  const home = homeFrom(view)
  return Math.abs(view.yaw - home.yaw) < 0.02 && Math.abs(view.pitch - home.pitch) < 0.02 && Math.abs(view.roll - home.roll) < 0.02 && Math.abs(view.zoom - 1) < 0.02 && Math.hypot(view.x, view.y) < 2
}
