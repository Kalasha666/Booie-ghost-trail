import {InteractableManipulation} from "InteractionKit.lspkg/Components/Interaction/InteractableManipulation/InteractableManipulation"
import {ThrowController} from "./ThrowController"

// Keeps the character between Min Distance and Max Distance from the viewer: when the viewer walks
// further away, the character floats after them up to Max Distance; when the viewer comes closer
// than Min Distance, it floats back to Min Distance.
//
// Distances are measured flat (along the floor), and the character keeps its own height,
// so it does not sink or rise when the viewer looks up or down.
// While the character is held (InteractableManipulation) or still gliding after a throw
// (ThrowController) this script waits, so it never fights the hand.

@component
export class FollowCameraController extends BaseScriptComponent {
  @input
  @hint("The viewer: Camera Object")
  target: SceneObject

  @input
  @hint("Off = the character stays where it is")
  followCamera: boolean = true

  @input
  @hint("Farthest the character stays from the viewer (cm, along the floor). Further = it floats after them, up to this distance")
  @widget(new SliderWidget(30, 1000, 5))
  maxDistance: number = 150

  @input
  @hint("On = when the viewer comes closer than Min Distance, the character floats back")
  keepAway: boolean = true

  @input
  @showIf("keepAway")
  @hint("Closest the character lets the viewer come (cm, along the floor). Closer = it floats back, to this distance. Keep it smaller than Max Distance")
  @widget(new SliderWidget(10, 300, 5))
  minDistance: number = 60

  @input
  @hint("Top speed of the float, cm per second")
  @widget(new SliderWidget(10, 300, 5))
  maxSpeed: number = 60

  @input
  @hint("Seconds to reach top speed and to slow down. Higher = softer start and stop")
  @widget(new SliderWidget(0.05, 3, 0.05))
  easeTime: number = 0.6

  @input
  @allowUndefined
  @hint("InteractableManipulation of the character: no following while it is held. Empty = ignore")
  manipulation: InteractableManipulation

  @input
  @allowUndefined
  @hint("ThrowController of the character: no following while it glides after a throw. Empty = ignore")
  throwController: ThrowController

  @input
  @hint("Seconds to wait after the character is let go before it may follow again")
  @widget(new SliderWidget(0, 5, 0.1))
  resumeDelay: number = 1

  private mode = 0 // 0 = resting, 1 = floating toward the viewer, -1 = floating away
  private speed = 0 // current float speed, cm/s
  private held = false
  private releaseTime = -100
  private hurried = false // skip the resume delay for the next move

  /** Starts the next move at once, without waiting Resume Delay (e.g. right after a tap). */
  hurry() {
    this.hurried = true
  }

  onAwake() {
    this.createEvent("OnStartEvent").bind(() => this.onStart())
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
  }

  private onStart() {
    if (this.manipulation) {
      this.manipulation.onManipulationStart.add(() => {
        this.held = true
        this.mode = 0
        this.speed = 0
      })
      this.manipulation.onManipulationEnd.add(() => {
        this.held = false
        this.releaseTime = getTime()
      })
    }
  }

  private onUpdate() {
    if (!this.followCamera || !this.target) return
    if (this.held) return
    if (!this.hurried && getTime() - this.releaseTime < this.resumeDelay) return
    if (this.throwController && this.throwController.isGlidingNow()) return

    const dt = getDeltaTime()
    const t = this.getTransform()
    const pos = t.getWorldPosition()
    const cam = this.target.getTransform().getWorldPosition()

    // Flat direction from the viewer to the character.
    let flat = new vec3(pos.x - cam.x, 0, pos.z - cam.z)
    const distance = flat.length
    if (distance < 0.001) {
      // Right on top of the viewer: move away in front of them (the camera looks along -forward).
      const f = this.target.getTransform().forward
      flat = new vec3(-f.x, 0, -f.z)
      if (flat.length < 0.001) flat = new vec3(0, 0, -1)
    }
    const away = flat.normalize()

    // Start moving when out of range (by more than 1 cm, so it doesn't twitch at the edge);
    // it stops back at the edge it crossed.
    if (this.mode === 0) {
      if (distance > this.maxDistance + 1) this.mode = 1
      else if (this.keepAway && distance < this.minDistance - 1) this.mode = -1
      else {
        this.hurried = false
        return
      }
    }
    const goal = this.mode === 1 ? this.maxDistance : this.minDistance
    const remaining = Math.abs(distance - goal)
    // Done when it reached the stop distance (or passed it, e.g. the viewer stepped in).
    const passed = this.mode === 1 ? distance <= goal : distance >= goal
    if (passed || remaining <= 0.5) {
      this.mode = 0
      this.hurried = false
      this.speed = 0
      return
    }

    // Speed up to maxSpeed, and slow down so it stops right at the goal.
    const accel = this.maxSpeed / Math.max(this.easeTime, 0.01)
    const brakeSpeed = Math.sqrt(2 * accel * remaining)
    this.speed = Math.min(this.speed + accel * dt, this.maxSpeed, brakeSpeed)
    const step = Math.min(this.speed * dt, remaining)

    // mode 1 = toward the viewer, -1 = away from them.
    t.setWorldPosition(pos.add(away.uniformScale(-this.mode * step)))
  }
}
