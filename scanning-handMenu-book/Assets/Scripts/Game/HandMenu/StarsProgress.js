// @input Component.ScriptComponent spinner {"hint": "UI Kit Spinner that draws the ring"}
// @input Component.ScriptComponent content {"hint": "UI Kit ElementContent that shows the number"}
// @input float points = 0 {"hint": "Current points"}
// @input float maxPoints = 100 {"hint": "Points that fill the whole ring"}
// @input vec4 ringColor = {0, 0.831, 0.553, 1} {"widget": "color", "hint": "Ring color (#00D48D)"}

const {SpinnerVisual} = require("UIKit.lspkg/Scripts/Visuals/Spinner/SpinnerVisual");

//#region StarsProgress
class StarsProgress {
    // Below 1: the spinner plays its dissolve ending once progress reaches 1
    static #MAX_PROGRESS = 0.999;
    static #VISUAL_NAME = "SpinnerVisual";

    constructor() {
        script.createEvent("OnStartEvent").bind(() => this.#onStart());
    }

    setPoints(points) {
        script.points = points;
        this.#applyProgress();
    }

    #applyProgress() {
        const progress = Math.min(script.points / script.maxPoints, StarsProgress.#MAX_PROGRESS);

        script.spinner.progress = progress;
        script.content.text = String(script.points);
    }

    #applyColor() {
        const spinnerObject = script.spinner.getSceneObject();

        for (let i = 0; i < spinnerObject.getChildrenCount(); i++) {
            const child = spinnerObject.getChild(i);

            if (child.name === StarsProgress.#VISUAL_NAME) {
                const visual = child.getComponent(SpinnerVisual.getTypeName());

                visual.colorTail = script.ringColor;
                visual.colorHead = script.ringColor;
            }
        }
    }

    #onStart() {
        script.spinner.onInitialized.add(() => this.#applyColor());
        this.#applyProgress();
    }
}
//#endregion

const progressController = new StarsProgress();

script.setPoints = (points) => progressController.setPoints(points);
