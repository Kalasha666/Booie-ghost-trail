const RoomBounds = require("../Scan/RoomBounds");

//#region ItemReturn
// an item thrown out of the scanned room (through a wall, onto the floor around it) comes back
// to the spot the layout gave it, and floats there until it is grabbed again
class ItemReturn {
    static #OUTSIDE_SECONDS = 2.5;
    // above the ceiling or below the floor by more than this counts as outside, cm
    static #HEIGHT_MARGIN = 10;

    #area;
    #items;
    #bounds = null;
    #homes = new Map();
    #outsideTime = new Map();

    constructor(area, items) {
        this.#area = area;
        this.#items = (items ?? []).filter((item) => item);
    }

    // call after the items are placed: their positions now are their homes
    reset() {
        this.#bounds = new RoomBounds(this.#area.floor, this.#area.height);
        this.#homes.clear();
        this.#outsideTime.clear();

        for (const item of this.#items) {
            const transform = item.getTransform();
            this.#homes.set(item, {position: transform.getWorldPosition(), rotation: transform.getWorldRotation()});
        }
    }

    update(deltaTime) {
        if (!this.#bounds) {
            return;
        }

        for (const item of this.#items) {
            // held, floating at home or caught by the box: kinematic, nothing to do
            const body = item.getComponent("Physics.BodyComponent");

            if (!item.enabled || !body || !body.dynamic || this.isInside(item.getTransform().getWorldPosition())) {
                this.#outsideTime.delete(item);
                continue;
            }

            const time = (this.#outsideTime.get(item) ?? 0) + deltaTime;
            this.#outsideTime.set(item, time);

            if (time >= ItemReturn.#OUTSIDE_SECONDS) {
                this.#outsideTime.delete(item);
                this.#bringBack(item, body);
            }
        }
    }

    // inside the floor outline, between the floor and the ceiling (with a little slack)
    isInside(position) {
        return this.#bounds.containsLoosely(position, ItemReturn.#HEIGHT_MARGIN);
    }

    #bringBack(item, body) {
        const home = this.#homes.get(item);

        if (!home) {
            return;
        }

        body.clearMotion();
        // kinematic: it floats at home, as at the start, until it is grabbed
        body.dynamic = false;
        const transform = item.getTransform();
        transform.setWorldPosition(home.position);
        transform.setWorldRotation(home.rotation);
        print("[ItemReturn] " + item.name + " was out of the room, back at its place");
    }
}
//#endregion

module.exports = ItemReturn;
