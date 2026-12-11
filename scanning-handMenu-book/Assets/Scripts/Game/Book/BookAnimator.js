//#region BookAnimator
class BookAnimator {
    static #FPS = 30;
    // closed book, pages 1-2, pages 3-4, pages 5-6
    static #STOP_FRAMES = [0, 26, 51, 76];

    clipFinished = null;

    #player;
    #clip;
    #finishEvent;

    constructor(player, script) {
        this.#player = player;
        this.#clip = player.clips[0];
        this.#finishEvent = script.createEvent("DelayedCallbackEvent");
        this.#finishEvent.bind(() => this.clipFinished?.());
    }

    //#region Public methods
    play(fromStop, toStop) {
        this.#setRange(Math.min(fromStop, toStop), Math.max(fromStop, toStop));
        this.#clip.reversed = toStop < fromStop;
        this.#player.stopClip(this.#clip.name);
        this.#player.playClip(this.#clip.name);
        this.#finishEvent.reset((this.#clip.end - this.#clip.begin) / Math.abs(this.#clip.playbackSpeed));
    }
    //#endregion

    //#region Private methods
    #setRange(firstStop, lastStop) {
        this.#clip.begin = BookAnimator.#STOP_FRAMES[firstStop] / BookAnimator.#FPS;
        this.#clip.end = BookAnimator.#STOP_FRAMES[lastStop] / BookAnimator.#FPS;
        this.#clip.playbackMode = PlaybackMode.Single;
    }
    //#endregion
}
//#endregion

module.exports = BookAnimator;
