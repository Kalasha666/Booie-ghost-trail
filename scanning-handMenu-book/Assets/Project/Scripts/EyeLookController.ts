import {AnimationController} from "./AnimationController"

// Eye bones: hold them still, or let them gently look at the viewer.
//
// Runs in LateUpdate (after the animation), so whatever the clip does to the eye bones is replaced:
//   - Look At Camera off: eyes stay in their rest pose (as imported).
//   - Look At Camera on:  eyes turn from the rest pose toward the camera, never more than Max Angle.
//     If the viewer is further off to the side, the eyes stop at the edge of the range.
//   - Flip: while an expression (DEVIL) is on, the eyeballs turn 180 degrees to show their back side (red).
//     AnimationController changes into DEVIL behind a blink; while the eyes are closed the turn is instant.

@component
export class EyeLookController extends BaseScriptComponent {
  @input
  @hint("Eye bones (BN_EYE_L, BN_EYE_R)")
  eyeBones: SceneObject[] = []

  @input
  @hint("The viewer: Camera Object")
  target: SceneObject

  @input
  @hint("Off = eyes stay still in the rest pose. On = they follow the viewer")
  lookAtCamera: boolean = true

  @input
  @showIf("lookAtCamera")
  @hint("Largest turn of the eyes away from straight ahead, degrees. Small keeps the gaze natural")
  @widget(new SliderWidget(0, 30, 0.5))
  maxAngle: number = 8

  @input
  @showIf("lookAtCamera")
  @hint("How quickly the eyes catch up with the viewer. Lower = softer")
  @widget(new SliderWidget(0.5, 20, 0.5))
  followSpeed: number = 4

  @input
  @hint("Direction the face looks in rest pose, in the local space of this object (the character root). +Z for this model")
  faceForward: vec3 = new vec3(0, 0, 1)

  @ui.group_start("Flip eyes")
  @input
  @allowUndefined
  @hint("AnimationController of the character. Empty = eyes never flip")
  expressions: AnimationController

  @input
  @hint("While this expression is on, the eyes turn around (red side)")
  flipExpression: string = "DEVIL"

  @input
  @hint("Seconds for the eyes to turn around when it is not hidden by a blink")
  @widget(new SliderWidget(0, 1, 0.01))
  flipTime: number = 0.25

  @input
  @hint("Axis the eyes turn around, in the local space of this object (the character root). +X = vertical flip (up/over), +Y = sideways")
  flipAxis: vec3 = new vec3(1, 0, 0)
  @ui.group_end

  private eyes: Transform[] = []
  private flipAxes: vec3[] = [] // flip axis in the eye's parent space
  private flip = 0 // 0 = normal, 1 = turned around
  private firstFrame = true
  private restLocal: quat[] = [] // rest local rotation of each eye
  private restDir: vec3[] = [] // straight-ahead direction in the eye's parent space
  private current: quat[] = [] // current turn (in parent space), smoothed

  onAwake() {
    const rootRot = this.getTransform().getWorldRotation()
    const forwardWorld = rootRot.multiplyVec3(this.faceForward.normalize())
    for (const bone of this.eyeBones) {
      if (!bone) continue
      const t = bone.getTransform()
      const parent = bone.getParent()
      const parentRot = parent ? parent.getTransform().getWorldRotation() : quat.quatIdentity()
      this.eyes.push(t)
      this.restLocal.push(t.getLocalRotation())
      this.restDir.push(parentRot.invert().multiplyVec3(forwardWorld).normalize())
      this.flipAxes.push(parentRot.invert().multiplyVec3(rootRot.multiplyVec3(this.flipAxis.normalize())).normalize())
      this.current.push(quat.quatIdentity())
    }
    this.createEvent("LateUpdateEvent").bind(() => this.update())
  }

  private update() {
    const k = 1 - Math.exp(-this.followSpeed * getDeltaTime())

    // Flip: move 0 <-> 1 at a steady rate, eased so the turn starts and ends softly.
    // While a blink holds the eyes closed (and on the first frame) the turn is instant: nobody sees it.
    const flipOn =
      this.expressions && this.flipExpression !== ""
        ? this.expressions.getCurrentExpression() === this.flipExpression
        : false
    const hidden = this.firstFrame || (this.expressions ? this.expressions.areEyesClosed() : false)
    this.firstFrame = false
    const step = this.flipTime > 0 && !hidden ? getDeltaTime() / this.flipTime : 1
    this.flip = Math.max(0, Math.min(1, this.flip + (flipOn ? step : -step)))
    const eased = this.flip * this.flip * (3 - 2 * this.flip)

    for (let i = 0; i < this.eyes.length; i++) {
      let goal = quat.quatIdentity()
      if (this.lookAtCamera && this.target) {
        const eye = this.eyes[i]
        const parent = eye.getSceneObject().getParent()
        const parentRot = parent ? parent.getTransform().getWorldRotation() : quat.quatIdentity()
        const toTarget = this.target.getTransform().getWorldPosition().sub(eye.getWorldPosition())
        if (toTarget.length > 0.001) {
          const dir = parentRot.invert().multiplyVec3(toTarget.normalize())
          goal = quat.rotationFromTo(this.restDir[i], dir)
          // Clamp to the allowed range.
          const angle = goal.getAngle()
          const max = this.maxAngle * MathUtils.DegToRad
          if (angle > max) goal = quat.slerp(quat.quatIdentity(), goal, max / angle)
        }
      }
      this.current[i] = quat.slerp(this.current[i], goal, k)
      const turn = quat.angleAxis(Math.PI * eased, this.flipAxes[i])
      this.eyes[i].setLocalRotation(this.current[i].multiply(turn).multiply(this.restLocal[i]))
    }
  }
}
