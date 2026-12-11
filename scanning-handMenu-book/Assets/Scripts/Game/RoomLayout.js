const RoomBounds = require("../Scan/RoomBounds");

//#region RoomLayout
// puts one object in the middle of the room and spreads the others around it
class RoomLayout {
    static #ATTEMPTS = 100;
    static #WALL_DISTANCE = 30;
    static #CENTER_DISTANCE = 70;
    static #ITEM_DISTANCE = 40;
    static #HOVER_HEIGHT = 10;

    #area;
    #centerObject;
    #randomObjects;

    constructor(area, centerObject, randomObjects) {
        this.#area = area;
        this.#centerObject = centerObject;
        this.#randomObjects = randomObjects;
    }

    // new random spots on every call, nothing is saved
    place() {
        const floor = this.#area.floor;
        const sum = floor.reduce((total, point) => total.add(point), vec3.zero());
        const center = sum.uniformScale(1 / floor.length);
        const taken = [];
        this.#centerObject.getTransform().setWorldPosition(center);

        for (const object of this.#randomObjects) {
            const spot = this.#findSpot(floor, center, taken);
            taken.push(spot);
            // a bit above the floor, items float there until grabbed
            object.getTransform().setWorldPosition(spot.add(vec3.up().uniformScale(RoomLayout.#HOVER_HEIGHT)));
        }
    }

    // in a room too small for everything, gives the point with the most space
    #findSpot(floor, center, taken) {
        const bounds = new RoomBounds(floor, 0);
        let best = center;
        let bestSpace = -Infinity;

        for (let i = 0; i < RoomLayout.#ATTEMPTS; i++) {
            const point = this.#getRandomPoint(floor);

            if (!bounds.contains(point)) {
                continue;
            }

            const space = this.#getFreeSpace(point, floor, center, taken);

            if (space >= 0) {
                return point;
            }

            if (space > bestSpace) {
                best = point;
                bestSpace = space;
            }
        }

        return best;
    }

    // inside the rectangle around the floor
    #getRandomPoint(floor) {
        const xs = floor.map((point) => point.x);
        const zs = floor.map((point) => point.z);
        const x = MathUtils.randomRange(Math.min(...xs), Math.max(...xs));
        const z = MathUtils.randomRange(Math.min(...zs), Math.max(...zs));

        return new vec3(x, floor[0].y, z);
    }

    // negative when the point is too close to a wall, the center or another item
    #getFreeSpace(point, floor, center, taken) {
        const walls = floor.map((start, i) => {
            const end = floor[(i + 1) % floor.length];

            return this.#getWallDistance(point, start, end) - RoomLayout.#WALL_DISTANCE;
        });
        const items = taken.map((spot) => point.distance(spot) - RoomLayout.#ITEM_DISTANCE);

        return Math.min(point.distance(center) - RoomLayout.#CENTER_DISTANCE, ...walls, ...items);
    }

    #getWallDistance(point, start, end) {
        const wall = end.sub(start);
        const along = MathUtils.clamp(point.sub(start).dot(wall) / wall.dot(wall), 0, 1);

        return point.distance(start.add(wall.uniformScale(along)));
    }
}
//#endregion

module.exports = RoomLayout;
