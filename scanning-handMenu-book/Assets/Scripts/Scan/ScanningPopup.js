const { RoundedRectangle } = require("UIKit.lspkg/Scripts/Visuals/RoundedRectangle/RoundedRectangle");

//#region ScanButton
class ScanButton {
    static BACK = "Back";
    static DONE = "Done";
    static REMOVE_LAST = "RemoveLast";
    static REMOVE_ALL = "RemoveAll";
}
//#endregion

//#region ScanStep
class ScanStep {
    static FLOOR = "Floor";
    static CEILING = "Ceiling";
    static SURFACES = "Surfaces";
    static BUILD = "Build";
}
//#endregion

//#region ButtonStyle
class ButtonStyle {
    static #BORDER_SIZE = 0.06;
    static #STATES = ["Default", "Hovered", "Triggered", "Inactive"];
    static #NONE = new vec4(0, 0, 0, 0);
    static #WHITE = new vec4(1, 1, 1, 1);
    static #LIGHT = new vec4(0.77, 0.77, 0.77, 1);
    static #LIGHT_FADED = new vec4(0.77, 0.77, 0.77, 0.3);

    #fills;
    #borders;

    // fills and borders go in the order of #STATES, a null border means none
    constructor(fills, borders) {
        this.#fills = fills;
        this.#borders = borders;
    }

    static createPrimary() {
        return new ButtonStyle(
            [0.6, 0.75, 0.5, 0.3].map((alpha) => new vec4(0.57, 0.57, 0.57, alpha)),
            [null, null, ButtonStyle.#WHITE, null]
        );
    }

    static createSecondary() {
        return new ButtonStyle(
            [0, 0.15, 0.05, 0].map((alpha) => new vec4(1, 1, 1, alpha)),
            [ButtonStyle.#LIGHT, ButtonStyle.#LIGHT, ButtonStyle.#LIGHT, ButtonStyle.#LIGHT_FADED]
        );
    }

    apply(visual) {
        visual.transparencyEnabled = true;

        ButtonStyle.#STATES.forEach((state, index) => {
            const prefix = state.toLowerCase();
            const border = this.#borders[index];
            visual[prefix + "BaseType"] = "Color";
            visual["base" + state + "Color"] = this.#fills[index];
            visual[prefix + "HasBorder"] = border !== null;
            visual[prefix + "BorderType"] = "Color";
            visual[prefix + "BorderSize"] = ButtonStyle.#BORDER_SIZE;
            visual["border" + state + "Color"] = border || ButtonStyle.#NONE;
        });
    }
}
//#endregion

//#region ScanningPopup
class ScanningPopup {
    static #PANEL_COLOR = new vec4(0.09, 0.11, 0.16, 0.9);
    static #ROW_LEFT = -16.1;
    static #BUTTON_GAP = 0.64;
    static #LINE_HEIGHT = 0.84;
    static #TITLE_Y = 2.18;
    static #GUIDE_Y = 0.5;
    static #BUTTONS_Y = -1.99;

    #panel;
    #titleText;
    #guideText;
    #image;
    #textures;
    #buttons;
    #pressed = new Set();

    constructor(popupRefs) {
        this.#panel = popupRefs.backPlate.sceneObject;
        this.#titleText = popupRefs.titleText;
        this.#guideText = popupRefs.guideText;
        this.#image = popupRefs.image;

        this.#textures = new Map([
            [ScanStep.FLOOR, popupRefs.floorImage],
            [ScanStep.CEILING, popupRefs.ceilingImage],
            [ScanStep.SURFACES, popupRefs.surfacesImage]
        ]);

        this.#buttons = new Map([
            [ScanButton.BACK, popupRefs.backButton],
            [ScanButton.DONE, popupRefs.doneButton],
            [ScanButton.REMOVE_LAST, popupRefs.removeLastButton],
            [ScanButton.REMOVE_ALL, popupRefs.removeAllButton]
        ]);

        popupRefs.backPlate.onInitialized.add(() => this.#paintPanel());

        for (const [name, button] of this.#buttons) {
            const style = name === ScanButton.DONE ? ButtonStyle.createPrimary() : ButtonStyle.createSecondary();
            button.onInitialized.add(() => style.apply(button.visual));
            button.onTriggerUp.add(() => this.#pressed.add(name));
        }

        this.close();
    }

    open() {
        this.#panel.enabled = true;
    }

    close() {
        this.#panel.enabled = false;
    }

    show(step) {
        this.#pressed.clear();

        switch (step) {
            case ScanStep.FLOOR:
                this.#setContent(step, "Mark your play area",
                    "Place a point on the floor at each corner of your play area.", 1,
                    [ScanButton.REMOVE_ALL, ScanButton.REMOVE_LAST, ScanButton.DONE]);

                break;
            case ScanStep.CEILING:
                this.#setContent(step, "Set the ceiling height",
                    "Mark one point on the ceiling, or select Done to use 2.5 m.", 1,
                    [ScanButton.BACK, ScanButton.DONE]);

                break;
            case ScanStep.SURFACES:
                this.#setContent(step, "Mark surfaces",
                    "Mark the edges of a table or shelf. Return to the first point to close the outline."
                    + "\nNo surfaces? Select Done.", 3,
                    [ScanButton.BACK, ScanButton.REMOVE_LAST, ScanButton.DONE]);

                break;
            case ScanStep.BUILD:
                this.#setContent(step, "Building the game area...", "", 1, []);
                break;
        }
    }

    setActiveButtons(substate) {
        for (const [name, button] of this.#buttons) {
            button.inactive = !substate.isButtonActive(name);
        }
    }

    // the pressed button, once per press, or null
    takePress() {
        const [name] = this.#pressed;
        this.#pressed.clear();

        return name || null;
    }

    #setContent(step, title, guide, lineCount, names) {
        this.#titleText.text = title;
        this.#guideText.text = guide;
        this.#setImage(this.#textures.get(step));
        this.#setButtons(names);
        this.#setHeights(names, lineCount);
    }

    // the column stays centered when the guide takes more than one line
    #setHeights(names, lineCount) {
        const shift = (lineCount - 1) * ScanningPopup.#LINE_HEIGHT / 2;
        this.#setY(this.#titleText, ScanningPopup.#TITLE_Y + shift);
        this.#setY(this.#guideText, ScanningPopup.#GUIDE_Y + shift);

        for (const name of names) {
            this.#setY(this.#buttons.get(name), ScanningPopup.#BUTTONS_Y - shift);
        }
    }

    #setImage(texture) {
        this.#image.sceneObject.enabled = Boolean(texture);

        if (texture) {
            this.#image.mainPass.baseTex = texture;
        }
    }

    // shows only the named buttons, in a row from the left, in the given order
    #setButtons(names) {
        for (const [name, button] of this.#buttons) {
            button.sceneObject.enabled = names.includes(name);
        }

        let left = ScanningPopup.#ROW_LEFT;

        for (const name of names) {
            const button = this.#buttons.get(name);
            this.#setX(button, left + button.size.x / 2);
            left += button.size.x + ScanningPopup.#BUTTON_GAP;
        }
    }

    #setX(button, x) {
        const transform = button.sceneObject.getTransform();
        const position = transform.getLocalPosition();
        transform.setLocalPosition(new vec3(x, position.y, position.z));
    }

    #setY(component, y) {
        const transform = component.sceneObject.getTransform();
        const position = transform.getLocalPosition();
        transform.setLocalPosition(new vec3(position.x, y, position.z));
    }

    #paintPanel() {
        const rectangle = this.#panel.getComponent(RoundedRectangle.getTypeName());
        rectangle.gradient = false;
        rectangle.backgroundColor = ScanningPopup.#PANEL_COLOR;
    }
}
//#endregion

module.exports = { ScanningPopup, ScanButton, ScanStep };
