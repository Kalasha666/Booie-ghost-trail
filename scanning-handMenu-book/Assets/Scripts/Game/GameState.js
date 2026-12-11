const HandMenuTool = require("./HandMenu/HandMenuTool");

//#region GameState
// Booie's speech in the game: a welcome and what to do, a reminder while nothing goes into the box,
// the wand when the tree is grown, Merry Christmas when it snows
class GameState {
    // seconds without a new item in the box before Booie reminds what to do
    static #HINT_SECONDS = 30;

    #handMenu;
    #handMenuAnchor;
    #book;
    #pages;
    #objects;
    #layout;
    #growth;
    #reward;
    #story;
    #itemReturn;
    #audio;
    #hintTime = 0;
    #lastShownCount = 0;
    #isGrown = false;

    // story (BooieStory, optional) hears when the tree is fully grown
    // itemReturn brings items thrown out of the room back to their places
    constructor(handMenu, handMenuAnchor, book, pages, objects, layout, growth, reward, story, itemReturn, audio) {
        this.#story = story ?? null;
        this.#itemReturn = itemReturn ?? null;
        this.#audio = audio;
        this.#layout = layout;
        this.#growth = growth;
        this.#reward = reward;
        this.#handMenu = handMenu;
        this.#handMenuAnchor = handMenuAnchor;
        this.#book = book;
        this.#pages = pages;
        this.#objects = objects ?? [];
        this.#setObjectsEnabled(false);
        this.#reward.hide();
    }

    enter() {
        this.#layout.place();
        this.#itemReturn?.reset();
        this.#growth.reset();
        this.#reward.hide();
        this.#growth.grown = () => {
            this.#isGrown = true;
            this.#reward.showWand();
            this.#story?.treeGrown();
            this.#speak([this.#audio?.SpeechName.ONE_MORE_THING, this.#audio?.SpeechName.SNOW]);
        };
        this.#reward.snowStarted = () => this.#speak([this.#audio?.SpeechName.MERRY_CHRISTMAS]);
        this.#isGrown = false;
        this.#hintTime = 0;
        this.#lastShownCount = 0;
        const name = this.#audio?.SpeechName;
        this.#speak([name?.ADVENTURE_BEGINS, name?.FOLLOW_ME, name?.PUT_ON_TREE]);
        this.#setObjectsEnabled(true);
        this.#handMenuAnchor.setShown(true);
        this.#handMenu.setToolEnabled(HandMenuTool.BOOK, true);
        this.#handMenu.toolSelected = (tool) => this.#handleToolSelected(tool);
        this.#book.closed = () => this.#handMenu.setActiveTool(HandMenuTool.HAND);
    }

    exit() {
        this.#handMenuAnchor.setShown(false);
        this.#handMenu.toolSelected = null;
        this.#handMenu.setToolEnabled(HandMenuTool.BOOK, false);
        this.#book.closed = null;
        this.#book.hide();
        this.#setObjectsEnabled(false);
        this.#growth.grown = null;
        this.#reward.snowStarted = null;
        this.#reward.hide();
        this.#audio?.stopSpeech();
    }

    update(deltaTime) {
        this.#growth.update(deltaTime);
        this.#reward.update(deltaTime);
        this.#itemReturn?.update(deltaTime);
        this.#updateHint(deltaTime);
    }

    // nothing dropped into the box for a while (and Booie is quiet): remind what to do
    #updateHint(deltaTime) {
        if (this.#isGrown || !this.#audio) {
            return;
        }

        if (this.#growth.shownCount !== this.#lastShownCount || this.#audio.isSpeaking()) {
            this.#lastShownCount = this.#growth.shownCount;
            this.#hintTime = 0;
            return;
        }

        this.#hintTime += deltaTime;

        if (this.#hintTime >= GameState.#HINT_SECONDS) {
            this.#hintTime = 0;
            this.#speak([this.#audio.SpeechName.ALL_TOYS_ON_TREE]);
        }
    }

    #speak(names) {
        this.#audio?.playSpeech(names);
    }

    #setObjectsEnabled(isEnabled) {
        for (const object of this.#objects) {
            if (object) {
                object.enabled = isEnabled;
            }
        }
    }

    #handleToolSelected(tool) {
        if (tool === HandMenuTool.BOOK && !this.#book.isOpen) {
            this.#book.open(this.#pages);
        } else {
            this.#book.close();
        }
    }
}
//#endregion

module.exports = GameState;
