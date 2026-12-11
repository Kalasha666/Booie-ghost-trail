const BookAnimator = require("./BookAnimator");

//#region BookState
class BookState {
    static HIDDEN = "Hidden";
    static OPEN = "Open";
    static FLIPPING = "Flipping";
    static CLOSING = "Closing";
}
//#endregion

//#region BookPopup
class BookPopup {
    static #DISTANCE = 70;

    closed = null;
    pageChanged = null;

    #root;
    #content;
    #titleText;
    #bodyText;
    #prevButton;
    #nextButton;
    #closeButton;
    #camera;
    #animator;
    #pages = [];
    #pageIndex = 0;
    #state = BookState.HIDDEN;
    #isCloseQueued = false;

    constructor(refs) {
        this.#root = refs.root;
        this.#content = refs.content;
        this.#titleText = refs.titleText;
        this.#bodyText = refs.bodyText;
        this.#prevButton = refs.prevButton;
        this.#nextButton = refs.nextButton;
        this.#closeButton = refs.closeButton;
        this.#camera = refs.camera;
        this.#animator = new BookAnimator(refs.animationPlayer, refs.script);

        this.#animator.clipFinished = () => this.#handleClipFinished();
        this.#prevButton.onTriggerUp.add(() => this.#flip(-1));
        this.#nextButton.onTriggerUp.add(() => this.#flip(1));
        this.#closeButton.onTriggerUp.add(() => this.close());

        this.hide();
    }

    //#region Properties
    get isOpen() {
        return this.#state !== BookState.HIDDEN;
    }
    //#endregion

    //#region Public methods
    open(pages) {
        if (this.isOpen) {
            return;
        }

        this.#pages = pages;
        this.#pageIndex = 1;
        this.#place();
        this.#root.enabled = true;
        this.#setState(BookState.FLIPPING);
        this.#animator.play(0, this.#pageIndex);
    }

    close() {
        if (this.#state === BookState.HIDDEN || this.#state === BookState.CLOSING) {
            return;
        }

        if (this.#state === BookState.FLIPPING) {
            this.#isCloseQueued = true;

            return;
        }

        this.#setState(BookState.CLOSING);
        // only the cover closes, turned pages jump back instead of flipping
        this.#animator.play(1, 0);
    }

    // instant, no animation and no closed callback
    hide() {
        this.#isCloseQueued = false;
        this.#root.enabled = false;
        this.#setState(BookState.HIDDEN);
    }
    //#endregion

    //#region Private methods
    #flip(step) {
        const index = this.#pageIndex + step;

        if (this.#state !== BookState.OPEN || index < 1 || index > this.#pages.length) {
            return;
        }

        const previousIndex = this.#pageIndex;
        this.#pageIndex = index;
        this.#setState(BookState.FLIPPING);
        this.#animator.play(previousIndex, index);
        this.pageChanged?.(index);
    }

    #setState(state) {
        this.#state = state;
        this.#content.enabled = state === BookState.OPEN;

        if (this.#content.enabled) {
            this.#showPage();
        }

        this.#updateButtons();
    }

    // stop 0 is the closed book, so the first page is at 1
    #showPage() {
        const page = this.#pages[this.#pageIndex - 1];
        this.#titleText.text = page.title;
        this.#bodyText.text = page.body;
    }

    #updateButtons() {
        this.#prevButton.inactive = this.#pageIndex <= 1;
        this.#nextButton.inactive = this.#pageIndex >= this.#pages.length;
    }

    // in front of the camera, facing it
    #place() {
        const camera = this.#camera.getTransform();
        const position = camera.getWorldPosition().add(camera.forward.uniformScale(-BookPopup.#DISTANCE));
        const transform = this.#root.getTransform();
        transform.setWorldPosition(position);
        transform.setWorldRotation(camera.getWorldRotation());
    }
    //#endregion

    //#region Event handlers
    #handleClipFinished() {
        switch (this.#state) {
            case BookState.FLIPPING:
                this.#setState(BookState.OPEN);

                if (this.#isCloseQueued) {
                    this.#isCloseQueued = false;
                    this.close();
                }

                break;
            case BookState.CLOSING:
                this.hide();
                this.closed?.();

                break;
        }
    }
    //#endregion
}
//#endregion

module.exports = BookPopup;
