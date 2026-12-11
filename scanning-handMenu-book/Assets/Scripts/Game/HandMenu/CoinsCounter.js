// @input Component.ScriptComponent content {"hint": "UI Kit ElementContent that shows the number"}
// @input int points = 0 {"hint": "Current coins"}

//#region CoinsCounter
class CoinsCounter {
    constructor() {
        script.createEvent("OnStartEvent").bind(() => this.#applyText());
    }

    setPoints(points) {
        script.points = points;
        this.#applyText();
    }

    #applyText() {
        script.content.text = String(script.points);
    }
}
//#endregion

const coinsCounter = new CoinsCounter();

script.setPoints = (points) => coinsCounter.setPoints(points);
