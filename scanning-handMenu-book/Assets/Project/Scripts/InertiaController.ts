// Spring bones for the ghost's folds: bones lag behind the body's motion like
// cloth on a spring, sway in the wind and settle back into the animated pose.
// Runs in LateUpdate, on top of the AnimationPlayer.
//
// Other scripts: call reset() after moving the ghost in one jump.

type SpringBone = {
  transform: Transform
  tipLocal: vec3 // bone tip in the bone's local space
  depth: number
  phase: number // per-bone offset so the folds don't sway in unison
  variation: number // per-bone multiplier for stiffness and damping
  baseRot: quat // animated (or rest) local rotation for this frame
  appliedRot: quat | null // local rotation this script wrote last frame
  tip: vec3 // simulated tip position, world space
  vel: vec3
  prevTarget: vec3 // animated tip position last frame, world space
  ready: boolean
}

// [stiffness, damping, maxAngle]
const PRESETS: {[key: number]: number[]} = {
  1: [60, 5, 45], // Soft
  2: [120, 9, 35], // Normal
  3: [260, 16, 20], // Stiff
  4: [40, 2.5, 50], // Jelly
}

@component
export class InertiaController extends BaseScriptComponent {
  // ---------------------------------------------------------------- Bones
  @ui.group_start("Bones")
  @input
  @hint("First bone of each chain. All its child bones are included automatically")
  chains: SceneObject[] = []

  @input
  @hint("Single bones: only the bone itself, without its children (e.g. the neck)")
  singleBones: SceneObject[] = []

  @input
  @hint("Bones left out of the chains, with their children (e.g. the eyes, driven by EyeLookController)")
  excludeBones: SceneObject[] = []

  @input
  @hint("Overall strength: 0 = off (pure animation), 1 = full effect")
  @widget(new SliderWidget(0, 1, 0.01))
  intensity: number = 1
  @ui.group_end

  // ---------------------------------------------------------------- Motion
  @ui.group_start("Motion")
  @input("int")
  @hint("Ready-made feel. Choose Custom to set the values by hand")
  @widget(
    new ComboBoxWidget([
      new ComboBoxItem("Custom", 0),
      new ComboBoxItem("Soft", 1),
      new ComboBoxItem("Normal", 2),
      new ComboBoxItem("Stiff", 3),
      new ComboBoxItem("Jelly", 4),
    ])
  )
  preset: number = 2

  @input
  @showIf("preset", 0)
  @hint("Pull back to the animated pose: higher = stiffer, less floppy")
  @widget(new SliderWidget(10, 400, 1))
  stiffness: number = 120

  @input
  @showIf("preset", 0)
  @hint("Damping: higher = settles faster, fewer wobbles")
  @widget(new SliderWidget(0, 30, 0.1))
  damping: number = 9

  @input
  @showIf("preset", 0)
  @hint("Maximum bend away from the animated pose, degrees")
  @widget(new SliderWidget(0, 90, 1))
  maxAngle: number = 35

  @input
  @hint("How much the bones lag behind when the ghost moves: 0 = move with the body, 1 = full lag")
  @widget(new SliderWidget(0, 1, 0.01))
  inertia: number = 1

  @input
  @hint("Per-bone difference in stiffness and damping, so the bones don't move in unison. 0 = all the same")
  @widget(new SliderWidget(0, 0.5, 0.01))
  variation: number = 0.15

  @input
  @hint("Extra pull down, cm/s^2 (0 = a floating ghost)")
  @widget(new SliderWidget(0, 200, 1))
  gravity: number = 0
  @ui.group_end

  // ---------------------------------------------------------------- Wind
  @ui.group_start("Wind")
  @input
  @hint("Bones sway on their own, even when the ghost stands still")
  enableWind: boolean = false

  @input
  @showIf("enableWind")
  @hint("Wind direction in world space (normalized automatically)")
  windDirection: vec3 = new vec3(1, 0, 0.3)

  @input
  @showIf("enableWind")
  @hint("Wind strength, cm/s^2")
  @widget(new SliderWidget(0, 300, 1))
  windStrength: number = 60

  @input
  @showIf("enableWind")
  @hint("Gusts: 0 = steady wind, 1 = strength swings between 0 and 2x")
  @widget(new SliderWidget(0, 1, 0.01))
  windGust: number = 0.6

  @input
  @showIf("enableWind")
  @hint("How fast the gusts change, per second")
  @widget(new SliderWidget(0.1, 5, 0.05))
  windFrequency: number = 1.2

  @input
  @showIf("enableWind")
  @hint("Random flutter across the wind, so the bones don't move in unison")
  @widget(new SliderWidget(0, 1, 0.01))
  windFlutter: number = 0.4
  @ui.group_end

  private bones: SpringBone[] = []
  private time = 0

  onAwake() {
    for (const root of this.chains) {
      if (root) this.collectChain(root, this.depthOf(root))
    }
    for (const bone of this.singleBones) {
      if (bone) this.addBone(bone, this.depthOf(bone))
    }
    // Parents before children, so a child sees its parent's bend.
    this.bones.sort((a, b) => a.depth - b.depth)
    print("InertiaController: " + this.bones.length + " bones")

    this.createEvent("LateUpdateEvent").bind(() => this.onLateUpdate())
    // Re-enabling the object snaps the bones instead of whipping them across.
    this.createEvent("OnEnableEvent").bind(() => this.reset())
  }

  /** Settles every bone at its animated pose with no leftover motion.
   *  Call after moving the ghost in one jump (reset button, respawn). */
  reset() {
    for (const b of this.bones) b.ready = false
  }

  private depthOf(obj: SceneObject): number {
    let depth = 0
    let p = obj.getParent()
    while (p) {
      depth++
      p = p.getParent()
    }
    return depth
  }

  private collectChain(obj: SceneObject, depth: number) {
    if (this.excludeBones.some((e) => e && e.isSame(obj))) return
    this.addBone(obj, depth)
    for (let i = 0; i < obj.getChildrenCount(); i++) {
      this.collectChain(obj.getChild(i), depth + 1)
    }
  }

  private addBone(obj: SceneObject, depth: number) {
    const t = obj.getTransform()
    const i = this.bones.length
    // Repeatable pseudo-random number in -1..1 for this bone.
    const r = Math.sin(i * 12.9898 + 4.1414) * 43758.5453
    const rnd = (r - Math.floor(r)) * 2 - 1
    this.bones.push({
      transform: t,
      tipLocal: this.findTip(obj),
      depth: depth,
      phase: i * 1.7,
      variation: rnd,
      baseRot: t.getLocalRotation(),
      appliedRot: null,
      tip: vec3.zero(),
      vel: vec3.zero(),
      prevTarget: vec3.zero(),
      ready: false,
    })
  }

  // Tip = position of the child bone; the last bone in a chain reuses its own length.
  private findTip(obj: SceneObject): vec3 {
    if (obj.getChildrenCount() > 0) {
      return obj.getChild(0).getTransform().getLocalPosition()
    }
    const len = obj.getTransform().getLocalPosition().length
    return new vec3(len > 0.000001 ? len : 0.01, 0, 0)
  }

  private onLateUpdate() {
    const dt = Math.min(getDeltaTime(), 1 / 30)
    if (dt <= 0) return
    this.time += dt

    // Settings read once per frame (preset or hand-tuned values).
    const p = PRESETS[this.preset]
    const stiffness = p ? p[0] : this.stiffness
    const damping = p ? p[1] : this.damping
    const maxAngle = (p ? p[2] : this.maxAngle) * this.intensity
    const gravity = new vec3(0, -this.gravity, 0)
    const follow = 1 - this.inertia

    // Wind: one gusting base force for the frame; flutter is added per bone.
    let wind = vec3.zero()
    let side = vec3.zero()
    if (this.enableWind && this.windStrength > 0 && this.windDirection.length > 0.0001) {
      const dir = this.windDirection.normalize()
      const gust = 1 + this.windGust * Math.sin(this.time * this.windFrequency * 2 * Math.PI)
      wind = dir.uniformScale(this.windStrength * gust)
      side = dir.cross(vec3.up())
      if (side.length < 0.0001) side = vec3.right()
      side = side.normalize().uniformScale(this.windStrength * this.windFlutter)
    }

    for (const b of this.bones) {
      const t = b.transform

      // 1. Start from the animated pose. If the animation did not write this
      //    bone this frame, its rotation is still ours from last frame: undo it.
      const cur = t.getLocalRotation()
      if (b.appliedRot === null || !cur.equal(b.appliedRot)) b.baseRot = cur
      t.setLocalRotation(b.baseRot)
      if (this.intensity <= 0) {
        b.appliedRot = null
        b.ready = false
        continue
      }

      // 2. Where the tip should be in the animated pose (world space).
      const pos = t.getWorldPosition()
      const rot = t.getWorldRotation()
      const target = pos.add(rot.multiplyVec3(b.tipLocal.mult(t.getWorldScale())))
      const len = target.sub(pos).length
      if (len < 0.0001) continue

      // First frame, after reset(), or after a big jump: snap to the pose.
      if (!b.ready || b.tip.distance(target) > len * 3) {
        b.tip = target
        b.vel = vec3.zero()
        b.prevTarget = target
        b.ready = true
      }

      // Inertia: the part of the body's motion the tip simply follows.
      if (follow > 0) b.tip = b.tip.add(target.sub(b.prevTarget).uniformScale(follow))
      b.prevTarget = target

      // 3. Damped spring towards the target, plus gravity and wind.
      const k = 1 + this.variation * b.variation
      let acc = target
        .sub(b.tip)
        .uniformScale(stiffness * k)
        .sub(b.vel.uniformScale(damping * k))
        .add(gravity)
        .add(wind)
      if (this.enableWind) {
        acc = acc.add(side.uniformScale(Math.sin(this.time * 2.3 + b.phase) * Math.cos(this.time * 1.1 + b.phase * 0.5)))
      }
      b.vel = b.vel.add(acc.uniformScale(dt))
      let tip = b.tip.add(b.vel.uniformScale(dt))

      // Keep the bone length: the tip slides on a sphere around the bone root.
      let dir = tip.sub(pos)
      if (dir.length < 0.0001) dir = target.sub(pos)
      tip = pos.add(dir.normalize().uniformScale(len))
      b.tip = tip

      // 4. Turn the bone from the animated direction to the simulated one,
      //    limited to maxAngle.
      let bend = quat.rotationFromTo(target.sub(pos).normalize(), tip.sub(pos).normalize())
      const angle = quat.angleBetween(quat.quatIdentity(), bend) * (180 / Math.PI)
      if (angle > maxAngle) {
        bend = angle > 0.0001 ? quat.slerp(quat.quatIdentity(), bend, maxAngle / angle) : quat.quatIdentity()
      }
      t.setWorldRotation(bend.multiply(rot))
      b.appliedRot = t.getLocalRotation()
    }
  }
}
