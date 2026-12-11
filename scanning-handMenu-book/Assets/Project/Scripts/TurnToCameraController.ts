import {InteractableManipulation} from "InteractionKit.lspkg/Components/Interaction/InteractableManipulation/InteractableManipulation"

// Turns the whole character to face the viewer, around the vertical axis only (it stays upright).
//
// Works together with EyeLookController: small offsets are handled by the eyes alone; the body
// starts turning only when the viewer is more than Dead Zone degrees off to the side, then turns
// until it faces the viewer again.
// While the character is held (InteractableManipulation) this script does nothing, so it never
// fights the hand; after release it waits Resume Delay seconds, then turns back to the viewer and
// eases any tilt left by the hand back to upright.

@component
export class TurnToCameraController extends BaseScriptComponent {
  @input
  @hint("The viewer: Camera Object")
  target: SceneObject

  @input
  @hint("Off = the character keeps its rotation")
  turnToCamera: boolean = true

  @input
  @hint("Direction the face looks in rest pose, in the local space of this object. +Z for this model")
  faceForward: vec3 = new vec3(0, 0, 1)

  @input
  @hint("The body starts turning when the viewer is further off to the side than this, degrees. 0 = always follow")
  @widget(new SliderWidget(0, 90, 1))
  deadZone: number = 20

  @input
  @hint("How quickly the body turns. Lower = slower, softer")
  @widget(new SliderWidget(0.5, 10, 0.1))
  turnSpeed: number = 2

  @input
  @hint("Fastest turn, degrees per second")
  @widget(new SliderWidget(10, 360, 5))
  maxTurnRate: number = 120

  @ui.group_start("While held")
  @input
  @allowUndefined
  @hint("InteractableManipulation of the character. Empty = always turn")
  manipulation: InteractableManipulation

  @input
  @hint("Seconds to wait after release before turning back to the viewer")
  @widget(new SliderWidget(0, 5, 0.1))
  resumeDelay: number = 1
  @ui.group_end

  private transform: Transform
  private isHeld = false
  private waitTime = 0
  private turning = false

  onAwake() {
    this.transform = this.getTransform()
    this.createEvent("OnStartEvent").bind(() => this.onStart())
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
  }

  private onStart() {
    if (!this.manipulation) return
    this.manipulation.onManipulationStart.add(() => {
      this.isHeld = true
    })
    this.manipulation.onManipulationEnd.add(() => {
      this.isHeld = false
      this.waitTime = this.resumeDelay
      this.turning = true // after a release always settle: face the viewer and stand upright
    })
  }

  private onUpdate() {
    if (!this.turnToCamera || !this.target || this.isHeld) return
    const dt = getDeltaTime()
    if (this.waitTime > 0) {
      this.waitTime -= dt
      return
    }

    // Horizontal direction to the viewer.
    const toTarget = this.target.getTransform().getWorldPosition().sub(this.transform.getWorldPosition())
    const flat = new vec3(toTarget.x, 0, toTarget.z)
    if (flat.length < 0.01) return

    // Goal: upright, face forward pointing at the viewer.
    const ff = this.faceForward
    const yaw = Math.atan2(flat.x, flat.z) - Math.atan2(ff.x, ff.z)
    const goal = quat.angleAxis(yaw, vec3.up())

    const current = this.transform.getWorldRotation()
    const error = quat.angleBetween(current, goal) * MathUtils.RadToDeg

    // Hysteresis: start beyond the dead zone, stop once facing the viewer.
    if (!this.turning && error > this.deadZone) this.turning = true
    if (this.turning && error < 0.5) this.turning = false
    if (!this.turning) return

    // Exponential ease, capped at maxTurnRate.
    let t = 1 - Math.exp(-this.turnSpeed * dt)
    const maxStep = this.maxTurnRate * dt
    if (error * t > maxStep) t = maxStep / error
    this.transform.setWorldRotation(quat.slerp(current, goal, t))
  }
}
