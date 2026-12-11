import {Interactable} from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable"
import {InteractorInputType, InteractorTriggerType} from "InteractionKit.lspkg/Core/Interactor/Interactor"
import {InteractorEvent} from "InteractionKit.lspkg/Core/Interactor/InteractorEvent"
import {HandInputData} from "InteractionKit.lspkg/Providers/HandInputData/HandInputData"
import TrackedHand from "InteractionKit.lspkg/Providers/HandInputData/TrackedHand"
import {AnimationController} from "./AnimationController"
import {GhostAnimator} from "./GhostAnimator"

// The character's mood.
//   Poke it (finger touch):  calm --> OH --> ANNOYED --> DEVIL
//     Each angry step calms down by itself (back to neutral) when it isn't poked again in time.
//   Pet it (open hand stroking or patting the top of the head): the mood climbs one step at a time,
//     DEVIL --> ANNOYED --> OH --> calm --> HAPPY --> BLINK (blissful closed eyes) --> LAUGH.
//     The first step comes as soon as the petting starts, then one more every Pet Step Time.
//     Stop petting: an angry step calms down by itself as above; a happy one goes back to neutral after a while.
//   Pinch still grabs and throws it; a hand pinch-tap only angers it when "Pinch tap angers" is on.
//   Mouse (Preview only, there is no mouse on Specs): a short click without dragging counts as a poke.
//   "Mouse pets" (Preview testing): moving the mouse cursor over the top of the head counts as petting.

const TAP_TIME = 0.5 // s: longer pinch = a hold, not a tap
const TAP_MOVE = 2 // cm: the cursor ray origin moved more = a drag, not a tap
const HAND_TAP_MOVE = 3 // cm: the same for a hand (its ray origin jitters more during a pinch)
const TAP_TURN = 3 // degrees: the cursor ray turned more (mouse moved) = a drag, not a tap. Mouse only: a hand ray wobbles more than this in a pinch
const POKE_MODE = 4 // Interactable targetingMode bit for finger poke
const MAX_STEP = 10 // cm: a bigger palm jump in one frame is tracking noise, not a stroke
const PET_MEMORY = 0.5 // s: how fast the stroke movement is forgotten
const POKE_BLOCK = 0.5 // s: no pokes this long after a hand was over the head (it was petting)

enum Mood {
  Calm,
  Oh,
  Annoyed,
  Angry,
  Happy,
  Bliss,
  Laugh
}

@component
export class MoodController extends BaseScriptComponent {
  @input
  @hint("Interactable of the character: pokes on it make it angry")
  interactable: Interactable

  @input
  @hint("AnimationController of the character: shows the faces")
  animation: AnimationController

  @input
  @hint("Head of the character (the head bone, e.g. BN_Head): the hand pets it here")
  head: SceneObject

  @ui.group_start("Faces")
  @input
  @hint("Face after the first poke")
  ohExpression: string = "OH"

  @input
  @hint("Face after the second poke")
  annoyedExpression: string = "ANNOYED"

  @input
  @hint("Face after the third poke")
  angryExpression: string = "DEVIL"

  @input
  @hint("Face while it is petted")
  happyExpression: string = "HAPPY"

  @input
  @hint("Face after petting for a while (blissful closed eyes)")
  blissExpression: string = "BLINK"

  @input
  @hint("Face after petting even longer")
  laughExpression: string = "LAUGH"
  @ui.group_end

  @ui.group_start("Poke")
  @input
  @hint("Seconds OH waits for the next poke before it calms down")
  @widget(new SliderWidget(0.5, 20, 0.5))
  ohTime: number = 3

  @input
  @hint("Seconds ANNOYED waits for the next poke before it calms down. 0 = stays annoyed")
  @widget(new SliderWidget(0, 20, 0.5))
  annoyedTime: number = 6

  @input
  @hint("Seconds it stays angry before it calms down by itself (petting calms it at once)")
  @widget(new SliderWidget(0.5, 30, 0.5))
  angryTime: number = 8

  @input
  @hint("On = a short hand pinch-tap also counts as a poke. (A mouse click in Preview always does)")
  pinchTapAngers: boolean = false

  @input
  @hint(
    "On = finger pokes reach the character (adds Poke to its Interactable). Off = only pinches; a finger entering the collider would otherwise block close grabs on device"
  )
  allowPoke: boolean = false
  @ui.group_end

  @ui.group_start("Pet")
  @input
  @hint("Height (cm) of the petting spot above the head bone (the Ghost: top of the head is ~28 cm above BN_Head)")
  @widget(new SliderWidget(-20, 60, 0.5))
  headOffset: number = 28

  @input
  @hint("Radius (cm) around the petting spot where the palm counts")
  @widget(new SliderWidget(2, 40, 0.5))
  petRadius: number = 14

  @input
  @hint("Open hand: fingertip-to-wrist distance (cm) at least this. A fist or a pointing finger is shorter")
  @widget(new SliderWidget(5, 20, 0.5))
  openHandLength: number = 13

  @input
  @hint("How much the palm must move over the head (cm, within about half a second) to count as petting")
  @widget(new SliderWidget(0.5, 20, 0.5))
  strokeAmount: number = 3

  @input
  @hint("Seconds of petting for each next step up the mood (DEVIL > ANNOYED > OH > calm > HAPPY > BLINK > LAUGH)")
  @widget(new SliderWidget(0.2, 10, 0.1))
  petStepTime: number = 1.5

  @input
  @hint("Seconds after the petting stops before it goes back to neutral")
  @widget(new SliderWidget(0.5, 20, 0.5))
  happyTime: number = 3

  @input
  @hint("On = moving the mouse cursor over the upper half of the head counts as petting (for testing in Preview, where there are no hands)")
  mousePets: boolean = false

  @input
  @hint("Print the petting check (hand over the head, open, movement) once a second")
  debugPet: boolean = false
  @ui.group_end

  // Body reactions: the face changes as above, the body plays a cue of GhostAnimator on top.
  // Pokes have no body cue (the take has no angry animation), only the faces.
  @ui.group_start("Body reactions")
  @input
  @allowUndefined
  @hint("GhostAnimator of the character. Empty = faces only, no body reactions")
  animator: GhostAnimator

  @input
  @hint("Cue played when petting makes it happy. Empty = none")
  happyReaction: string = "ANIM_03_HAPPY_REACTION"

  @input
  @hint("Cue played when petting makes it laugh. Empty = none")
  laughReaction: string = "ANIM_08_EXCITED_SPIN"

  @input
  @hint(
    "While a body reaction plays and this many seconds after it, the mood stays as it is: petting doesn't step it up, pokes are ignored, it doesn't calm down. Then the next step needs a full Pet Step Time of petting"
  )
  @widget(new SliderWidget(0, 5, 0.1))
  reactionHold: number = 0.5
  @ui.group_end

  @ui.group_start("Voice")
  @input
  @allowUndefined
  @hint("AudioManager (object 'Audio'): the touch sound plays when petting makes Booie laugh (the happiest step). Empty = silent")
  audioManager: ScriptComponent

  @input
  @hint("Speech file name played when petting makes Booie laugh (LAUGH face, with the Laugh Reaction cue), only when Booie says nothing else")
  touchSpeech: string = "Booie-touch"
  @ui.group_end

  private mood = Mood.Calm
  private holdUntil = 0 // the mood is frozen until then (a body reaction plays, plus Reaction Hold)
  private moodTime = 0 // when the current mood started
  private tapStartTime = 0
  private tapStartPoint: vec3 | null = null // ray origin of the interactor when the press started
  private tapStartDir: vec3 | null = null // ray direction when the press started
  private tapTrigger = InteractorTriggerType.None
  private tapIsMouse = false
  private hands: TrackedHand[] = []
  private lastPalm: (vec3 | null)[] = [null, null]
  private stroke = 0 // recent palm movement over the head, cm (fades over PET_MEMORY)
  private petTime = 0 // seconds of petting since the last step up
  private lastPetTime = -100 // last frame it was petted
  private lastOverHeadTime = -100 // last frame an open hand was over the head
  private lastDebugTime = 0
  // Mouse petting: where the cursor hits the character, relative to the head (so the character's
  // own bobbing doesn't count as movement), and how far it moved since the last frame.
  private lastMouseHit: vec3 | null = null
  private lastMouseHoverTime = -100
  private mouseMoved = 0

  onAwake() {
    this.createEvent("OnStartEvent").bind(() => this.onStart())
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
  }

  private onStart() {
    const handData = HandInputData.getInstance()
    this.hands = [handData.getHand("left"), handData.getHand("right")]

    if (!this.interactable) return
    // Optionally let finger pokes reach the Interactable too (Direct/Indirect stay as set in the Inspector).
    // Off by default: Poke wins over pinch in IK, so a finger entering the collider blocks a close grab.
    if (this.allowPoke) this.interactable.targetingMode = this.interactable.targetingMode | POKE_MODE

    this.interactable.onTriggerStart.add((e: InteractorEvent) => {
      this.tapStartTime = getTime()
      this.tapStartPoint = e.interactor && e.interactor.startPoint ? e.interactor.startPoint.uniformScale(1) : null
      this.tapStartDir = e.interactor && e.interactor.direction ? e.interactor.direction.uniformScale(1) : null
      this.tapTrigger = e.interactor ? e.interactor.currentTrigger : InteractorTriggerType.None
      this.tapIsMouse = !!e.interactor && e.interactor.inputType === InteractorInputType.Mouse
    })
    this.interactable.onHoverUpdate.add((e: InteractorEvent) => this.onMouseHover(e))
    this.interactable.onTriggerEnd.add((e: InteractorEvent) => {
      // The hand or cursor moved while pressed = it was a drag (or a throw), never a poke or a tap.
      // (Not the character's own position: it floats by itself.)
      if (this.interactorMoved(e)) return
      // A real finger poke.
      if (this.tapTrigger === InteractorTriggerType.Poke) {
        this.onPoke()
        return
      }
      // A short click or pinch: the mouse always (it stands in for the finger in Preview),
      // a hand pinch only with Pinch tap angers.
      if (!this.tapIsMouse && !this.pinchTapAngers) return
      if (getTime() - this.tapStartTime < TAP_TIME) this.onPoke()
    })
  }

  private interactorMoved(e: InteractorEvent): boolean {
    const interactor = e.interactor
    if (!interactor) return false
    const point = interactor.startPoint
    const dir = interactor.direction
    const maxMove = this.tapIsMouse ? TAP_MOVE : HAND_TAP_MOVE
    if (this.tapStartPoint && point && point.distance(this.tapStartPoint) >= maxMove) return true
    // A hand is judged by its movement only: the ray direction wobbles in a pinch.
    if (!this.tapIsMouse) return false
    if (this.tapStartDir && dir && (this.tapStartDir.angleTo(dir) * 180) / Math.PI >= TAP_TURN) return true
    return false
  }

  // Mouse Pets: the cursor (not pressed) over the top of the head works like a palm.
  private onMouseHover(e: InteractorEvent) {
    const interactor = e.interactor
    if (!this.mousePets || !this.head || !interactor) return
    if (interactor.inputType !== InteractorInputType.Mouse || interactor.isTriggering) return
    const hit = interactor.targetHitPosition
    // The Preview camera looks at the face, not down at the top of the head, so the cursor counts
    // anywhere on the upper half of the head: above the head bone, within the head's reach.
    const rel = hit ? hit.sub(this.head.getTransform().getWorldPosition()) : null
    if (!rel || rel.y < 0 || rel.length > this.headOffset + this.petRadius / 2) {
      this.lastMouseHit = null
      return
    }
    if (this.lastMouseHit) {
      const step = rel.distance(this.lastMouseHit)
      if (step < MAX_STEP) this.mouseMoved += step
    }
    this.lastMouseHit = rel
    this.lastMouseHoverTime = getTime()
  }

  private petSpot(): vec3 {
    return this.head.getTransform().getWorldPosition().add(vec3.up().uniformScale(this.headOffset))
  }

  private onPoke() {
    // An open hand over the head is petting; its fingers touching the character are not a poke.
    if (getTime() - this.lastOverHeadTime < POKE_BLOCK) return
    if (this.isFrozen(getTime())) return
    if (this.mood === Mood.Oh) this.setMood(Mood.Annoyed)
    else if (this.mood === Mood.Annoyed || this.mood === Mood.Angry) this.setMood(Mood.Angry)
    else this.setMood(Mood.Oh)
  }

  // AudioManager is a JS script: its functions are on the component.
  private playTouchSound() {
    const audio = this.audioManager as any
    if (audio && this.touchSpeech !== "" && typeof audio.playSpeechIfQuiet === "function") {
      audio.playSpeechIfQuiet([this.touchSpeech])
    }
  }

  // True while a body reaction (or any cue, when GhostAnimator locks interaction) plays and Reaction Hold seconds after it.
  private isFrozen(now: number): boolean {
    if (this.animator && (this.animator.isReacting() || this.animator.isLocked())) this.holdUntil = now + this.reactionHold
    return now < this.holdUntil
  }

  private onUpdate() {
    const now = getTime()
    const dt = getDeltaTime()
    const frozen = this.isFrozen(now)
    this.updatePetting(now, dt, frozen)

    if (frozen) {
      // The calm-down timers wait too: shift their start by the frame.
      this.moodTime += dt
      this.lastPetTime = Math.min(this.lastPetTime + dt, now)
      return
    }

    const elapsed = now - this.moodTime
    switch (this.mood) {
      case Mood.Oh:
        if (elapsed >= this.ohTime) this.setMood(Mood.Calm)
        break
      case Mood.Annoyed:
        if (this.annoyedTime > 0 && elapsed >= this.annoyedTime) this.setMood(Mood.Calm)
        break
      case Mood.Angry:
        if (elapsed >= this.angryTime) this.setMood(Mood.Calm)
        break
      case Mood.Happy:
      case Mood.Bliss:
      case Mood.Laugh:
        if (now - this.lastPetTime >= this.happyTime) this.setMood(Mood.Calm)
        break
    }
  }

  // Petting = an open, non-pinching hand with its palm near the top of the head, and moving
  // (strokes go sideways, pats go up and down: both are movement).
  private updatePetting(now: number, dt: number, frozen: boolean) {
    if (!this.head) return
    const spot = this.petSpot()
    let moved = 0
    let overHead = false
    let debug = ""

    // The mouse counts while it hovered over the head this frame or the last one.
    let mouseOver = false
    if (this.mousePets && now - this.lastMouseHoverTime < 0.1) {
      mouseOver = true
      moved += this.mouseMoved
      if (this.debugPet) debug += ` mouse: moved ${this.mouseMoved.toFixed(1)}`
    } else {
      this.lastMouseHit = null
    }
    this.mouseMoved = 0

    for (let i = 0; i < this.hands.length; i++) {
      const hand = this.hands[i]
      const palm = hand && hand.isTracked() ? hand.getPalmCenter() : null
      if (!palm) {
        this.lastPalm[i] = null
        continue
      }
      const near = palm.distance(spot) < this.petRadius
      const open =
        !hand.isPinching() && hand.middleTip.position.distance(hand.wrist.position) >= this.openHandLength
      if (this.debugPet) {
        debug +=
          ` ${hand.handType}: dist ${palm.distance(spot).toFixed(1)}` +
          ` open ${hand.middleTip.position.distance(hand.wrist.position).toFixed(1)}` +
          (hand.isPinching() ? " pinch" : "")
      }
      if (near && open) {
        overHead = true
        const last = this.lastPalm[i]
        if (last) {
          const step = palm.distance(last)
          if (step < MAX_STEP) moved += step
        }
        this.lastPalm[i] = palm
      } else {
        this.lastPalm[i] = null
      }
    }

    // Only a hand blocks pokes: a still mouse over the head can still click-poke.
    if (overHead) this.lastOverHeadTime = now
    this.stroke = this.stroke * Math.exp(-dt / PET_MEMORY) + moved
    const petting = (overHead || mouseOver) && this.stroke >= this.strokeAmount

    if (this.debugPet && now - this.lastDebugTime >= 1) {
      this.lastDebugTime = now
      print(`MoodController pet:${debug} stroke ${this.stroke.toFixed(1)}${petting ? " PETTING" : ""}`)
    }

    if (petting && frozen) {
      // During a reaction petting only keeps the mood; the step count starts again after it.
      this.petTime = 0
      this.lastPetTime = now
    } else if (petting) {
      // A new petting (after a pause over 1 s) steps up at once; a short pause keeps counting.
      if (now - this.lastPetTime > 1) {
        this.petTime = 0
        this.stepUp()
      } else {
        this.petTime += dt
        if (this.petTime >= this.petStepTime) {
          this.petTime = 0
          this.stepUp()
        }
      }
      this.lastPetTime = now
    }
  }

  // One step up the mood ladder, from the angriest to the happiest.
  private stepUp() {
    const ladder = [Mood.Angry, Mood.Annoyed, Mood.Oh, Mood.Calm, Mood.Happy, Mood.Bliss, Mood.Laugh]
    const i = ladder.indexOf(this.mood)
    if (i < ladder.length - 1) this.setMood(ladder[i + 1])
  }

  private setMood(mood: Mood) {
    if (mood === this.mood) {
      this.moodTime = getTime() // poked again while angry: stays angry longer
      return
    }
    this.mood = mood
    this.moodTime = getTime()
    const faces: {[m: number]: string} = {
      [Mood.Calm]: "",
      [Mood.Oh]: this.ohExpression,
      [Mood.Annoyed]: this.annoyedExpression,
      [Mood.Angry]: this.angryExpression,
      [Mood.Happy]: this.happyExpression,
      [Mood.Bliss]: this.blissExpression,
      [Mood.Laugh]: this.laughExpression
    }
    if (this.animation) this.animation.changeExpression(faces[mood])
    print("MoodController: " + (faces[mood] !== "" ? faces[mood] : "NEUTRAL"))

    if (mood === Mood.Laugh) this.playTouchSound()

    const reaction = mood === Mood.Happy ? this.happyReaction : mood === Mood.Laugh ? this.laughReaction : ""
    if (this.animator && reaction !== "" && this.animator.react(reaction)) print("MoodController: body " + reaction)
  }
}
