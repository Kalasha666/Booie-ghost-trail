//#region IntroState
class IntroState {
    static #TIMEOUT_SECONDS = 10;

    // finished(isAreaFound)
    finished = null;

    #area;
    #popup;
    #views;
    #audio;
    #isRestoring = false;
    #time = 0;

    constructor(area, popup, views, audio) {
        this.#audio = audio;
        this.#area = area;
        this.#views = views;
        this.#popup = popup;
        this.#popup.enabled = false;
    }

    async enter() {
        this.#time = 0;
        this.#popup.enabled = true;
        // Booie's introduction speech is started by GameStateMachine once he has appeared

        try {
            this.#isRestoring = await this.#area.restore();
        } catch (error) {
            print("Area was not restored: " + error);
        }

        if (!this.#isRestoring) {
            this.#area.destroy();
            this.finished(false);
        }
    }

    exit() {
        this.#popup.enabled = false;
        this.#isRestoring = false;
    }

    update(deltaTime) {
        if (!this.#isRestoring) {
            return;
        }

        if (this.#area.isTracking) {
            this.#area.buildRestored();
            this.#views.fadeOut();
            this.finished(true);

            return;
        }

        this.#time += deltaTime;

        if (this.#time >= IntroState.#TIMEOUT_SECONDS) {
            print("[Anchor] timeout");
            this.#area.destroy();
            this.finished(false);
        }
    }
}
//#endregion

module.exports = IntroState;
