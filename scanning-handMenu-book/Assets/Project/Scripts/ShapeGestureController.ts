import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {WandLineDrawer} from "./WandLineDrawer"

type Pt = {x: number; y: number; id: number}
type Template = {name: string; points: Pt[]}

/**
 * Recognises shapes drawn with the wand (tree, circle, triangle, star, square, zigzag...).
 *
 * Every shape is ONE stroke: as soon as a stroke from WandLineDrawer ends (pinch released),
 * it is projected onto the camera plane and compared with the templates using the
 * $P point-cloud recognizer (Vatavu, Anthony, Wobbrock 2012). Its greedy matching still leans on the
 * point order, so the stroke is matched both ways and from every start point: direction does not matter.
 *
 * A match is written to the log, sent to the shape listeners and, with "Colorize line" on,
 * the stroke turns the shape's colour (SHAPE_COLORS) and stays visible longer.
 */
@component
export class ShapeGestureController extends BaseScriptComponent {
  @input
  @hint("Line drawer on the wand: its finished strokes are recognised")
  drawer: WandLineDrawer

  @input
  @hint("Minimal score 0..1 to accept a match (raise if it fires on random scribbles)")
  minScore: number = 0.3

  @input
  @hint("Drawings smaller than this (bounding box side, cm) are ignored")
  minSize: number = 8

  @input
  @hint("Also log the best candidate and score when the drawing is rejected (for tuning)")
  verbose: boolean = true

  @input
  @hint("A recognised stroke turns the shape's colour and stays longer")
  colorizeLine: boolean = true

  @input
  @showIf("colorizeLine")
  @hint("Extra seconds a recognised stroke stays fully visible before it fades")
  recognizedKeepTime: number = 3

  /** Line colour of each recognised shape. Keep in sync with Textures/WandShapes.png. */
  static readonly SHAPE_COLORS: {[name: string]: vec3} = {
    tree: new vec3(0.25, 1.0, 0.4), // green
    triangle: new vec3(1.0, 0.55, 0.15), // orange
    square: new vec3(1.0, 0.25, 0.3), // red
    circle: new vec3(0.25, 0.65, 1.0), // blue
    star: new vec3(1.0, 0.85, 0.2), // gold
    zigzag: new vec3(1.0, 0.3, 0.9), // magenta
    line: new vec3(1.0, 1.0, 1.0), // white
  }

  private static readonly N = 32 // points per cloud after resampling

  private templates: Template[] = []
  private camTransform: Transform
  private listeners: ((name: string, score: number) => void)[] = []

  /** Subscribe to recognised shapes: name without the variant suffix ("tree", "circle", ...). */
  addShapeListener(cb: (name: string, score: number) => void) {
    this.listeners.push(cb)
  }

  onAwake() {
    this.buildTemplates()
    this.createEvent("OnStartEvent").bind(() => this.onStart())
  }

  private onStart() {
    this.camTransform = WorldCameraFinderProvider.getInstance().getTransform()
    if (!this.drawer) {
      print("ShapeGestureController: set the Drawer input")
      return
    }
    // one stroke = one shape: recognise right when the stroke ends
    this.drawer.addStrokeListener((pts) => this.recognize([pts]))
  }

  private recognize(strokes: vec3[][]) {
    if (!this.camTransform) return
    // project onto the camera plane: x = camera right, y = camera up
    const rot = this.camTransform.getWorldRotation()
    const right = rot.multiplyVec3(vec3.right())
    const up = rot.multiplyVec3(vec3.up())

    const pts: Pt[] = []
    strokes.forEach((s, id) => s.forEach((p) => pts.push({x: p.dot(right), y: p.dot(up), id: id})))

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
    for (const p of pts) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x)
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y)
    }
    const size = Math.max(maxX - minX, maxY - minY)
    if (size < this.minSize) {
      if (this.verbose) print("Shape: drawing too small (" + size.toFixed(1) + " cm), ignored")
      return
    }

    const cloud = ShapeGestureController.normalize(pts)
    // The greedy match still depends on the point order a little: compare the stroke drawn both ways,
    // so a circle (or any shape) counts the same clockwise and counter-clockwise.
    const reversed = cloud.slice().reverse()
    let best: Template = null
    let bestDist = Infinity
    const distByName: {[name: string]: number} = {}
    for (const t of this.templates) {
      const d = Math.min(
        ShapeGestureController.greedyCloudMatch(cloud, t.points),
        ShapeGestureController.greedyCloudMatch(reversed, t.points),
      )
      distByName[t.name] = d
      if (d < bestDist) {
        bestDist = d
        best = t
      }
    }
    if (!best) return
    let name = best.name.split("-")[0]

    // $P ignores corners, so a hand-drawn square (slightly rounded) often lands closer to the
    // circle. Decide circle vs square by the number of sharp turns instead.
    if (name === "circle" || name === "square") {
      const corners = ShapeGestureController.countCorners(cloud)
      const pick = corners >= ShapeGestureController.SQUARE_MIN_CORNERS ? "square" : "circle"
      if (this.verbose && pick !== name) print("Shape: " + corners + " corners -> " + pick + " instead of " + name)
      name = pick
      bestDist = distByName[pick]
    }

    const score = Math.max((2 - bestDist) / 2, 0)
    if (score >= this.minScore) {
      print("Shape recognised: " + name.toUpperCase() + " (score " + score.toFixed(2) + ")")
      // still inside the drawer's stroke-end callback, so "last stroke" is the one just recognised
      const color = ShapeGestureController.SHAPE_COLORS[name]
      if (this.colorizeLine && color) this.drawer.highlightLastStroke(color, this.recognizedKeepTime)
      for (const cb of this.listeners) cb(name, score)
    } else if (this.verbose) {
      print("Shape: no match (closest " + name + ", score " + score.toFixed(2) + " < " + this.minScore + ")")
    }
  }

  // ---------- templates (2D, y up; each inner array is one stroke) ----------

  private buildTemplates() {
    const add = (name: string, strokes: number[][][]) => {
      const pts: Pt[] = []
      strokes.forEach((s, id) => s.forEach((p) => pts.push({x: p[0], y: p[1], id: id})))
      this.templates.push({name: name, points: ShapeGestureController.normalize(pts)})
    }

    // Christmas tree: three tiers, outline closed with the base
    const treeLeft = [[-3, 0], [-1, 2], [-2.2, 2], [-0.6, 4], [-1.4, 4], [0, 6]]
    const treeRight = [[0, 6], [1.4, 4], [0.6, 4], [2.2, 2], [1, 2], [3, 0]]
    add("tree-closed", [[...treeLeft, ...treeRight.slice(1), [-3, 0]]])
    // only the zigzag sides, no base line
    add("tree-open", [[...treeLeft, ...treeRight.slice(1)]])
    // two tiers
    add("tree-two", [[[-3, 0], [-1, 3], [-2, 3], [0, 6], [2, 3], [1, 3], [3, 0], [-3, 0]]])

    add("triangle", [[[-3, 0], [0, 5.2], [3, 0], [-3, 0]]])
    add("square", [[[0, 0], [0, 4], [4, 4], [4, 0], [0, 0]]])

    const circle: number[][] = []
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI * 2
      circle.push([Math.cos(a), Math.sin(a)])
    }
    add("circle", [circle])

    const star: number[][] = []
    for (let i = 0; i <= 5; i++) {
      const a = Math.PI / 2 + ((i * 2) % 5) * ((Math.PI * 2) / 5)
      star.push([Math.cos(a), Math.sin(a)])
    }
    add("star", [star])

    add("zigzag", [[[0, 0], [1, 2], [2, 0], [3, 2], [4, 0], [5, 2]]])
    add("line", [[[0, 0], [6, 0]]])
  }

  // ---------- $P point-cloud recognizer ----------

  private static normalize(points: Pt[]): Pt[] {
    let pts = ShapeGestureController.resample(points, ShapeGestureController.N)
    // scale uniformly into the unit box
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
    for (const p of pts) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x)
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y)
    }
    const size = Math.max(maxX - minX, maxY - minY) || 1
    pts = pts.map((p) => ({x: (p.x - minX) / size, y: (p.y - minY) / size, id: p.id}))
    // move the centroid to the origin
    let cx = 0, cy = 0
    for (const p of pts) {
      cx += p.x
      cy += p.y
    }
    cx /= pts.length
    cy /= pts.length
    return pts.map((p) => ({x: p.x - cx, y: p.y - cy, id: p.id}))
  }

  private static resample(input: Pt[], n: number): Pt[] {
    const points = input.map((p) => ({x: p.x, y: p.y, id: p.id}))
    let pathLen = 0
    for (let i = 1; i < points.length; i++) {
      if (points[i].id === points[i - 1].id) pathLen += ShapeGestureController.dist(points[i - 1], points[i])
    }
    const interval = pathLen / (n - 1)
    let D = 0
    const out: Pt[] = [points[0]]
    for (let i = 1; i < points.length && interval > 0; i++) {
      if (points[i].id !== points[i - 1].id) continue
      const d = ShapeGestureController.dist(points[i - 1], points[i])
      if (D + d >= interval) {
        const t = (interval - D) / d
        const q = {
          x: points[i - 1].x + t * (points[i].x - points[i - 1].x),
          y: points[i - 1].y + t * (points[i].y - points[i - 1].y),
          id: points[i].id,
        }
        out.push(q)
        points.splice(i, 0, q) // q becomes the next segment's start
        D = 0
      } else {
        D += d
      }
    }
    const last = points[points.length - 1]
    while (out.length < n) out.push({x: last.x, y: last.y, id: last.id})
    return out.slice(0, n)
  }

  private static greedyCloudMatch(a: Pt[], b: Pt[]): number {
    // Every start point (not every sqrt(n)-th as in plain $P): 32 points are cheap, and the result
    // no longer depends on where the stroke began.
    const n = a.length
    let min = Infinity
    for (let i = 0; i < n; i++) {
      min = Math.min(
        min,
        ShapeGestureController.cloudDistance(a, b, i),
        ShapeGestureController.cloudDistance(b, a, i),
      )
    }
    return min
  }

  private static cloudDistance(a: Pt[], b: Pt[], start: number): number {
    const n = a.length
    const matched: boolean[] = new Array(n).fill(false)
    let sum = 0
    let i = start
    do {
      let idx = -1
      let min = Infinity
      for (let j = 0; j < n; j++) {
        if (matched[j]) continue
        const d = ShapeGestureController.dist(a[i], b[j])
        if (d < min) {
          min = d
          idx = j
        }
      }
      matched[idx] = true
      const weight = 1 - ((i - start + n) % n) / n
      sum += weight * min
      i = (i + 1) % n
    } while (i !== start)
    return sum
  }

  private static readonly CORNER_ANGLE = 50 // degrees of turn that count as a corner
  private static readonly SQUARE_MIN_CORNERS = 3 // a closed square drawn from a corner shows 3 inner ones

  /**
   * Number of sharp turns along an evenly resampled stroke. The turn at point i is the angle between
   * (i-2 -> i) and (i -> i+2): ~22 deg everywhere on a circle of 32 points, ~90 deg at a square's corner.
   * Neighbouring sharp points count as one corner.
   */
  private static countCorners(pts: Pt[]): number {
    const k = 2
    const limit = Math.cos((ShapeGestureController.CORNER_ANGLE * Math.PI) / 180)
    let corners = 0
    let inCorner = false
    for (let i = k; i < pts.length - k; i++) {
      const ax = pts[i].x - pts[i - k].x, ay = pts[i].y - pts[i - k].y
      const bx = pts[i + k].x - pts[i].x, by = pts[i + k].y - pts[i].y
      const la = Math.sqrt(ax * ax + ay * ay), lb = Math.sqrt(bx * bx + by * by)
      const sharp = la > 1e-6 && lb > 1e-6 && (ax * bx + ay * by) / (la * lb) < limit
      if (sharp && !inCorner) corners++
      inCorner = sharp
    }
    return corners
  }

  private static dist(p: Pt, q: Pt): number {
    const dx = q.x - p.x
    const dy = q.y - p.y
    return Math.sqrt(dx * dx + dy * dy)
  }
}
