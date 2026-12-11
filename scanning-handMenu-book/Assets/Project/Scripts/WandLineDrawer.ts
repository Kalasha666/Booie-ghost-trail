import {Interactable} from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable"
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"

// endTime: when the point's stroke was finished (-1 while it is still being drawn)
// hold: extra seconds before the point starts to fade (set when the stroke is recognised as a shape)
// color: colour that replaces the head/tail gradient (null = gradient), blended in from colorTime
type LinePoint = {
  pos: vec3
  time: number
  stroke: number
  endTime: number
  hold: number
  color: vec3 | null
  colorTime: number
}

/**
 * Draws a glowing ribbon from the wand tip while drawing is on.
 * Drawing is switched on by the wand's Interactable (grab with the mouse / pinch on the wand)
 * or from other scripts via beginStroke() / endStroke() (e.g. hand pinch in WandHandController).
 *
 * Fade mode "After release": the whole stroke stays bright while it is drawn; when the stroke
 * ends (pinch released) it stays for `keepTime` seconds, then fades during `fadeTime` seconds.
 * Fade mode "Per point": each point lives `lifeTime` seconds from the moment it was drawn and
 * fades during the last `fadeTime` seconds (the tail disappears while you are still drawing).
 */
@component
export class WandLineDrawer extends BaseScriptComponent {
  @input
  @allowUndefined
  @hint("Optional. Interactable on the wand: the line is drawn while it is held")
  interactable: Interactable

  @input
  @hint("Object at the wand tip; the line starts here")
  tip: SceneObject

  @input
  @hint("Unlit material with Vertex Color = Base Color, blend Add, two-sided")
  material: Material

  @input
  @widget(new ComboBoxWidget([new ComboBoxItem("After release", 0), new ComboBoxItem("Per point", 1)]))
  @hint("After release: the stroke stays while drawing and fades after it ends.\nPer point: every point fades lifeTime seconds after it was drawn.")
  fadeMode: number = 0

  @input
  @hint("After release: how long the finished stroke stays fully visible before fading, seconds")
  keepTime: number = 0

  @input
  @hint("Per point: how long a piece of line stays visible in total, seconds.\nBoth modes: time of the head -> tail colour gradient.")
  lifeTime: number = 6

  @input
  @hint("How long the line takes to thin out and fade away, seconds")
  fadeTime: number = 2

  @input
  @hint("Line width at the fresh end, cm")
  width: number = 0.8

  @input
  @hint("New point is added after the tip moves this far, cm")
  minStep: number = 0.3

  @input
  @hint("Extra vertices inserted between two recorded points along a smooth curve (0 = off)")
  subdivisions: number = 6

  @input
  @widget(new ColorWidget())
  headColor: vec3 = new vec3(0.75, 0.95, 1.0)

  @input
  @widget(new ColorWidget())
  tailColor: vec3 = new vec3(0.7, 0.35, 1.0)

  private static readonly MAX_POINTS = 1500
  private static readonly COLOR_BLEND = 0.25 // seconds to blend into a recognised shape's colour
  // UInt16 indices: keep the ribbon under 65535 vertices (2 per sample)
  private static readonly MAX_SAMPLES = 30000

  private points: LinePoint[] = []
  private drawing = false
  private stroke = 0
  private builder: MeshBuilder
  private visual: RenderMeshVisual
  private camTransform: Transform
  // raw points of the stroke being drawn now (not trimmed by lifeTime), for shape recognition
  private currentStroke: vec3[] = []
  private strokeListeners: ((points: vec3[]) => void)[] = []

  /** Called with the world-space points of every finished stroke. */
  addStrokeListener(cb: (points: vec3[]) => void) {
    this.strokeListeners.push(cb)
  }

  get isDrawing(): boolean {
    return this.drawing
  }

  /** Starts a new, separate line at the wand tip. */
  beginStroke() {
    if (this.drawing) this.endStroke()
    this.drawing = true
    this.stroke++ // a new stroke is not connected to the old one
    this.currentStroke = []
  }

  /** Stops drawing and reports the finished stroke to the listeners. */
  endStroke() {
    if (!this.drawing) return
    this.drawing = false
    // the finished stroke starts its fade-out from now
    const now = getTime()
    for (const p of this.points) {
      if (p.stroke === this.stroke && p.endTime < 0) p.endTime = now
    }
    const pts = this.currentStroke
    this.currentStroke = []
    if (pts.length < 2) return
    for (const cb of this.strokeListeners) cb(pts)
  }

  /**
   * Recolours the stroke that has just ended and keeps it `extraTime` seconds longer before it fades.
   * Call it from a stroke listener (e.g. when ShapeGestureController recognises a shape).
   */
  highlightLastStroke(color: vec3, extraTime: number) {
    const now = getTime()
    for (const p of this.points) {
      if (p.stroke !== this.stroke) continue
      p.color = color
      p.colorTime = now
      p.hold = Math.max(0, extraTime)
    }
  }

  onAwake() {
    // The stroke mesh lives in world space on its own root object (identity transform),
    // so moving or scaling the wand never drags the already drawn line with it.
    const strokeObject = global.scene.createSceneObject(this.sceneObject.name + " Stroke")
    this.visual = strokeObject.createComponent("Component.RenderMeshVisual") as RenderMeshVisual

    this.builder = new MeshBuilder([
      {name: "position", components: 3},
      {name: "color", components: 4},
    ])
    this.builder.topology = MeshTopology.Triangles
    this.builder.indexType = MeshIndexType.UInt16
    this.visual.mesh = this.builder.getMesh()
    if (this.material) this.visual.mainMaterial = this.material
    this.visual.enabled = false

    this.createEvent("OnStartEvent").bind(() => this.onStart())
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
  }

  private onStart() {
    this.camTransform = WorldCameraFinderProvider.getInstance().getTransform()
    if (!this.tip) {
      print("WandLineDrawer: set the Tip input")
      return
    }
    if (this.interactable) {
      this.interactable.onTriggerStart.add(() => this.beginStroke())
      this.interactable.onTriggerEnd.add(() => this.endStroke())
      // released while the pointer / hand is no longer over the wand: onTriggerEnd does not fire then
      this.interactable.onTriggerEndOutside.add(() => this.endStroke())
      this.interactable.onTriggerCanceled.add(() => this.endStroke())
    }
  }

  private onUpdate() {
    const now = getTime()

    // 1. Forget points that have fully faded. Not only from the front: a recognised stroke
    //    stays longer than the strokes drawn after it.
    if (this.points.some((p) => this.fadeK(p, now) >= 1)) {
      this.points = this.points.filter((p) => this.fadeK(p, now) < 1)
    }

    // 2. While held, add a point each time the tip has moved far enough.
    if (this.drawing && this.tip) {
      const p = this.tip.getTransform().getWorldPosition()
      const last = this.points[this.points.length - 1]
      if (!last || last.stroke !== this.stroke || last.pos.distance(p) >= this.minStep) {
        this.points.push({pos: p, time: now, stroke: this.stroke, endTime: -1, hold: 0, color: null, colorTime: 0})
        this.currentStroke.push(p)
        if (this.points.length > WandLineDrawer.MAX_POINTS) this.points.shift()
      }
    }

    this.rebuild(now)
  }

  // 3. Rebuild the ribbon: two vertices per point, spread sideways so the
  //    flat strip always faces the camera, and quads between neighbours.
  private rebuild(now: number) {
    const b = this.builder
    if (b.getIndicesCount() > 0) b.eraseIndices(0, b.getIndicesCount())
    if (b.getVerticesCount() > 0) b.eraseVertices(0, b.getVerticesCount())

    if (this.points.length < 2 || !this.camTransform) {
      this.visual.enabled = false
      return
    }
    const pts = this.densify(this.points)
    if (pts.length < 2) {
      this.visual.enabled = false
      return
    }

    const camPos = this.camTransform.getWorldPosition()
    const verts: number[] = []
    const indices: number[] = []

    for (let i = 0; i < pts.length; i++) {
      const cur = pts[i]
      const prev = i > 0 && pts[i - 1].stroke === cur.stroke ? pts[i - 1] : cur
      const next = i < pts.length - 1 && pts[i + 1].stroke === cur.stroke ? pts[i + 1] : cur

      let dir = next.pos.sub(prev.pos)
      if (dir.length < 0.0001) dir = vec3.right()
      const toCam = camPos.sub(cur.pos)
      let side = dir.cross(toCam)
      side = side.length < 0.0001 ? vec3.up() : side.normalize()

      // ageK: 0 = just drawn -> 1 after lifeTime (drives the colour gradient)
      const ageK = Math.min(1, (now - cur.time) / Math.max(0.01, this.lifeTime))
      // k: 0 while the point is fully visible, then 0 -> 1 while it fades
      const k = this.fadeK(cur, now)
      const fade = Math.pow(1 - k, 1.5)
      const half = this.width * 0.5 * (0.25 + 0.75 * (1 - k))
      let c = vec3.lerp(this.headColor, this.tailColor, Math.min(1, ageK * 1.6))
      if (cur.color) {
        // recognised shape: blend into its colour over COLOR_BLEND seconds
        c = vec3.lerp(c, cur.color, Math.min(1, (now - cur.colorTime) / WandLineDrawer.COLOR_BLEND))
      }
      c = c.uniformScale(fade)

      const a = cur.pos.add(side.uniformScale(half))
      const d = cur.pos.sub(side.uniformScale(half))
      verts.push(a.x, a.y, a.z, c.x, c.y, c.z, fade)
      verts.push(d.x, d.y, d.z, c.x, c.y, c.z, fade)

      if (next !== cur) {
        const v = i * 2
        indices.push(v, v + 1, v + 2, v + 1, v + 3, v + 2)
      }
    }

    b.appendVerticesInterleaved(verts)
    b.appendIndices(indices)
    b.updateMesh()
    this.visual.enabled = indices.length > 0
  }

  // Fade progress of a point: 0 = fully visible, 1 = gone.
  private fadeK(p: LinePoint, now: number): number {
    if (this.fadeMode === 0) {
      // After release: nothing fades while the stroke is still being drawn
      if (p.endTime < 0) return 0
      const fadeDur = Math.max(0.01, this.fadeTime)
      return Math.max(0, Math.min(1, (now - p.endTime - this.keepTime - p.hold) / fadeDur))
    }
    // Per point: fade during the last fadeTime seconds of lifeTime
    const fadeDur = Math.max(0.01, Math.min(this.fadeTime, this.lifeTime))
    return Math.max(0, Math.min(1, (now - p.time - p.hold - (this.lifeTime - fadeDur)) / fadeDur))
  }

  // Inserts `subdivisions` samples between neighbouring points of the same stroke
  // on a Catmull-Rom curve, so the ribbon bends smoothly instead of in straight chunks.
  private densify(pts: LinePoint[]): LinePoint[] {
    let n = Math.max(0, Math.floor(this.subdivisions))
    n = Math.min(n, Math.floor(WandLineDrawer.MAX_SAMPLES / pts.length) - 1)
    if (n <= 0) return pts

    const out: LinePoint[] = []
    for (let i = 0; i < pts.length; i++) {
      const p1 = pts[i]
      out.push(p1)
      const p2 = pts[i + 1]
      if (!p2 || p2.stroke !== p1.stroke) continue
      const p0 = i > 0 && pts[i - 1].stroke === p1.stroke ? pts[i - 1] : p1
      const p3 = i + 2 < pts.length && pts[i + 2].stroke === p1.stroke ? pts[i + 2] : p2
      for (let s = 1; s <= n; s++) {
        const t = s / (n + 1)
        out.push({
          ...p1,
          pos: WandLineDrawer.catmullRom(p0.pos, p1.pos, p2.pos, p3.pos, t),
          time: p1.time + (p2.time - p1.time) * t,
        })
      }
    }
    return out
  }

  private static catmullRom(p0: vec3, p1: vec3, p2: vec3, p3: vec3, t: number): vec3 {
    const t2 = t * t
    const t3 = t2 * t
    const f = (a: number, b: number, c: number, d: number) =>
      0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3)
    return new vec3(f(p0.x, p1.x, p2.x, p3.x), f(p0.y, p1.y, p2.y, p3.y), f(p0.z, p1.z, p2.z, p3.z))
  }
}
