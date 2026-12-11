// Booie's body animation cues, cut from one 30 fps take (GhostAnimations.glb, see "Booie Animation Timing.pdf").
//
// play("ANIM_03_HAPPY_REACTION")  -> Promise<boolean>: true when the cue ran to its end (then Idle loops again by itself),
//                                   false when another play() replaced it.
//                                   A cue with hold (ANIM_02) keeps its last frame until the next play().
// playIdle()                       -> back to the floating idle.
// at("ANIM_10_STAR_ACTIVATION", 1380, () => ...)  -> called each time that frame of the cue is reached.
//
// Every cue starts and ends in the idle pose (ANIM_02 ends in the listening pose that ANIM_03 starts from),
// so a cue that runs to its end switches with a plain cut. Interrupting a cue, or leaving Idle, blends over Crossfade.
// Faces: blend-shape keys of the take play too; AnimationController expressions still win over them.
//
// react(name): a short reaction to an interaction (MoodController: petting). Skipped while any cue plays
// (the story always wins), while the character is held or glides after a throw, and for Reaction Cooldown
// seconds after the last reaction. Grabbing the character stops a reaction.
// The cues move the body away from its spot (root motion of BN_Root, as the script asks: "floats closer"...).
// A reaction plays in place: with Reactions In Place on, the root bone keeps its rest X / Z (it still bobs up and down).
// Lock While Busy: while any cue except Idle plays (story cues and reactions), or while Booie speaks
// (setSpeaking(), from BooieTalk), the character can't be grabbed, poked or hovered (its Interactable is off);
// isLocked() tells MoodController to ignore petting too.

import {Interactable} from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable"
import {InteractableManipulation} from "InteractionKit.lspkg/Components/Interaction/InteractableManipulation/InteractableManipulation"
import {ThrowController} from "./ThrowController"

const FPS = 30

type Cue = {name: string; from: number; to: number; loop?: boolean; hold?: boolean}

export const IDLE = "IDLE"

export const CUES: Cue[] = [
  {name: IDLE, from: 0, to: 200, loop: true},
  {name: "ANIM_01_APPEARANCE", from: 200, to: 270},
  {name: "ANIM_02_INTRODUCTION_LISTENING", from: 270, to: 400, hold: true},
  {name: "ANIM_03_HAPPY_REACTION", from: 400, to: 480},
  {name: "ANIM_04_SCANNING", from: 490, to: 740},
  {name: "ANIM_05_GIFT_REVEAL", from: 740, to: 870},
  {name: "ANIM_06_MOVE_ASIDE", from: 870, to: 980},
  {name: "ANIM_08_EXCITED_SPIN", from: 980, to: 1115},
  {name: "ANIM_09_OFFER_SELECTION", from: 1125, to: 1245},
  {name: "ANIM_10_STAR_ACTIVATION", from: 1255, to: 1420},
]

type Marker = {frame: number; callback: () => void}

@component
export class GhostAnimator extends BaseScriptComponent {
  @input
  @hint("Animation Player of the ghost (on its 'Root Scene' object)")
  animationPlayer: AnimationPlayer

  @input
  @hint("The take from GhostAnimations.glb")
  animation: AnimationAsset

  @input
  @hint("Seconds to blend when a cue is interrupted or Idle is left. 0 = always cut")
  @widget(new SliderWidget(0, 1, 0.01))
  crossfade: number = 0.25

  @ui.group_start("Reactions")
  @input
  @allowUndefined
  @hint("InteractableManipulation of the character: no reactions while it is held. Empty = ignore")
  manipulation: InteractableManipulation

  @input
  @allowUndefined
  @hint("ThrowController of the character: no reactions while it glides after a throw. Empty = ignore")
  throwController: ThrowController

  @input
  @hint("Seconds after a reaction before the next one may play")
  @widget(new SliderWidget(0, 20, 0.5))
  reactionCooldown: number = 4

  @input
  @hint("A reaction plays in place: the body does not float forward, back or sideways (story cues still do)")
  reactionsInPlace: boolean = true

  @input
  @allowUndefined
  @hint("Root bone of the rig, moved by the cues. Empty = the child named BN_Root")
  rootBone: SceneObject
  @ui.group_end

  @ui.group_start("Interaction")
  @input
  @hint("On = while a cue other than Idle plays or Booie speaks, the character can't be grabbed, poked or petted")
  lockWhileBusy: boolean = true

  @input
  @allowUndefined
  @showIf("lockWhileBusy")
  @hint("Interactable of the character, turned off while it is busy. Empty = the one next to Manipulation")
  interactable: Interactable
  @ui.group_end

  @ui.group_start("Test")
  @input
  @hint("Cue played 1 s after the start, then Idle. 'All' plays every cue in turn")
  @widget(
    new ComboBoxWidget([
      new ComboBoxItem("None", ""),
      new ComboBoxItem("All", "ALL"),
      new ComboBoxItem("01 Appearance", "ANIM_01_APPEARANCE"),
      new ComboBoxItem("02 Introduction / listening", "ANIM_02_INTRODUCTION_LISTENING"),
      new ComboBoxItem("03 Happy reaction", "ANIM_03_HAPPY_REACTION"),
      new ComboBoxItem("04 Scanning", "ANIM_04_SCANNING"),
      new ComboBoxItem("05 Gift reveal", "ANIM_05_GIFT_REVEAL"),
      new ComboBoxItem("06 Move aside", "ANIM_06_MOVE_ASIDE"),
      new ComboBoxItem("08 Excited spin", "ANIM_08_EXCITED_SPIN"),
      new ComboBoxItem("09 Offer selection", "ANIM_09_OFFER_SELECTION"),
      new ComboBoxItem("10 Star activation", "ANIM_10_STAR_ACTIVATION"),
    ])
  )
  testCue: string = ""

  @input
  @hint("Print each cue start and end to the Logger")
  log: boolean = false
  @ui.group_end

  private current: Cue | null = null
  private elapsed = 0
  private finished = false
  private resolve: ((done: boolean) => void) | null = null
  private markers: {[cue: string]: Marker[]} = {}
  private fadeOut: Cue | null = null // previous cue, blended away over the crossfade
  private fadeTime = 0
  private order: {[name: string]: number} = {}
  private held = false
  private speaking = false // a voice line plays (setSpeaking())
  private reaction = "" // cue started by react(), while it plays
  private lastReaction = -1000
  private inPlaceCue = "" // reaction cue whose root motion is held back, while it (or its fade-out) shows
  private rootTransform: Transform | null = null
  private rootRest: vec3 = vec3.zero()

  onAwake() {
    if (this.manipulation) {
      this.manipulation.onManipulationStart.add(() => {
        this.held = true
        // A reaction moves the body (root motion): stop it when the character is grabbed.
        if (this.reaction !== "" && this.getCurrent() === this.reaction) this.playIdle()
      })
      this.manipulation.onManipulationEnd.add(() => (this.held = false))
    }
    const p = this.animationPlayer
    if (!p || !this.animation) {
      print("GhostAnimator: set Animation Player and Animation")
      return
    }
    // Clips that came with the prefab (old idle) must not override the cues.
    for (const c of p.clips) {
      p.stopClip(c.name)
      p.setClipEnabled(c.name, false)
    }
    CUES.forEach((cue, i) => {
      const clip = AnimationClip.createFromAnimation(cue.name, this.animation)
      clip.begin = cue.from / FPS
      clip.end = cue.to / FPS
      clip.playbackMode = cue.loop ? PlaybackMode.Loop : PlaybackMode.Single
      clip.weight = 1
      p.addClip(clip)
      this.order[cue.name] = i
    })
    const bone = this.rootBone || this.findChild(p.getSceneObject(), "BN_Root")
    if (bone) {
      this.rootTransform = bone.getTransform()
      this.rootRest = this.rootTransform.getLocalPosition()
    }
    this.createEvent("OnStartEvent").bind(() => this.onStart())
    this.createEvent("UpdateEvent").bind(() => this.onUpdate(getDeltaTime()))
    // After the animation update of the frame: hold the root bone in place during a reaction.
    this.createEvent("LateUpdateEvent").bind(() => this.holdRootInPlace())
  }

  private onStart() {
    if (!this.current) this.playIdle() // a cue may already be started (BooieStory)
    if (this.testCue !== "") this.runTest()
  }

  /** Plays a cue; the Promise resolves true when it ends (a hold cue: when it reaches its last frame), false when
   *  another cue replaces it first. Idle resolves at once. */
  play(name: string): Promise<boolean> {
    const cue = CUES.find((c) => c.name === name)
    if (!cue || !this.animationPlayer) {
      print("GhostAnimator: cue '" + name + "' not found")
      return Promise.resolve(false)
    }
    const prev = this.current
    const prevDone = this.finished
    this.reaction = ""
    this.stopFade()

    // An unfinished Promise of the replaced cue resolves now, so awaiting code does not hang.
    this.endPromise()

    const p = this.animationPlayer
    // Cut when the previous cue reached its end (its last pose is where this one starts); blend otherwise.
    // The later clip of the two in the player is the one whose weight moves (see updateFade).
    let weight = 1
    if (prev && prev.name !== name && this.crossfade > 0 && !prevDone) {
      this.fadeOut = prev
      this.fadeTime = 0
      if (this.order[name] > this.order[prev.name]) weight = 0
    } else if (prev && prev.name !== name) {
      p.stopClip(prev.name)
    }

    this.current = cue
    this.elapsed = 0
    this.finished = false
    p.getClip(name).weight = weight
    p.playClip(name)
    if (this.log) print("GhostAnimator: " + name)

    if (cue.loop) return Promise.resolve(true)
    return new Promise<boolean>((resolve) => (this.resolve = resolve))
  }

  playIdle() {
    this.play(IDLE)
  }

  /** Plays a reaction cue if nothing else plays, the character is free and the cooldown has passed. True if it plays. */
  react(name: string): boolean {
    if (this.isBusy() || this.held) return false
    if (this.throwController && this.throwController.isGlidingNow()) return false
    if (getTime() - this.lastReaction < this.reactionCooldown) return false
    this.lastReaction = getTime()
    this.play(name)
    this.reaction = name
    if (this.reactionsInPlace) this.inPlaceCue = name
    return true
  }

  /** Calls `callback` each time `frame` (frame number of the whole take) of the cue is reached. */
  at(name: string, frame: number, callback: () => void) {
    if (!this.markers[name]) this.markers[name] = []
    this.markers[name].push({frame, callback})
  }

  /** Name of the cue playing now. */
  getCurrent(): string {
    return this.current ? this.current.name : ""
  }

  /** True while a cue started by react() is playing. */
  isReacting(): boolean {
    return this.reaction !== "" && this.getCurrent() === this.reaction && !this.finished
  }

  // Turns the Interactable off while a cue plays and back on in Idle.
  private updateLock() {
    if (!this.lockWhileBusy) return
    if (!this.interactable && this.manipulation) {
      this.interactable = this.manipulation.getSceneObject().getComponent(Interactable.getTypeName()) as Interactable
    }
    if (!this.interactable) return
    const free = !this.isLocked()
    if (this.interactable.enabled !== free) this.interactable.enabled = free
  }

  /** True while interactions are locked (Lock While Busy, and a cue other than Idle plays or Booie speaks). */
  isLocked(): boolean {
    return this.lockWhileBusy && (this.isBusy() || this.speaking)
  }

  /** Booie speaks (a voice line plays): interactions are locked meanwhile. */
  setSpeaking(on: boolean) {
    this.speaking = on
  }

  /** True while a cue other than Idle is playing or holding its last frame. */
  isBusy(): boolean {
    return this.current !== null && this.current.name !== IDLE
  }

  // Keeps the root bone at its rest X / Z while a reaction (or its fade-out) is on screen.
  private holdRootInPlace() {
    if (this.inPlaceCue === "" || !this.rootTransform) return
    const showing =
      (this.current && this.current.name === this.inPlaceCue) || (this.fadeOut && this.fadeOut.name === this.inPlaceCue)
    if (!showing) {
      this.inPlaceCue = ""
      return
    }
    const pos = this.rootTransform.getLocalPosition()
    this.rootTransform.setLocalPosition(new vec3(this.rootRest.x, pos.y, this.rootRest.z))
  }

  private findChild(object: SceneObject, name: string): SceneObject | null {
    if (object.name === name) return object
    for (let i = 0; i < object.getChildrenCount(); i++) {
      const found = this.findChild(object.getChild(i), name)
      if (found) return found
    }
    return null
  }

  private onUpdate(dt: number) {
    this.updateFade(dt)
    this.updateLock()
    const cue = this.current
    if (!cue || this.finished) return

    const before = this.elapsed
    this.elapsed += dt
    const length = (cue.to - cue.from) / FPS

    const list = this.markers[cue.name]
    if (list) {
      for (const m of list) {
        const t = (m.frame - cue.from) / FPS
        if (t > before && t <= this.elapsed) m.callback()
        else if (cue.loop && this.elapsed > length && t <= this.elapsed - length) m.callback()
      }
    }

    if (cue.loop) {
      if (this.elapsed >= length) this.elapsed -= length
      return
    }
    // Hold: stop half a frame before the end, so the last pose stays on screen.
    if (cue.hold && this.elapsed >= length - 0.5 / FPS) {
      this.animationPlayer.pauseClip(cue.name)
      this.finish(cue, false)
      return
    }
    if (this.elapsed >= length) this.finish(cue, true)
  }

  private finish(cue: Cue, toIdle: boolean) {
    this.finished = true
    if (this.log) print("GhostAnimator: " + cue.name + " done")
    const resolve = this.resolve
    this.resolve = null
    if (toIdle) this.playIdle()
    if (resolve) resolve(true)
  }

  private endPromise() {
    const resolve = this.resolve
    this.resolve = null
    if (resolve) resolve(false)
  }

  // Default blending: a later clip in the player blends over the earlier ones by its weight.
  // So the later of the two clips is the one whose weight moves.
  private updateFade(dt: number) {
    if (!this.fadeOut || !this.current) return
    this.fadeTime += dt
    const k = Math.min(1, this.fadeTime / this.crossfade)
    const p = this.animationPlayer
    if (this.order[this.fadeOut.name] > this.order[this.current.name]) p.getClip(this.fadeOut.name).weight = 1 - k
    else p.getClip(this.current.name).weight = k
    if (k >= 1) this.stopFade()
  }

  private stopFade() {
    if (!this.fadeOut) return
    const p = this.animationPlayer
    p.stopClip(this.fadeOut.name)
    p.getClip(this.fadeOut.name).weight = 1
    if (this.current) p.getClip(this.current.name).weight = 1
    this.fadeOut = null
  }

  private async runTest() {
    await this.wait(1)
    const names = this.testCue === "ALL" ? CUES.filter((c) => !c.loop).map((c) => c.name) : [this.testCue]
    for (const name of names) {
      print("GhostAnimator test: " + name)
      await this.play(name)
      await this.wait(this.getCurrent() === IDLE ? 1 : 1.5) // a held pose stays 1.5 s, then the next cue
    }
    this.playIdle()
  }

  private wait(seconds: number): Promise<void> {
    return new Promise<void>((resolve) => {
      const e = this.createEvent("DelayedCallbackEvent")
      e.bind(() => resolve())
      e.reset(seconds)
    })
  }
}
