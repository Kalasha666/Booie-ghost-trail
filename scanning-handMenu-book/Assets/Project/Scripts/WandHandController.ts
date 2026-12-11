import {Interactable} from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable"
import {InteractableManipulation} from "InteractionKit.lspkg/Components/Interaction/InteractableManipulation/InteractableManipulation"
import {HandInputData} from "InteractionKit.lspkg/Providers/HandInputData/HandInputData"
import TrackedHand, {PalmState} from "InteractionKit.lspkg/Providers/HandInputData/TrackedHand"
import {WandLineDrawer} from "./WandLineDrawer"

enum WandState {
  Free, // lies / hovers in the scene, waiting to be picked up
  Pulling, // flying into the hand
  Held, // in the hand
  Thrown, // flying away from the hand, slowing down until it hovers
}

/**
 * Keeps the wand in the user's hand.
 *
 * Grip "Fist": the wand lies across the closed fist and comes out between thumb and index,
 * tilted forward (like holding a real wand). Grip "Pinch": held like a pen, pointing along the hand.
 *
 * Mode "Always in hand": the wand flies into the hand as soon as the hand is tracked.
 * Mode "Pick up first": the wand waits in the scene until the hand comes close to it,
 * or the hand ray points at it and pinches. Then it flies into the hand (pullTime) and stays there.
 *
 * Throw: open the hand (flat palm) and swing it fast: the wand flies off in the swing direction,
 * slows down and hovers in the air, bobbing gently. Pick it up again as above.
 *
 * Drawing: "Motion" starts a stroke when the wand tip moves fast and ends it when the tip
 * slows down; "Pinch" draws while thumb and index are pinched.
 *
 * While the wand is in the hand (or flying to it) its Interactable and InteractableManipulation are
 * switched off, so the hand does not "grab" it again. When the hand is lost (or in the Lens Studio
 * Preview with the mouse) the wand stays where it was and works as before.
 */
@component
export class WandHandController extends BaseScriptComponent {
  @input
  @widget(new ComboBoxWidget([new ComboBoxItem("Right", "right"), new ComboBoxItem("Left", "left")]))
  @hint("Which hand holds the wand")
  handType: string = "right"

  @input
  @widget(new ComboBoxWidget([new ComboBoxItem("Always in hand", 0), new ComboBoxItem("Pick up first", 1)]))
  @hint("Always in hand: the wand flies into the hand as soon as it is tracked.\nPick up first: bring the hand to the wand or pinch it with the hand ray, then it stays in the hand.")
  mode: number = 1

  @input
  @hint("Pick up first: the wand is picked up when the hand is this close to it, cm")
  pickupRadius: number = 12

  @input
  @hint("Seconds the wand takes to fly into the hand from far away (0 = jump at once)")
  pullTime: number = 0.4

  @input
  @widget(new ComboBoxWidget([new ComboBoxItem("Fist", 0), new ComboBoxItem("Pinch (pen)", 1)]))
  @hint("How the wand sits in the hand")
  gripStyle: number = 0

  @input
  @hint("Fist: angle between the knuckle line and the wand, tilting it forward, degrees")
  fistTilt: number = 40

  @input
  @widget(new ComboBoxWidget([new ComboBoxItem("Motion", 0), new ComboBoxItem("Pinch", 1)]))
  @hint("Motion: the trail appears when the wand moves fast.\nPinch: the trail is drawn while thumb and index are pinched.")
  drawTrigger: number = 0

  @input
  @hint("Motion: the stroke starts when the tip moves faster than this, cm/s")
  startSpeed: number = 35

  @input
  @hint("Motion: the stroke ends when the tip is slower than this...")
  stopSpeed: number = 12

  @input
  @hint("...for this long, seconds")
  stillTime: number = 0.3

  @input
  @hint("Open the hand and swing it to throw the wand away; it then hovers in the air")
  throwEnabled: boolean = true

  @input
  @showIf("throwEnabled")
  @hint("The swing of the open hand must be faster than this, cm/s")
  throwSpeed: number = 120

  @input
  @showIf("throwEnabled")
  @hint("Wand speed = hand speed x this")
  throwBoost: number = 1.5

  @input
  @showIf("throwEnabled")
  @hint("How fast the flying wand slows down (higher = stops sooner; distance ~ speed / drag)")
  throwDrag: number = 3

  @input
  @showIf("throwEnabled")
  @hint("Spin while flying, degrees per cm/s of throw speed")
  throwSpin: number = 1.5

  @input
  @showIf("throwEnabled")
  @hint("After a throw the hand cannot pick the wand up by proximity for this long, seconds (the ray still works)")
  regrabDelay: number = 1

  @input
  @hint("Hovering after a throw: up-down bob amplitude, cm (0 = still)")
  hoverBob: number = 1

  @input
  @hint("Hovering after a throw: slow turn around world up, degrees per second")
  hoverSpin: number = 15

  @input
  @allowUndefined
  @hint("Line drawer on the wand")
  drawer: WandLineDrawer

  @input
  @allowUndefined
  @hint("Wand Interactable: disabled while the wand is in the hand")
  interactable: Interactable

  @input
  @allowUndefined
  @hint("Wand InteractableManipulation: disabled while the wand is in the hand")
  manipulation: InteractableManipulation

  @input
  @hint("Wand local axis that points to its tip")
  tipAxis: vec3 = new vec3(1, 0, 0)

  @input
  @hint("Distance from the grip point to the wand pivot along the wand, cm (more = wand sticks out further)")
  gripOffset: number = 6

  @input
  @hint("Extra offset of the grip point in hand space (x = to thumb, y = out of palm, z = along fingers), cm")
  gripShift: vec3 = new vec3(0, 0, 0)

  @input
  @hint("How fast the wand catches up with the hand (higher = stiffer, less smoothing)")
  followSpeed: number = 25

  private static readonly THROW_OPEN_TIME = 0.06 // palm must be flat this long before a swing counts
  private static readonly SETTLE_SPEED = 3 // cm/s: a thrown wand below this starts hovering

  private hand: TrackedHand
  private transform: Transform
  private state = WandState.Free
  private wantsHand = false // the wand belongs in the hand (picked up / Always in hand)
  // pull flight
  private pullFrom: vec3
  private pullFromRot: quat
  private pullT = 0
  private pullDur = 0
  // hand motion (grip point velocity) and throw
  private prevGrip: vec3 = null
  private handVel = vec3.zero()
  private flatFor = 0
  private velocity = vec3.zero()
  private spinAxis = vec3.up()
  private spinRate = 0 // degrees per second
  private noProximityUntil = 0
  // hover
  private hovering = false
  private hoverBase: vec3
  private hoverTime = 0
  private mouseHeld = false // grabbed through the Interactable without a tracked hand (Preview mouse)
  // motion trigger state
  private prevTip: vec3 = null
  private speed = 0
  private slowFor = 0

  onAwake() {
    this.transform = this.sceneObject.getTransform()
    this.wantsHand = this.mode === 0
    this.createEvent("OnStartEvent").bind(() => this.onStart())
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
  }

  private onStart() {
    // IK hand data must be read in OnStart, after IK has initialised.
    this.hand = HandInputData.getInstance().getHand(this.handType === "left" ? "left" : "right")

    this.hand.onPinchDown.add(() => {
      if (this.state === WandState.Held && this.drawTrigger === 1 && this.drawer) this.drawer.beginStroke()
    })
    // no state check here: a stroke begun in the hand must end even if the hand was lost meanwhile
    const pinchEnd = () => {
      if (this.drawTrigger === 1 && this.drawer) this.drawer.endStroke()
    }
    this.hand.onPinchUp.add(pinchEnd)
    this.hand.onPinchCancel.add(pinchEnd)

    if (this.interactable) {
      // grabbing the wand with this hand (direct or with the ray) picks it up
      this.interactable.onTriggerStart.add(() => {
        if (this.hand.isTracked()) {
          this.wantsHand = true
        } else {
          this.mouseHeld = true
        }
      })
      const release = () => {
        this.mouseHeld = false
        if (this.hovering) this.hoverBase = this.transform.getWorldPosition()
      }
      this.interactable.onTriggerEnd.add(release)
      this.interactable.onTriggerEndOutside.add(release)
      this.interactable.onTriggerCanceled.add(release)
    }
  }

  private onUpdate() {
    if (!this.hand) return
    const dt = getDeltaTime()
    const tracked = this.hand.isTracked()
    const pose = tracked ? this.computePose() : null
    this.updateHandVelocity(pose, dt)

    switch (this.state) {
      case WandState.Free:
        this.updateFree(pose, dt)
        break
      case WandState.Pulling:
        if (!pose) this.setState(WandState.Free)
        else this.updatePull(pose, dt)
        break
      case WandState.Held:
        if (!pose) this.setState(WandState.Free)
        else this.updateHeld(pose, dt)
        break
      case WandState.Thrown:
        this.updateThrown(dt)
        break
    }
  }

  // ---------- states ----------

  private updateFree(pose: {pos: vec3; rot: quat; grip: vec3} | null, dt: number) {
    if (pose) {
      const near = pose.grip.distance(this.transform.getWorldPosition()) < this.pickupRadius
      if (this.mode === 1 && !this.wantsHand && near && getTime() >= this.noProximityUntil) {
        this.wantsHand = true
        print("WandHandController: wand picked up")
      }
      if (this.wantsHand) {
        this.startPull(pose)
        return
      }
    }
    if (this.hovering && !this.mouseHeld) {
      this.hoverTime += dt
      const bob = Math.sin(this.hoverTime * Math.PI) * this.hoverBob // one bob every 2 s
      this.transform.setWorldPosition(this.hoverBase.add(vec3.up().uniformScale(bob)))
      if (this.hoverSpin !== 0) {
        const turn = quat.angleAxis((this.hoverSpin * dt * Math.PI) / 180, vec3.up())
        this.transform.setWorldRotation(turn.multiply(this.transform.getWorldRotation()))
      }
    }
  }

  private startPull(pose: {pos: vec3}) {
    this.pullFrom = this.transform.getWorldPosition()
    this.pullFromRot = this.transform.getWorldRotation()
    this.pullT = 0
    // a short way takes a shorter time
    const k = Math.min(1, Math.max(0.3, this.pullFrom.distance(pose.pos) / 40))
    this.pullDur = this.pullTime * k
    this.setState(WandState.Pulling)
  }

  private updatePull(pose: {pos: vec3; rot: quat}, dt: number) {
    this.pullT += dt
    const t = this.pullDur > 0 ? Math.min(1, this.pullT / this.pullDur) : 1
    const e = 1 - Math.pow(1 - t, 3) // ease out: fast start, soft landing
    this.transform.setWorldPosition(vec3.lerp(this.pullFrom, pose.pos, e))
    this.transform.setWorldRotation(quat.slerp(this.pullFromRot, pose.rot, e))
    if (t >= 1) this.setState(WandState.Held)
  }

  private updateHeld(pose: {pos: vec3; rot: quat}, dt: number) {
    const t = 1 - Math.exp(-this.followSpeed * dt)
    this.transform.setWorldPosition(vec3.lerp(this.transform.getWorldPosition(), pose.pos, t))
    this.transform.setWorldRotation(quat.slerp(this.transform.getWorldRotation(), pose.rot, t))

    if (this.checkThrow(dt)) return
    if (this.drawTrigger === 0) this.updateMotionTrigger()
  }

  private updateThrown(dt: number) {
    const pos = this.transform.getWorldPosition().add(this.velocity.uniformScale(dt))
    this.transform.setWorldPosition(pos)
    if (this.spinRate > 0) {
      const turn = quat.angleAxis((this.spinRate * dt * Math.PI) / 180, this.spinAxis)
      this.transform.setWorldRotation(turn.multiply(this.transform.getWorldRotation()))
    }
    const damp = Math.exp(-Math.max(0.1, this.throwDrag) * dt)
    this.velocity = this.velocity.uniformScale(damp)
    this.spinRate *= damp
    if (this.velocity.length < WandHandController.SETTLE_SPEED) {
      this.hovering = true
      this.hoverBase = pos
      this.hoverTime = 0
      this.setState(WandState.Free)
      print("WandHandController: wand hovers")
    }
  }

  // ---------- throw ----------

  private updateHandVelocity(pose: {grip: vec3} | null, dt: number) {
    if (!pose || dt <= 0) {
      this.prevGrip = null
      this.handVel = vec3.zero()
      return
    }
    if (this.prevGrip) {
      const v = pose.grip.sub(this.prevGrip).uniformScale(1 / dt)
      this.handVel = vec3.lerp(this.handVel, v, Math.min(1, dt * 20)) // light smoothing against jitter
    }
    this.prevGrip = pose.grip
  }

  // Open hand + fast swing while holding the wand: throw it.
  private checkThrow(dt: number): boolean {
    if (!this.throwEnabled) return false
    // pinching keeps middle and ring straight too: never throw while pinching or drawing
    const open =
      this.hand.palmState === PalmState.Flat && !this.hand.isPinching() && !(this.drawer && this.drawer.isDrawing)
    this.flatFor = open ? this.flatFor + dt : 0
    if (this.flatFor < WandHandController.THROW_OPEN_TIME) return false
    const speed = this.handVel.length
    if (speed < this.throwSpeed) return false

    this.velocity = this.handVel.uniformScale(this.throwBoost)
    let axis = this.handVel.cross(vec3.up())
    this.spinAxis = axis.length < 0.001 ? vec3.right() : axis.normalize()
    this.spinRate = speed * this.throwSpin
    this.wantsHand = false
    this.noProximityUntil = getTime() + this.regrabDelay
    this.setState(WandState.Thrown)
    print("WandHandController: wand thrown (" + speed.toFixed(0) + " cm/s)")
    return true
  }

  // ---------- drawing ----------

  // Starts / ends strokes from the speed of the wand tip.
  private updateMotionTrigger() {
    if (!this.drawer || !this.drawer.tip) return
    const dt = getDeltaTime()
    const tip = this.drawer.tip.getTransform().getWorldPosition()
    if (this.prevTip && dt > 0) {
      const v = tip.distance(this.prevTip) / dt
      this.speed += (v - this.speed) * Math.min(1, dt * 15) // light smoothing against tracking jitter
    }
    this.prevTip = tip

    if (!this.drawer.isDrawing) {
      if (this.speed > this.startSpeed) {
        this.drawer.beginStroke()
        this.slowFor = 0
      }
    } else if (this.speed < this.stopSpeed) {
      this.slowFor += dt
      if (this.slowFor >= this.stillTime) this.drawer.endStroke()
    } else {
      this.slowFor = 0
    }
  }

  // ---------- helpers ----------

  /** True while the wand is in the hand, flies into it, or is dragged with the mouse. */
  isInHand(): boolean {
    return this.state === WandState.Held || this.state === WandState.Pulling || this.mouseHeld
  }

  /** True while the wand still flies after a throw. */
  isThrown(): boolean {
    return this.state === WandState.Thrown
  }

  /** Puts the wand at `position`, hovering there until it is picked up (e.g. back over the tree). */
  placeAt(position: vec3) {
    this.setState(WandState.Free)
    this.velocity = vec3.zero()
    this.spinRate = 0
    this.transform.setWorldPosition(position)
    this.hovering = true
    this.hoverBase = position
    this.hoverTime = 0
  }

  private setState(s: WandState) {
    if (s === this.state) return
    const wasHeld = this.state === WandState.Held
    this.state = s
    this.speed = 0
    this.slowFor = 0
    this.prevTip = null
    this.flatFor = 0
    if (s === WandState.Pulling || s === WandState.Held) this.hovering = false
    // the hand holds (or is pulling) the wand: stop IK from grabbing / dragging it
    const interactive = s === WandState.Free
    if (this.interactable) this.interactable.enabled = interactive
    if (this.manipulation) this.manipulation.enabled = interactive
    // end any open stroke on every change: when the Interactable is switched off just above,
    // a stroke it started would never get its trigger-end event
    if (this.drawer) this.drawer.endStroke()
    if (s === WandState.Held) print("WandHandController: wand in " + this.handType + " hand")
    else if (wasHeld && s === WandState.Free) print("WandHandController: wand left in place (hand not tracked)")
  }

  private computePose(): {pos: vec3; rot: quat; grip: vec3} | null {
    const h = this.hand
    const wrist = h.wrist.position
    const middleK = h.middleKnuckle.position

    // hand frame, same as IK TrackedHand: right = towards the thumb side, forward = along the fingers
    let fwd = middleK.sub(wrist)
    if (fwd.length < 0.001) return null
    fwd = fwd.normalize()
    let side = h.indexKnuckle.position.sub(h.pinkyKnuckle.position)
    side = side.sub(fwd.uniformScale(side.dot(fwd)))
    if (side.length < 0.001) return null
    side = side.normalize()
    // IK: up = right x forward faces out of the palm for the right hand, into it for the left
    const palm = side.cross(fwd).normalize().uniformScale(this.handType === "left" ? -1 : 1)

    let grip: vec3
    let dir: vec3
    if (this.gripStyle === 0) {
      // Fist: the wand lies in the curled fingers along the knuckle line,
      // leaves the fist between thumb and index and is tilted forward
      grip = vec3.lerp(middleK, wrist, 0.25).add(palm.uniformScale(2.5))
      const a = (this.fistTilt * Math.PI) / 180
      dir = side.uniformScale(Math.cos(a)).add(fwd.uniformScale(Math.sin(a))).normalize()
    } else {
      // Pinch (pen): between thumb and index knuckles, pointing along the hand
      grip = vec3.lerp(h.indexKnuckle.position, h.thumbKnuckle.position, 0.5)
      dir = fwd
    }
    grip = grip
      .add(side.uniformScale(this.gripShift.x))
      .add(palm.uniformScale(this.gripShift.y))
      .add(fwd.uniformScale(this.gripShift.z))

    // rotation that maps the wand's local tip axis onto `dir` and a local side axis onto the palm normal
    // (lookAt(dir) * lookAt(axis)^-1 does not depend on lookAt's own axis convention)
    const axis = this.tipAxis.length < 0.001 ? vec3.right() : this.tipAxis.normalize()
    let up = palm.sub(dir.uniformScale(palm.dot(dir)))
    up = up.length < 0.001 ? fwd : up.normalize()
    const localFrame = quat.lookAt(axis, WandHandController.anyPerpendicular(axis))
    const handFrame = quat.lookAt(dir, up)
    const rot = handFrame.multiply(localFrame.invert())

    return {pos: grip.add(dir.uniformScale(this.gripOffset)), rot: rot, grip: grip}
  }

  private static anyPerpendicular(v: vec3): vec3 {
    const other = Math.abs(v.y) < 0.9 ? vec3.up() : vec3.forward()
    return v.cross(other).normalize()
  }
}
