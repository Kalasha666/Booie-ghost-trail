// Booie moves his mouth while he speaks (AudioManager plays a speech line).
// Many cues of the take already have talking keys (ANIM_02, 04, 05, 06, 08, 09, 10): there the clip moves the mouth.
// This script moves it only during the cues listed in Quiet Cues (no mouth keys), and only with a neutral face:
// an expression (HAPPY, DEVIL, ...) is shown by a baked mesh that has no talking mouth.
// It also tells GhostAnimator that Booie speaks, so he can't be grabbed, poked or petted meanwhile (Lock While Busy).

import {AnimationController} from "./AnimationController"
import {GhostAnimator} from "./GhostAnimator"

@component
export class BooieTalk extends BaseScriptComponent {
  @input
  @hint("AnimationController of Booie: moves the mouth (its Talking group sets how)")
  animation: AnimationController

  @input
  @hint("GhostAnimator of Booie: tells which cue plays")
  animator: GhostAnimator

  @input
  @allowUndefined
  @hint("AudioManager (object 'Audio'): Booie talks while it plays speech. Empty = never talks")
  audioManager: ScriptComponent

  @input
  @hint("Cues without talking keys in the clip: the mouth moves only during these")
  quietCues: string[] = ["IDLE", "ANIM_01_APPEARANCE", "ANIM_03_HAPPY_REACTION"]

  onAwake() {
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
  }

  private onUpdate() {
    const speaking = this.isSpeaking()
    if (this.animator) this.animator.setSpeaking(speaking)
    if (this.animation) this.animation.setTalking(speaking && this.mouthIsFree())
  }

  private isSpeaking(): boolean {
    const audio = this.audioManager as any
    return !!audio && typeof audio.isSpeaking === "function" && audio.isSpeaking()
  }

  // The clip doesn't move the mouth now, and the face is neutral.
  private mouthIsFree(): boolean {
    if (this.animation.getCurrentExpression() !== "") return false
    return !this.animator || this.quietCues.indexOf(this.animator.getCurrent()) >= 0
  }
}
