//#region GameStateMachine
// story (BooieStory, optional): the room is set up only after Booie's introduction (story step 04);
// a finished scan, or a restored room, tells the story the scan is complete.
// audio (AudioManager, optional): Booie's introduction speech starts when he has appeared (story step 04),
// and the next state waits for its end. When the scan starts, Booie points at the room (story.pointAtRoom()).
class GameStateMachine {
    static #SET_UP_STEP = "04_SET_UP_MAGIC";

    #intro;
    #scanning;
    #story;
    #isIntroSpoken = false;
    #audio;
    #current = null;
    #next = null;

    constructor(intro, scanning, game, outro, story, audio) {
        this.#intro = intro;
        this.#scanning = scanning;
        this.#story = story ?? null;
        this.#audio = audio ?? null;
        intro.finished = (isAreaFound) => this.#afterIntro(isAreaFound ? game : scanning, isAreaFound);
        scanning.finished = () => {
            this.#story?.scanComplete();
            this.#enter(game);
        };
    }

    start() {
        this.#isIntroSpoken = !this.#audio;
        this.#enter(this.#intro);
    }

    update(deltaTime) {
        this.#speakIntro();

        if (this.#next && this.#isIntroDone()) {
            const next = this.#next;
            this.#next = null;
            this.#enter(next);
        }

        this.#current?.update(deltaTime);
    }

    // the intro may report every frame until it exits, so it exits at once
    #afterIntro(next, isAreaFound) {
        this.#current?.exit();
        this.#current = null;

        if (isAreaFound) {
            this.#story?.scanComplete();
        }

        if (this.#isIntroDone()) {
            this.#enter(next);
        } else {
            this.#next = next;
        }
    }

    #isIntroDone() {
        const isStoryReady = !this.#story || this.#story.hasReached(GameStateMachine.#SET_UP_STEP);
        const isQuiet = !this.#audio || !this.#audio.isSpeaking();

        return isStoryReady && this.#isIntroSpoken && isQuiet;
    }

    // Booie speaks once he has appeared (without a story: at once)
    #speakIntro() {
        if (this.#isIntroSpoken || (this.#story && !this.#story.hasReached(GameStateMachine.#SET_UP_STEP))) {
            return;
        }

        this.#isIntroSpoken = true;
        const name = this.#audio.SpeechName;
        this.#audio.playSpeech([name.ALMOST_CHRISTMAS, name.BRING_MAGIC_BACK, name.LETS_BEGIN]);
    }

    #enter(state) {
        this.#current?.exit();
        this.#current = state;
        state.enter();

        if (state === this.#scanning) {
            this.#story?.pointAtRoom();
        }
    }
}
//#endregion

module.exports = GameStateMachine;
