const worldQueryModule = require("LensStudio:WorldQueryModule");

//#region SurfaceRaycaster
class SurfaceRaycaster {
    #session = null;

    // hitFound(hit)
    cast(start, end, hitFound) {
        this.#session.hitTest(start, end, (hit) => {
            if (hit) {
                hitFound(hit);
            }
        });
    }

    constructor() {
        this.#session = worldQueryModule.createHitTestSession();
        this.#session.start();
    }
}
//#endregion

module.exports = SurfaceRaycaster;
