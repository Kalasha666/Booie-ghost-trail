import {InteractableManipulation, TransformEventArg} from "InteractionKit.lspkg/Components/Interaction/InteractableManipulation/InteractableManipulation"
import {Interactor, InteractorInputType} from "InteractionKit.lspkg/Core/Interactor/Interactor"
import {HandInputData} from "InteractionKit.lspkg/Providers/HandInputData/HandInputData"
import TrackedHand from "InteractionKit.lspkg/Providers/HandInputData/TrackedHand"

// Seconds of hand motion before the release searched for the throw speed.
const VELOCITY_WINDOW = 0.1

type Sample = {velocity: vec3; time: number}

/**
 * Grab and throw with real physics. Based on GrabbableObject.ts (ball) in Snap's
 * Spectacles sample "Throw Lab":
 *  - Grab: the body turns kinematic (dynamic = false); InteractableManipulation moves it.
 *  - While held: per-frame velocity of the index tip.
 *  - Release: dynamic = true, then addForce of
 *      handVelocity * handVelocityMultiplier + handForward * throwForce
 *    (handForward = where the index tip points; a near-still hand gets only the forward push).
 *
 * Differences from Throw Lab, found by testing:
 *  - Hand velocity is the fastest frame in the last VELOCITY_WINDOW s, not only the last frame:
 *    the hand slows down while the fingers open, so the last frame alone loses most of the throw.
 *  - ForceMode.VelocityChange instead of Impulse: the throw is in cm/s whatever the mass
 *    (Impulse gave ~74% of the speed with Mass = 1).
 *  - Keep the Physics Body damping at 0: even 0.1 stops a thrown object in the air.
 *
 * Without a tracked hand (the mouse in Preview) the object's own movement is used as the
 * hand velocity and the mouse ray as the forward direction.
 *
 * Needs, on the same object: a Physics Body, an Interactable with "Include Colliders In Physics"
 * on (so the body hits the floor) and InteractableManipulation.
 */
@component
export class PhysicsThrowController extends BaseScriptComponent {
  @input
  @hint("InteractableManipulation that moves the object")
  manipulation: InteractableManipulation

  @input
  @hint("Physics Body of the object")
  body: BodyComponent

  @input
  @hint("On = the object hangs in the air until it is first grabbed. Off = it falls from the start")
  floatUntilGrabbed: boolean = true

  @input
  @hint("Share of the hand velocity passed to the throw (Throw Lab ball: 0.3)")
  @widget(new SliderWidget(0, 3, 0.05))
  handVelocityMultiplier: number = 1

  @input
  @hint("Extra speed along the index finger on release, cm/s (Throw Lab ball: 150)")
  @widget(new SliderWidget(0, 1000, 10))
  throwForce: number = 150

  @input
  @hint("Falling this far (cm) below the start puts the object back at the start")
  @widget(new SliderWidget(50, 2000, 10))
  respawnDrop: number = 400

  @input
  @hint("Print the throw speed to the Logger on every release")
  debugLog: boolean = false

  private hands: TrackedHand[] = []
  private grabbedHand: TrackedHand | null = null
  private grabInteractor: Interactor | null = null
  private isHeld: boolean = false
  private previousPosition: vec3 | null = null
  private samples: Sample[] = []
  private startPosition: vec3 = vec3.zero()
  private startRotation: quat = quat.quatIdentity()

  onAwake(): void {
    this.createEvent("OnStartEvent").bind(() => this.onStart())
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
  }

  private onStart(): void {
    const handData = HandInputData.getInstance()
    this.hands = [handData.getHand("left"), handData.getHand("right")]

    const t = this.getSceneObject().getTransform()
    this.startPosition = t.getWorldPosition()
    this.startRotation = t.getWorldRotation()
    this.body.dynamic = !this.floatUntilGrabbed

    this.manipulation.onManipulationStart.add((e: TransformEventArg) => this.grab(e))
    this.manipulation.onManipulationEnd.add(() => this.release())
  }

  private onUpdate(): void {
    if (this.isHeld) {
      this.trackVelocity()
      return
    }
    const t = this.getSceneObject().getTransform()
    if (t.getWorldPosition().y < this.startPosition.y - this.respawnDrop) {
      this.respawn()
    }
  }

  private grab(e: TransformEventArg): void {
    this.isHeld = true
    this.body.dynamic = false
    this.grabInteractor = e.interactors.length > 0 ? e.interactors[0] : null
    this.grabbedHand = this.handOf(this.grabInteractor)
    this.previousPosition = null
    this.samples = []
  }

  private release(): void {
    this.isHeld = false
    this.body.dynamic = true
    this.throwObject()
    this.grabbedHand = null
    this.grabInteractor = null
  }

  /** Throw Lab throwBall(). */
  private throwObject(): void {
    const handVelocity = this.peakVelocity()
    const forward = this.throwForward()
    let throwVelocity = handVelocity.uniformScale(this.handVelocityMultiplier)
    if (throwVelocity.length < 2) {
      throwVelocity = forward.uniformScale(this.throwForce)
    } else {
      throwVelocity = throwVelocity.add(forward.uniformScale(this.throwForce))
    }
    this.body.addForce(throwVelocity, Physics.ForceMode.VelocityChange)

    if (this.debugLog) {
      print(
        `[Throw] ${this.getSceneObject().name} hand=${this.grabbedHand ? "tracked" : "none"} ` +
          `handSpeed=${handVelocity.length.toFixed(0)} throwSpeed=${throwVelocity.length.toFixed(0)} cm/s`
      )
    }
  }

  /** Per-frame velocity of the index tip (or of the object, without a tracked hand). */
  private trackVelocity(): void {
    const hand = this.grabbedHand
    const position =
      hand && hand.isTracked() ? hand.indexTip.position : this.getSceneObject().getTransform().getWorldPosition()
    const dt = getDeltaTime()
    const now = getTime()
    if (this.previousPosition && dt > 0) {
      this.samples.push({velocity: position.sub(this.previousPosition).uniformScale(1 / dt), time: now})
    }
    this.previousPosition = position
    while (this.samples.length > 0 && now - this.samples[0].time > VELOCITY_WINDOW) {
      this.samples.shift()
    }
  }

  /** The fastest frame of the last VELOCITY_WINDOW seconds. */
  private peakVelocity(): vec3 {
    let best = vec3.zero()
    for (const s of this.samples) {
      if (s.velocity.length > best.length) best = s.velocity
    }
    return best
  }

  private throwForward(): vec3 {
    const hand = this.grabbedHand
    if (hand && hand.isTracked()) {
      return hand.indexTip.rotation.multiplyVec3(vec3.forward())
    }
    const dir = this.grabInteractor ? this.grabInteractor.direction : null
    return dir ? dir.normalize() : vec3.zero()
  }

  private handOf(interactor: Interactor | null): TrackedHand | null {
    if (!interactor) return null
    if (interactor.inputType === InteractorInputType.LeftHand) return this.hands[0]
    if (interactor.inputType === InteractorInputType.RightHand) return this.hands[1]
    return null
  }

  private respawn(): void {
    this.body.clearMotion()
    const t = this.getSceneObject().getTransform()
    t.setWorldPosition(this.startPosition)
    t.setWorldRotation(this.startRotation)
    this.body.dynamic = !this.floatUntilGrabbed
  }
}
