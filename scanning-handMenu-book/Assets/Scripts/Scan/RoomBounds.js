//#region RoomBounds
class RoomBounds {
    #floorPoints;
    #height;

    constructor(floorPoints, height) {
        this.#floorPoints = floorPoints;
        this.#height = height;
    }

    get floorY() {
        return this.#floorPoints[0].y;
    }

    contains(position) {
        return position.y >= this.floorY
            && position.y <= this.floorY + this.#height
            && this.#isInsideFloor(position);
    }

    // like contains, but a point up to `margin` cm below the floor or above the ceiling still counts
    containsLoosely(position, margin) {
        return position.y >= this.floorY - margin
            && position.y <= this.floorY + this.#height + margin
            && this.#isInsideFloor(position);
    }

    // even-odd ray casting on the XZ plane
    #isInsideFloor(position) {
        const points = this.#floorPoints;
        let isInside = false;

        for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
            const a = points[i];
            const b = points[j];
            const isBetween = (a.z > position.z) !== (b.z > position.z);

            if (isBetween && position.x < (b.x - a.x) * (position.z - a.z) / (b.z - a.z) + a.x) {
                isInside = !isInside;
            }
        }

        return isInside;
    }
}
//#endregion

module.exports = RoomBounds;
