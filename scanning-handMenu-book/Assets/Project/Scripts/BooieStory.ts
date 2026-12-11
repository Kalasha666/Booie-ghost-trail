// Booie's story ("Booie_Christmas_Magic_Production_Script.pdf", 12 steps): plays the body cues of each step
// and tells other systems what happens, so they can play sounds, show props and effects.
//
// Triggers that come from other systems (call them on this component, from TS or JS):
//   logoPushed()           01 -> Booie appears (ANIM_01), then introduces himself (02, ANIM_02, holds listening pose)
//   nameDetected()         02 -> happy reaction (03), then the scanning step (04)
//   pointAtRoom()          04 -> the scan starts: Booie points at the room (ANIM_04)
//   scanComplete()         04 -> gift reveal (05)
//   giftGrabbed()          05 -> moves aside (06)
//   giftLanded()           06 -> tree reveal (07): the tree plays its own animation
//   treeGrown()            07 -> excited spin (08), then offers the toys (09)
//   worldReady()           09 / 12 -> star activation (10); the star is touched at Star Frame -> world transformation (11)
//   worldTransitionDone()  11 -> after Reoffer Delay seconds offers the toys again (12), then waits for worldReady()
// A trigger that comes before its step (e.g. scanComplete() while Booie still introduces himself) waits in a queue
// and fires when its step is reached; one that comes late is ignored (printed to the Logger).
// Features (group 'Features'): steps whose system is not built yet are skipped. No logo: Booie appears at start().
// No voice input: no introduction (02, 03), straight to the scan. No gift: after the scan straight to waiting for the tree.
//
// Events (addListener): {type, name}
//   "step"   - a step starts: "01_MEET_BOOIE" ... "12_ANOTHER_WORLD"
//   "sound"  - a sound to play: voiceover "VO_01_INTRODUCTION" ... "VO_08_ANOTHER_TOYS" (names from the script),
//              effects "SFX_01_APPEARANCE" ... (see SOUNDS below). The sound manager subscribes to these.
//   "moment" - something other systems wait for: LISTENING (turn voice input on), GIFT_READY (gift can be grabbed),
//              TREE_REVEAL (play the tree), TOYS_SHOW (show the three toys), STAR_TOUCH (start the world transition).

import {GhostAnimator} from "./GhostAnimator"

export type StoryEvent = {type: "step" | "sound" | "moment"; name: string}
export type StoryListener = (event: StoryEvent) => void

export const STEPS = {
  MEET: "01_MEET_BOOIE",
  INTRODUCTION: "02_INTRODUCTION",
  CONNECTION: "03_PERSONAL_CONNECTION",
  SET_UP_MAGIC: "04_SET_UP_MAGIC",
  GIFT: "05_SPECIAL_GIFT",
  THROW: "06_THROW_GIFT",
  TREE: "07_TREE_REVEAL",
  DISCOVER: "08_DISCOVER_MAGIC",
  CHOOSE_WORLD: "09_CHOOSE_WORLD",
  WISH: "10_CHRISTMAS_WISH",
  TRANSFORMATION: "11_WORLD_TRANSFORMATION",
  ANOTHER_WORLD: "12_ANOTHER_WORLD",
}

// Voiceover ids are from the script; the script names no effect ids, these follow the step numbers.
export const SOUNDS = {
  SFX_01_APPEARANCE: "SFX_01_APPEARANCE", // magical appearance, soft pop, flying whoosh
  VO_01_INTRODUCTION: "VO_01_INTRODUCTION", // "Hi, I'm Booie! What's your name?"
  VO_02_MAGIC_TRICKS: "VO_02_MAGIC_TRICKS", // "Would you like to see some magic tricks? ..."
  SFX_04_SCANNING: "SFX_04_SCANNING", // subtle scanning sounds (placement feedback belongs to the scan UI)
  VO_03_SPECIAL_GIFT: "VO_03_SPECIAL_GIFT", // "Phew! I have a present for you!"
  SFX_05_GIFT_REVEAL: "SFX_05_GIFT_REVEAL", // magical gift reveal
  VO_04_THROWING_GIFT: "VO_04_THROWING_GIFT", // "Try throwing it and let's see what happens!"
  SFX_06_GIFT_PICKUP: "SFX_06_GIFT_PICKUP", // gift pickup feedback and subtle flight sound
  SFX_07_TREE_REVEAL: "SFX_07_TREE_REVEAL", // gift opening, magical growth, reveal chime
  VO_05_DISCOVER_MAGIC: "VO_05_DISCOVER_MAGIC", // "Oh, it's beautiful! ..."
  SFX_08_MAGIC_CHIME: "SFX_08_MAGIC_CHIME", // playful magical chime
  VO_06_CHOOSE_TOY: "VO_06_CHOOSE_TOY", // "Pick a magical toy!"
  SFX_09_TOYS_APPEAR: "SFX_09_TOYS_APPEAR", // ornament appearance (hover / selection feedback belongs to the toys)
  VO_07_CHRISTMAS_WISH: "VO_07_CHRISTMAS_WISH", // "We have one more thing! It's YOUR Christmas wish!"
  SFX_10_STAR_ACTIVATION: "SFX_10_STAR_ACTIVATION", // magical energy buildup and star activation
  SFX_11_WORLD_TRANSFORMATION: "SFX_11_WORLD_TRANSFORMATION", // cinematic transformation, ambience
  VO_08_ANOTHER_TOYS: "VO_08_ANOTHER_TOYS", // "Let's try another magical toy!"
  SFX_12_TOYS_RESET: "SFX_12_TOYS_RESET", // ornament disappearance and appearance
}

const TRIGGERS = [
  "logoPushed",
  "nameDetected",
  "scanComplete",
  "giftGrabbed",
  "giftLanded",
  "treeGrown",
  "worldReady",
  "worldTransitionDone",
] as const
type Trigger = (typeof TRIGGERS)[number]

const STEP_ORDER = Object.keys(STEPS).map((k) => (STEPS as any)[k] as string)

@component
export class BooieStory extends BaseScriptComponent {
  @input
  @hint("GhostAnimator of Booie")
  animator: GhostAnimator

  @input
  @hint("Start the story (step 01, waiting for the logo) when the lens starts. Off = call start()")
  autoStart: boolean = false

  @input
  @allowUndefined
  @hint("Booie's visible body: hidden until the logo is pushed. Empty = always visible")
  body: SceneObject

  @input
  @allowUndefined
  @hint("The viewer: Camera Object. Booie appears in front of it. Empty = he appears where he is")
  camera: SceneObject

  @input
  @hint("How far in front of the viewer Booie appears, cm (along the floor)")
  @widget(new SliderWidget(20, 200, 5))
  appearDistance: number = 60

  @input
  @hint("Height of Booie's pivot against the viewer's eyes when he appears, cm. Negative = lower")
  @widget(new SliderWidget(-100, 50, 5))
  appearHeight: number = -15

  @input
  @hint("Frame of ANIM_10 where Booie touches the star (STAR_TOUCH, step 11)")
  @widget(new SliderWidget(1255, 1420, 1))
  starFrame: number = 1380

  @input
  @hint("Seconds after the world transition before Booie offers the toys again (step 12)")
  @widget(new SliderWidget(0, 20, 0.5))
  reofferDelay: number = 5

  @input
  @hint("While waiting for the scan, ANIM_04 plays again (without a voice line) after this many seconds of Idle. 0 = once")
  @widget(new SliderWidget(0, 30, 0.5))
  scanRepeat: number = 6

  @ui.group_start("Features")
  @input
  @hint("A logo calls logoPushed(). Off: Booie appears (ANIM_01) as soon as the story starts")
  hasLogo: boolean = false

  @input
  @hint("Voice input calls nameDetected(). Off: steps 02-03 (introduction, happy reaction) are skipped")
  hasVoiceInput: boolean = false

  @input
  @hint("A gift calls giftGrabbed() and giftLanded(). Off: steps 05-06 are skipped, after the scan Booie waits for treeGrown()")
  hasGift: boolean = false
  @ui.group_end

  @ui.group_start("Test")
  @input
  @hint("Start the story on launch and fire every trigger by itself, Simulate Delay seconds after it is awaited; all steps play, Features are ignored")
  simulate: boolean = false

  @input
  @widget(new SliderWidget(0.5, 10, 0.5))
  simulateDelay: number = 2

  @input
  @hint("Print steps, sounds and moments to the Logger")
  log: boolean = true
  @ui.group_end

  private step = ""
  private stepId = 0 // changes with every step, so late callbacks of an old step do nothing
  private waiting: Trigger | null = null
  private listeners: StoryListener[] = []
  private started = false
  private scanIdle = 0
  private isPointing = false // ANIM_04 was started for this scan (pointAtRoom())
  private pending: Trigger[] = [] // triggers that came before their step

  onAwake() {
    if (!this.animator) {
      print("BooieStory: set Animator")
      return
    }
    this.animator.at("ANIM_10_STAR_ACTIVATION", this.starFrame, () => {
      if (this.step === STEPS.WISH) this.enterTransformation()
    })
    this.createEvent("OnStartEvent").bind(() => {
      if (this.autoStart || this.simulate) this.start()
    })
    this.createEvent("UpdateEvent").bind(() => this.onUpdate(getDeltaTime()))
  }

  // ---- API ----

  /** Starts (or restarts) the story at step 01: Booie hidden, waiting for logoPushed(). */
  start() {
    this.started = true
    this.pending = []
    this.setBodyVisible(false)
    this.enter(STEPS.MEET)
    this.waitFor("logoPushed")
    // No logo: appear right away (next frame, so the animator has started).
    if (!this.hasLogo && !this.simulate) {
      const id = this.stepId
      this.delay(0, () => this.fire("logoPushed", id))
    }
  }

  addListener(listener: StoryListener) {
    this.listeners.push(listener)
  }

  removeListener(listener: StoryListener) {
    this.listeners = this.listeners.filter((l) => l !== listener)
  }

  getStep(): string {
    return this.step
  }

  /** True once the story reached `step` (one of STEPS) or a later one. */
  hasReached(step: string): boolean {
    return STEP_ORDER.indexOf(this.step) >= STEP_ORDER.indexOf(step)
  }

  /** The trigger the story waits for now, or "". */
  getWaiting(): string {
    return this.waiting || ""
  }

  /** The scan starts: Booie points at the room (ANIM_04) while the invitation is spoken. Only at step 04. */
  pointAtRoom() {
    if (this.step !== STEPS.SET_UP_MAGIC || this.waiting !== "scanComplete") return
    this.sound(SOUNDS.VO_02_MAGIC_TRICKS)
    this.sound(SOUNDS.SFX_04_SCANNING)
    this.animator.play("ANIM_04_SCANNING")
    this.scanIdle = 0
    this.isPointing = true
  }

  logoPushed() {
    if (!this.accept("logoPushed")) return
    this.placeInFrontOfViewer()
    this.setBodyVisible(true)
    this.sound(SOUNDS.SFX_01_APPEARANCE)
    this.playThen("ANIM_01_APPEARANCE", () => {
      if (this.hasVoiceInput || this.simulate) this.enterIntroduction()
      else this.enterSetUpMagic()
    })
  }

  nameDetected() {
    if (!this.accept("nameDetected")) return
    this.enter(STEPS.CONNECTION)
    this.playThen("ANIM_03_HAPPY_REACTION", () => this.enterSetUpMagic())
  }

  scanComplete() {
    if (!this.accept("scanComplete")) return
    // The scan is over: stop pointing at the room (ANIM_04 may still be playing or repeating).
    if (this.animator.getCurrent() === "ANIM_04_SCANNING") this.animator.playIdle()
    if (!this.hasGift && !this.simulate) {
      this.enter(STEPS.TREE) // no gift to reveal or throw: wait for the tree
      this.waitFor("treeGrown")
      return
    }
    this.enter(STEPS.GIFT)
    this.sound(SOUNDS.VO_03_SPECIAL_GIFT)
    this.sound(SOUNDS.SFX_05_GIFT_REVEAL)
    this.playThen("ANIM_05_GIFT_REVEAL", () => {
      this.moment("GIFT_READY")
      this.waitFor("giftGrabbed")
    })
  }

  giftGrabbed() {
    if (!this.accept("giftGrabbed")) return
    this.enter(STEPS.THROW)
    this.sound(SOUNDS.VO_04_THROWING_GIFT)
    this.sound(SOUNDS.SFX_06_GIFT_PICKUP)
    this.animator.play("ANIM_06_MOVE_ASIDE")
    this.waitFor("giftLanded")
  }

  giftLanded() {
    if (!this.accept("giftLanded")) return
    this.enter(STEPS.TREE)
    this.sound(SOUNDS.SFX_07_TREE_REVEAL)
    this.moment("TREE_REVEAL")
    this.waitFor("treeGrown")
  }

  treeGrown() {
    if (!this.accept("treeGrown")) return
    this.enter(STEPS.DISCOVER)
    this.sound(SOUNDS.VO_05_DISCOVER_MAGIC)
    this.sound(SOUNDS.SFX_08_MAGIC_CHIME)
    this.playThen("ANIM_08_EXCITED_SPIN", () => this.enterOffer(STEPS.CHOOSE_WORLD))
  }

  worldReady() {
    if (!this.accept("worldReady")) return
    this.enter(STEPS.WISH)
    this.sound(SOUNDS.VO_07_CHRISTMAS_WISH)
    this.sound(SOUNDS.SFX_10_STAR_ACTIVATION)
    this.animator.play("ANIM_10_STAR_ACTIVATION") // the star frame marker moves on to step 11
  }

  worldTransitionDone() {
    if (!this.accept("worldTransitionDone")) return
    const id = this.stepId
    this.delay(this.reofferDelay, () => {
      if (id === this.stepId) this.enterOffer(STEPS.ANOTHER_WORLD)
    })
  }

  // ---- steps that start by themselves ----

  private enterIntroduction() {
    this.enter(STEPS.INTRODUCTION)
    this.sound(SOUNDS.VO_01_INTRODUCTION)
    // ANIM_02 holds its last frame (listening pose); voice input starts after the line.
    this.playThen("ANIM_02_INTRODUCTION_LISTENING", () => {
      this.moment("LISTENING")
      this.waitFor("nameDetected")
    })
  }

  private enterSetUpMagic() {
    this.enter(STEPS.SET_UP_MAGIC)
    // The room is already there (restored from the last session): nothing to scan, no invitation.
    if (this.pending.indexOf("scanComplete") >= 0) {
      this.waitFor("scanComplete")
      return
    }
    this.waitFor("scanComplete")
    // Booie points at the room together with the scan invitation (pointAtRoom(), called when the scan starts).
    if (this.simulate) this.pointAtRoom()
  }

  private enterOffer(step: string) {
    this.enter(step)
    if (step === STEPS.ANOTHER_WORLD) {
      this.sound(SOUNDS.VO_08_ANOTHER_TOYS)
      this.sound(SOUNDS.SFX_12_TOYS_RESET)
    } else {
      this.sound(SOUNDS.VO_06_CHOOSE_TOY)
      this.sound(SOUNDS.SFX_09_TOYS_APPEAR)
    }
    this.moment("TOYS_SHOW")
    this.animator.play("ANIM_09_OFFER_SELECTION")
    this.waitFor("worldReady")
  }

  private enterTransformation() {
    this.enter(STEPS.TRANSFORMATION)
    this.sound(SOUNDS.SFX_11_WORLD_TRANSFORMATION)
    this.moment("STAR_TOUCH")
    this.waitFor("worldTransitionDone")
  }

  // ---- helpers ----

  private onUpdate(dt: number) {
    // Waiting for the scan: Booie keeps pointing at the room now and then.
    if (this.step !== STEPS.SET_UP_MAGIC || !this.isPointing || this.scanRepeat <= 0) return
    if (this.animator.isBusy()) {
      this.scanIdle = 0
      return
    }
    this.scanIdle += dt
    if (this.scanIdle >= this.scanRepeat) {
      this.scanIdle = 0
      this.animator.play("ANIM_04_SCANNING")
    }
  }

  private enter(step: string) {
    this.isPointing = false
    this.step = step
    this.stepId++
    this.waiting = null
    this.emit({type: "step", name: step})
  }

  /** Plays a cue and calls `next` when it ends, unless the story moved on meanwhile. */
  private playThen(cue: string, next: () => void) {
    const id = this.stepId
    this.animator.play(cue).then((done) => {
      if (done && id === this.stepId) next()
    })
  }

  private waitFor(trigger: Trigger) {
    this.waiting = trigger
    const id = this.stepId
    const queued = this.pending.indexOf(trigger)
    if (queued >= 0) {
      this.pending.splice(queued, 1)
      if (this.log) print("BooieStory: " + trigger + "() came earlier, goes on")
      this.delay(0, () => this.fire(trigger, id))
      return
    }
    if (this.log) print("BooieStory: waiting for " + trigger + "()")
    if (!this.simulate) return
    this.delay(this.simulateDelay, () => {
      // One test round is enough: stop after the toys were offered again.
      if (trigger === "worldReady" && this.step === STEPS.ANOTHER_WORLD) {
        if (id === this.stepId) print("BooieStory test: done")
        return
      }
      if (id === this.stepId && this.waiting === trigger) print("BooieStory test: " + trigger + "()")
      this.fire(trigger, id)
    })
  }

  private fire(trigger: Trigger, id: number) {
    if (id === this.stepId && this.waiting === trigger) (this as any)[trigger]()
  }

  private accept(trigger: Trigger): boolean {
    if (this.started && this.waiting === trigger) {
      this.waiting = null
      return true
    }
    const at = this.waiting ? TRIGGERS.indexOf(this.waiting) : -1
    if (this.started && TRIGGERS.indexOf(trigger) > at) {
      if (this.pending.indexOf(trigger) < 0) this.pending.push(trigger)
      if (this.log) print("BooieStory: " + trigger + "() came early, waits for its step")
    } else {
      print("BooieStory: " + trigger + "() ignored at step " + (this.step || "(not started)"))
    }
    return false
  }

  private sound(name: string) {
    this.emit({type: "sound", name})
  }

  private moment(name: string) {
    this.emit({type: "moment", name})
  }

  private emit(event: StoryEvent) {
    if (this.log) print("BooieStory: " + event.type + " " + event.name)
    for (const l of this.listeners.slice()) l(event)
  }

  // Puts Booie Appear Distance in front of the viewer, facing them (his face looks along local +Z).
  private placeInFrontOfViewer() {
    if (!this.camera) return
    const cam = this.camera.getTransform()
    const eye = cam.getWorldPosition()
    // The camera looks along its -forward; only the direction along the floor counts.
    const f = cam.forward
    let look = new vec3(-f.x, 0, -f.z)
    if (look.length < 0.001) look = new vec3(0, 0, -1)
    look = look.normalize()
    const t = this.getTransform()
    t.setWorldPosition(eye.add(look.uniformScale(this.appearDistance)).add(new vec3(0, this.appearHeight, 0)))
    t.setWorldRotation(quat.angleAxis(Math.atan2(-look.x, -look.z), vec3.up()))
  }

  private setBodyVisible(visible: boolean) {
    if (this.body) this.body.enabled = visible
  }

  private delay(seconds: number, callback: () => void) {
    const e = this.createEvent("DelayedCallbackEvent")
    e.bind(callback)
    e.reset(seconds)
  }
}
