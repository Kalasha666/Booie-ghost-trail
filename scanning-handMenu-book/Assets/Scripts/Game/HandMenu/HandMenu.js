// @input Component.ScriptComponent handButton
// @input Component.ScriptComponent bookButton
// @input Component.ScriptComponent wandButton
// @input Component.ScriptComponent coinsCounter
// @input Component.ScriptComponent starsCounter

const HandMenuTool = require("./HandMenuTool");

//#region HandMenu
class HandMenu {
    #buttons = new Map();
    #tool = HandMenuTool.HAND;

    constructor() {
        script.createEvent("OnStartEvent").bind(() => this.#onStart());
    }

    setActiveTool(tool) {
        if (!this.#buttons.get(tool).isEnabled) {
            return;
        }

        this.#tool = tool;

        for (const [buttonTool, button] of this.#buttons) {
            button.setActive(buttonTool === tool);
        }
    }

    setToolEnabled(tool, isEnabled) {
        this.#buttons.get(tool).setEnabled(isEnabled);

        if (!isEnabled && tool === this.#tool) {
            this.setActiveTool(HandMenuTool.HAND);
        }
    }

    setCoins(points) {
        script.coinsCounter.setPoints(points);
    }

    setStars(points) {
        script.starsCounter.setPoints(points);
    }

    #onStart() {
        this.#buttons.set(HandMenuTool.HAND, script.handButton);
        this.#buttons.set(HandMenuTool.BOOK, script.bookButton);
        this.#buttons.set(HandMenuTool.WAND, script.wandButton);

        for (const button of this.#buttons.values()) {
            button.pressed = (tool) => this.#onPressed(tool);
        }

        this.setActiveTool(this.#tool);
    }

    #onPressed(tool) {
        this.setActiveTool(tool);
        script.toolSelected?.(tool);
    }
}
//#endregion

const handMenu = new HandMenu();

// toolSelected(tool) is set by whoever reacts to a tool change
script.toolSelected = null;
script.setActiveTool = (tool) => handMenu.setActiveTool(tool);
script.setToolEnabled = (tool, isEnabled) => handMenu.setToolEnabled(tool, isEnabled);
script.setCoins = (points) => handMenu.setCoins(points);
script.setStars = (points) => handMenu.setStars(points);
