import {Interactable} from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable"

// Animation and facial expressions (blend shapes) for a character.
//
// Animation:   plays the first clip of the Animation Player on start.
//              From code: play("Name"), stop(), pause(), resume(), setSpeed(x)
// Expressions: setExpression("HAPPY", 1, 0.2), clearExpressions(0.2), nextExpression()
// Talking:     setTalking(true / false) - the mouth opens and closes syllable by syllable (Talking group)
//              Names are the blend shapes of the mesh, see getExpressionNames().
//
// For testing, pick a clip and an expression in the Inspector ("Test" group); the Preview restarts with them.
// With "Tap Test" on, a short tap on the character (pinch without moving it) shows the next expression.
// Changes into or out of "Blink transition" expressions (DEVIL) happen while the eyes are closed.

type Fade = {from: number; to: number; time: number; duration: number}

@component
export class AnimationController extends BaseScriptComponent {
  // ---------------------------------------------------------------- Animation
  @ui.group_start("Animation")
  @input
  @hint("Animation Player of the model (on its 'Root Scene' object for a GLB)")
  animationPlayer: AnimationPlayer

  @input
  @hint("Start a clip when the Lens starts")
  playOnStart: boolean = true

  @input
  @showIf("playOnStart")
  @hint("Name of the clip to start. Empty = the first clip of the Animation Player")
  startClip: string = ""
  @ui.group_end

  // ---------------------------------------------------------------- Expressions
  @ui.group_start("Expressions")
  @input
  @hint("Meshes with blend shapes. Add every part that has them (body and eyes), so they change together")
  meshVisuals: RenderMeshVisual[] = []

  @input("int")
  @hint(
    "Blend-shape keys inside the clip (the idle clip blinks and smiles by itself). From clip = play them; expressions set here still win while active. Script only = ignore them, the face changes only from this script"
  )
  @widget(new ComboBoxWidget([new ComboBoxItem("Script only", 0), new ComboBoxItem("From clip", 1)]))
  clipExpressions: number = 1

  @input
  @hint("Seconds to blend smoothly into an expression. 0 = instant change")
  @widget(new SliderWidget(0, 1, 0.01))
  expressionFade: number = 0.2
  @ui.group_end

  // ---------------------------------------------------------------- Baked expressions
  // Lens Studio draws some full blend shapes (e.g. DEVIL) worse than the same pose as a ready mesh.
  // So above a weight threshold the blend-shape meshes are hidden and a baked pose mesh is shown instead.
  @ui.group_start("Baked expressions")
  @input
  @hint("Names of the baked expressions, in the same order as the meshes below. Empty = off")
  bakedNames: string[] = ["ANNOYED", "BLINK", "DEVIL", "HAPPY", "LAUGH", "MOUTH OPEN", "OH"]

  @input
  @hint("Baked body mesh of each expression (same order as the names)")
  bakedBody: RenderMeshVisual[] = []

  @input
  @hint("Baked eye mesh of each expression (same order as the names)")
  bakedEyes: RenderMeshVisual[] = []

  @input
  @allowUndefined
  @hint("Skin of the model (on 'Root Scene' for a GLB). The baked meshes are bound to it on start, so they follow the animation")
  skin: Skin

  @input
  @hint("Above this weight the baked mesh replaces the blend shapes")
  @widget(new SliderWidget(0, 1, 0.01))
  bakedThreshold: number = 0.8
  @ui.group_end

  // ---------------------------------------------------------------- Blink transition
  // Switching into or out of some expressions (DEVIL: the eyes turn around) happens behind a blink:
  // the eyes close, the expression changes while they are closed, then they open.
  @ui.group_start("Blink transition")
  @input
  @hint("On = changes into or out of the expressions below happen behind a blink. Off = they change in the open. From code: blinkTransition = true / false")
  blinkTransition: boolean = true

  @input
  @showIf("blinkTransition")
  @hint("Changing into or out of these expressions happens behind a blink. Empty = never")
  blinkExpressions: string[] = ["DEVIL"]

  @input
  @showIf("blinkTransition")
  @hint("Blend shape that closes the eyes")
  blinkShape: string = "BLINK"

  @input
  @showIf("blinkTransition")
  @hint("Seconds to close the eyes. 0.1 = like the blink in the idle clip")
  @widget(new SliderWidget(0.02, 0.5, 0.01))
  blinkClose: number = 0.1

  @input
  @showIf("blinkTransition")
  @hint("Seconds the eyes stay closed. 0 = like the idle clip (they open at once). The expression changes (and the eyes turn) at the moment they close")
  @widget(new SliderWidget(0, 0.5, 0.01))
  blinkHold: number = 0

  @input
  @showIf("blinkTransition")
  @hint("Seconds to open the eyes. 0.17 = like the blink in the idle clip")
  @widget(new SliderWidget(0.02, 0.5, 0.01))
  blinkOpen: number = 0.17
  @ui.group_end

  // ---------------------------------------------------------------- Auto blink
  // The idle clip has no face keys: the character blinks by itself now and then, with the same speed as
  // the transition blink above. Only with a neutral face and when the clip is not closing the eyes itself.
  @ui.group_start("Auto blink")
  @input
  @hint("On = the character blinks by itself while its face is neutral")
  autoBlink: boolean = true

  @input
  @showIf("autoBlink")
  @hint("Shortest pause between blinks, seconds")
  @widget(new SliderWidget(0.5, 10, 0.1))
  autoBlinkMin: number = 2.5

  @input
  @showIf("autoBlink")
  @hint("Longest pause between blinks, seconds")
  @widget(new SliderWidget(0.5, 15, 0.1))
  autoBlinkMax: number = 6
  @ui.group_end

  // ---------------------------------------------------------------- Talking
  // setTalking(true): the mouth blend shape opens and closes like the talking keys in the clip
  // (3-5 syllables a second, short pauses). setTalking(false): the last syllable ends, the mouth closes.
  @ui.group_start("Talking")
  @input
  @hint("Blend shape that opens the mouth")
  talkShape: string = "MOUTH OPEN"

  @input
  @hint("Weakest and strongest mouth opening of a syllable. Keep the strongest under Baked Threshold, or the baked mouth mesh flickers in and out")
  @widget(new SliderWidget(0, 1, 0.01))
  talkMin: number = 0.3

  @input
  @widget(new SliderWidget(0, 1, 0.01))
  talkMax: number = 0.75

  @input
  @hint("Seconds of one syllable (random between these two)")
  @widget(new SliderWidget(0.05, 0.6, 0.01))
  syllableMin: number = 0.15

  @input
  @widget(new SliderWidget(0.05, 0.6, 0.01))
  syllableMax: number = 0.3

  @input
  @hint("Chance (0..1) of a short closed-mouth pause after a syllable")
  @widget(new SliderWidget(0, 1, 0.01))
  talkPause: number = 0.2
  @ui.group_end

  // ---------------------------------------------------------------- Test
  @ui.group_start("Test")
  @input
  @hint("Expression held from the start, to check it in the Preview. Neutral = none")
  @widget(
    new ComboBoxWidget([
      new ComboBoxItem("Neutral", ""),
      new ComboBoxItem("ANNOYED", "ANNOYED"),
      new ComboBoxItem("BLINK", "BLINK"),
      new ComboBoxItem("DEVIL", "DEVIL"),
      new ComboBoxItem("HAPPY", "HAPPY"),
      new ComboBoxItem("LAUGH", "LAUGH"),
      new ComboBoxItem("MOUTH OPEN", "MOUTH OPEN"),
      new ComboBoxItem("OH", "OH"),
    ])
  )
  testExpression: string = ""

  @input
  @hint("On = a short tap (pinch without moving it) shows the next expression, one after another. Turn MoodController off while testing, it uses the same taps")
  tapTest: boolean = false

  @input
  @allowUndefined
  @showIf("tapTest")
  @hint("Interactable of the character, for the tap test")
  interactable: Interactable
  @ui.group_end

  private current = ""
  private shapes: {[name: string]: number} = {} // current weights this script controls
  private shapeFades: {[name: string]: Fade} = {}
  private expressionNames: string[] = []
  private allShapeNames: string[] = []
  private expressionIndex = -1
  private tapStartTime = 0
  private tapStartPos = vec3.zero()
  private activeBaked = -2 // -2 = not applied yet, -1 = blend shapes shown, i = bakedNames[i] shown
  private currentExpression = "" // expression held right now ("" = neutral)
  private blinkPhase = 0 // 0 = no blink, 1 = closing, 2 = closed, 3 = opening
  private blinkTime = 0
  private blinkWeight = 0 // blink drawn on top of the expressions
  private blinkRelease = false // hand the blink shape back to the clip once
  private blinkSwitch: (() => void) | null = null // change to make while the eyes are closed
  private blinkTarget = "" // expression that blinkSwitch will show
  private talking = false
  private talkWeight = 0 // mouth drawn on top of the expressions
  private talkRelease = false // hand the mouth shape back to the clip once
  private syllableTime = 0
  private syllableLength = 0 // 0 = no syllable now
  private syllablePeak = 0
  private nextAutoBlink = -1 // seconds to the next automatic blink; -1 = not scheduled yet // seconds until the next auto blink

  onAwake() {
    if (this.meshVisuals.length > 0 && this.meshVisuals[0]) {
      this.allShapeNames = this.meshVisuals[0].getBlendShapeNames()
      this.expressionNames = this.allShapeNames.slice()
    }
    if (this.skin) {
      for (const v of this.bakedBody.concat(this.bakedEyes)) if (v) v.setSkin(this.skin)
    }
    this.createEvent("OnStartEvent").bind(() => this.onStart())
    // After the animation update, so expressions win over any blend-shape keys in the clip.
    this.createEvent("LateUpdateEvent").bind(() => this.updateShapes())
  }

  private onStart() {
    if (this.animationPlayer && this.playOnStart) {
      const clips = this.animationPlayer.clips
      if (this.startClip !== "") this.play(this.startClip)
      else if (clips.length > 0) this.play(clips[0].name)
    }
    if (this.testExpression !== "") {
      this.setExpression(this.testExpression, 1, 0)
      this.expressionIndex = this.expressionNames.indexOf(this.testExpression)
      print("AnimationController: test expression = " + this.testExpression)
    }
    if (this.interactable) {
      const t = this.interactable.getSceneObject().getTransform()
      this.interactable.onTriggerStart.add(() => {
        this.tapStartTime = getTime()
        this.tapStartPos = t.getWorldPosition()
      })
      this.interactable.onTriggerEnd.add(() => {
        // A tap is short and doesn't move the character (otherwise it was a drag).
        const short = getTime() - this.tapStartTime < 0.5
        const still = t.getWorldPosition().distance(this.tapStartPos) < 1
        if (this.tapTest && short && still) this.nextExpression()
      })
    }
  }

  // ================================================================ Animation

  /** Plays a clip by name (stops the one that was playing). */
  play(name: string) {
    const p = this.animationPlayer
    if (!p) return
    if (!p.getClip(name)) {
      print("AnimationController: clip '" + name + "' not found")
      return
    }
    if (this.current !== "" && this.current !== name) p.stopClip(this.current)
    this.current = name
    p.playClip(name)
  }

  stop() {
    if (this.animationPlayer && this.current !== "") this.animationPlayer.stopClip(this.current)
  }

  pause() {
    if (this.animationPlayer && this.current !== "") this.animationPlayer.pauseClip(this.current)
  }

  resume() {
    if (this.animationPlayer && this.current !== "") this.animationPlayer.resumeClip(this.current)
  }

  /** 1 = normal speed, 0.5 = half speed, 2 = double speed. */
  setSpeed(speed: number) {
    const clip = this.animationPlayer ? this.animationPlayer.getClip(this.current) : null
    if (clip) clip.playbackSpeed = speed
  }

  // ================================================================ Talking

  /** On: the mouth moves like talking. Off: it closes after the current syllable. */
  setTalking(on: boolean) {
    this.talking = on
  }

  isTalking(): boolean {
    return this.talking || this.syllableLength > 0
  }

  private updateTalking(dt: number) {
    if (this.syllableLength <= 0) {
      if (!this.talking) return
      this.startSyllable()
    }
    this.syllableTime += dt
    const k = this.syllableTime / this.syllableLength
    // A pause is a syllable with peak 0.
    this.talkWeight = k < 1 ? this.syllablePeak * Math.sin(Math.PI * k) : 0
    if (k >= 1) {
      this.syllableLength = 0
      if (this.talking) this.startSyllable()
      else this.talkRelease = true
    }
  }

  private startSyllable() {
    const lo = Math.min(this.syllableMin, this.syllableMax)
    const pause = this.syllablePeak > 0 && Math.random() < this.talkPause
    this.syllableTime = 0
    this.syllableLength = lo + Math.random() * Math.abs(this.syllableMax - this.syllableMin)
    this.syllablePeak = pause ? 0 : this.talkMin + Math.random() * Math.max(this.talkMax - this.talkMin, 0)
  }

  // ================================================================ Expressions

  getExpressionNames(): string[] {
    return this.expressionNames.slice()
  }

  /** Current weight (0..1) of an expression, as shown on the mesh. */
  getExpressionWeight(name: string): number {
    const v = this.meshVisuals.length > 0 ? this.meshVisuals[0] : null
    return v ? v.getBlendShapeWeight(name) : 0
  }

  /** Name of the baked expression shown right now, or "" when the blend shapes are shown. */
  getActiveBaked(): string {
    return this.activeBaked >= 0 ? this.bakedNames[this.activeBaked] : ""
  }

  /** Blends a blend shape to a weight (0..1) over `fade` seconds. */
  setExpression(name: string, weight: number = 1, fade: number = this.expressionFade) {
    const from = this.shapes[name] !== undefined ? this.shapes[name] : 0
    this.shapes[name] = from
    this.shapeFades[name] = {from: from, to: weight, time: 0, duration: Math.max(fade, 0.0001)}
    if (weight > 0.5) this.currentExpression = name
    else if (name === this.currentExpression) this.currentExpression = ""
  }

  /** Expression held right now (changes at once, before its fade ends), or "" for neutral. */
  getCurrentExpression(): string {
    return this.currentExpression
  }

  /** True while a blink transition has the eyes (nearly) closed: above the baked threshold. */
  areEyesClosed(): boolean {
    return this.blinkPhase !== 0 && this.blinkWeight > this.bakedThreshold
  }

  /** Replaces the current expression with `name` ("" = neutral); behind a blink when Blink transition asks for it. */
  changeExpression(name: string, fade: number = this.expressionFade) {
    this.expressionIndex = this.expressionNames.indexOf(name)
    this.switchTo(name, fade)
  }

  /** Blends every expression this script set back to 0. */
  clearExpressions(fade: number = this.expressionFade) {
    this.expressionIndex = -1
    this.switchTo("", fade)
  }

  /** Shows the next expression; after the last one, back to neutral. */
  nextExpression() {
    if (this.expressionNames.length === 0) return
    // Keep counting from where we are.
    this.expressionIndex++
    if (this.expressionIndex >= this.expressionNames.length) this.expressionIndex = -1
    const name = this.expressionIndex >= 0 ? this.expressionNames[this.expressionIndex] : ""
    print("AnimationController: expression = " + (name !== "" ? name : "neutral"))
    this.switchTo(name, this.expressionFade)
  }

  // Replaces the current expression with `name` ("" = neutral), behind a blink when needed.
  private switchTo(name: string, fade: number) {
    const from = this.blinkSwitch ? this.blinkTarget : this.currentExpression
    const hide =
      this.blinkTransition &&
      this.blinkExpressions.indexOf(from) >= 0 !== this.blinkExpressions.indexOf(name) >= 0
    if (!hide && this.blinkPhase === 0) {
      this.fadeOutExpressions(fade)
      if (name !== "") this.setExpression(name, 1, fade)
      return
    }
    // Behind a blink the change is instant: nobody sees it.
    this.blinkTarget = name
    this.blinkSwitch = () => {
      this.fadeOutExpressions(0)
      if (name !== "") this.setExpression(name, 1, 0)
    }
    if (this.blinkPhase === 2) {
      // Already closed: change now.
      this.blinkSwitch()
      this.blinkSwitch = null
    } else if (this.blinkPhase === 0 || this.blinkPhase === 3) {
      // Start closing (from where an opening blink is now).
      this.blinkTime = this.blinkPhase === 3 ? this.blinkWeight * this.blinkClose : 0
      this.blinkPhase = 1
    }
  }

  // Closes the eyes, makes the pending change while they are closed, opens them.
  private updateBlink(dt: number) {
    if (this.blinkPhase === 0) return
    this.blinkTime += dt
    if (this.blinkPhase === 1) {
      this.blinkWeight = Math.min(this.blinkTime / Math.max(this.blinkClose, 0.0001), 1)
      if (this.blinkWeight >= 1) {
        this.blinkPhase = 2
        this.blinkTime = 0
        if (this.blinkSwitch) this.blinkSwitch()
        this.blinkSwitch = null
      }
    } else if (this.blinkPhase === 2) {
      this.blinkWeight = 1
      if (this.blinkTime >= this.blinkHold) {
        this.blinkPhase = 3
        this.blinkTime = 0
      }
    } else {
      this.blinkWeight = Math.max(1 - this.blinkTime / Math.max(this.blinkOpen, 0.0001), 0)
      if (this.blinkWeight <= 0) {
        this.blinkPhase = 0
        this.blinkRelease = true
      }
    }
  }

  // Starts a plain blink (no expression change behind it) every few seconds while the face is neutral.
  private updateAutoBlink(dt: number) {
    if (!this.autoBlink) return
    const lo = Math.min(this.autoBlinkMin, this.autoBlinkMax)
    const pause = () => lo + Math.random() * Math.abs(this.autoBlinkMax - this.autoBlinkMin)
    // The first blink waits a pause too, not right at the start.
    if (this.nextAutoBlink < 0) this.nextAutoBlink = pause()
    this.nextAutoBlink -= dt
    if (this.nextAutoBlink > 0) return
    this.nextAutoBlink = pause()
    // Not over an expression, not during another blink, not while a clip closes the eyes itself.
    if (this.currentExpression !== "" || this.blinkPhase !== 0 || this.blinkSwitch) return
    if (this.getExpressionWeight(this.blinkShape) > 0.05) return
    this.blinkTime = 0
    this.blinkPhase = 1
  }

  private fadeOutExpressions(fade: number) {
    for (const name of Object.keys(this.shapes)) this.setExpression(name, 0, fade)
  }

  private updateShapes() {
    const dt = getDeltaTime()

    for (const name of Object.keys(this.shapeFades)) {
      const f = this.shapeFades[name]
      f.time += dt
      const k = Math.min(f.time / f.duration, 1)
      this.shapes[name] = f.from + (f.to - f.from) * k
      if (k >= 1) delete this.shapeFades[name]
    }
    this.updateAutoBlink(dt)
    this.updateBlink(dt)
    this.updateTalking(dt)

    // Weights to show: the expressions, with the blink of a transition on top.
    const blinking = this.blinkPhase !== 0
    const weights: {[name: string]: number} = {}
    for (const name of Object.keys(this.shapes)) weights[name] = this.shapes[name]
    if (blinking || this.blinkRelease) {
      const w = weights[this.blinkShape] !== undefined ? weights[this.blinkShape] : 0
      weights[this.blinkShape] = Math.max(w, blinking ? this.blinkWeight : 0)
    }
    const talks = this.syllableLength > 0
    if (talks || this.talkRelease) {
      const w = weights[this.talkShape] !== undefined ? weights[this.talkShape] : 0
      weights[this.talkShape] = Math.max(w, talks ? this.talkWeight : 0)
    }

    if (this.clipExpressions === 0) {
      // Script only: write every blend shape each frame (0 if unused), so keys in the clip never show.
      for (const name of this.allShapeNames) {
        const w = weights[name] !== undefined ? weights[name] : 0
        for (const v of this.meshVisuals) if (v) v.setBlendShapeWeight(name, w)
      }
    } else {
      for (const name of Object.keys(weights)) {
        const w = weights[name]
        const done =
          w <= 0 &&
          this.shapeFades[name] === undefined &&
          !(blinking && name === this.blinkShape) &&
          !(talks && name === this.talkShape)
        for (const v of this.meshVisuals) {
          if (!v) continue
          // Back at 0: hand the blend shape back to the clip.
          if (done) v.unsetBlendShapeWeight(name)
          else v.setBlendShapeWeight(name, w)
        }
        if (done) delete this.shapes[name]
      }
    }
    this.blinkRelease = false
    this.talkRelease = false

    this.updateBaked()
  }

  // Shows the baked mesh of the strongest expression above the threshold, or the blend-shape meshes.
  private updateBaked() {
    if (this.bakedNames.length === 0 || this.bakedBody.length === 0) return
    let next = -1
    let strongest = this.bakedThreshold
    for (let i = 0; i < this.bakedNames.length; i++) {
      const w = this.getExpressionWeight(this.bakedNames[i])
      if (w > strongest) {
        next = i
        strongest = w
      }
    }
    // A transition blink covers whatever expression is under it.
    const blinkIndex = this.bakedNames.indexOf(this.blinkShape)
    if (this.blinkPhase !== 0 && blinkIndex >= 0 && this.blinkWeight > this.bakedThreshold) next = blinkIndex
    if (next === this.activeBaked) return
    for (let i = 0; i < this.bakedNames.length; i++) {
      const on = i === next
      if (this.bakedBody[i]) this.bakedBody[i].enabled = on
      if (this.bakedEyes[i]) this.bakedEyes[i].enabled = on
    }
    for (const v of this.meshVisuals) if (v) v.enabled = next < 0
    this.activeBaked = next
  }
}
