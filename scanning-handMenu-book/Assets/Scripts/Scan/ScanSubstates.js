const {Outline} = require("./OutlineSystem");
const RoomBounds = require("./RoomBounds");
const {ScanButton, ScanStep} = require("./ScanningPopup");

//#region ScanSubstate
class ScanSubstate {
    // finished(result)
    finished = null;
    // back()
    back = null;

    getStep() {
        return null;
    }

    getViews() {
        return [];
    }

    getPointMaterial(views) {
        return null;
    }

    accepts(hit) {
        return false;
    }

    isButtonActive(button) {
        return true;
    }

    start() {
    }

    addPoint(hit) {
    }

    press(button) {
    }

    discard() {
    }
}
//#endregion

//#region ScanOutlineState
class ScanOutlineState extends ScanSubstate {
    static #MIN_UP_DOT = 0.9;

    #createView;
    #outline = new Outline();
    #view = null;
    #finishedViews = [];

    constructor(createView) {
        super();
        this.#createView = createView;
    }

    getViews() {
        return [...this.#finishedViews];
    }

    accepts(hit) {
        return hit.normal.dot(vec3.up()) >= ScanOutlineState.#MIN_UP_DOT
            && this.#outline.canAddPoint(hit.position);
    }

    isButtonActive(button) {
        switch (button) {
            case ScanButton.DONE:
                return this.#outline.canClose;
            case ScanButton.REMOVE_LAST:
            case ScanButton.REMOVE_ALL:
                return this.hasPoints();
            default:
                return true;
        }
    }

    addPoint(hit) {
        const count = this.#outline.points.length;

        if (!this.accepts(hit) || !this.#outline.addPoint(hit.position)) {
            return;
        }

        if (this.#outline.isClosed) {
            this.#finish();

            return;
        }

        this.#view = this.#view || this.#createView();
        this.#view.addPoint(this.#outline.points[count]);
    }

    press(button) {
        switch (button) {
            case ScanButton.DONE:
                this.complete();
                break;
            case ScanButton.REMOVE_LAST:
                this.removeLast();
                break;
            case ScanButton.REMOVE_ALL:
                this.clearOutline();
                break;
        }
    }

    complete() {
        if (this.#outline.close()) {
            this.#finish();
        }
    }

    removeLast() {
        if (!this.#outline.removeLastPoint()) {
            return;
        }

        this.#view.removeLastPoint();

        if (this.#outline.points.length === 0) {
            this.clearOutline();
        }
    }

    hasPoints() {
        return this.#outline.points.length > 0;
    }

    removeLastFinished() {
        this.#finishedViews.pop()?.destroy();
    }

    // drops only the outline in progress
    clearOutline() {
        this.#view?.destroy();
        this.#view = null;
        this.#outline = new Outline();
    }

    // drops the outline in progress and everything finished
    discard() {
        this.clearOutline();

        for (const view of this.#finishedViews) {
            view.destroy();
        }

        this.#finishedViews = [];
    }

    #finish() {
        const points = this.#outline.points;
        const view = this.#view;
        view.close();
        this.#finishedViews.push(view);
        this.#view = null;
        this.#outline = new Outline();
        this.outlineFinished(points, view);
    }
}
//#endregion

//#region FloorState
class FloorState extends ScanOutlineState {
    getStep() {
        return ScanStep.FLOOR;
    }

    getPointMaterial(views) {
        return views.floorPointMaterial;
    }

    outlineFinished(points, view) {
        this.finished(points, view);
    }
}
//#endregion

//#region CeilingState
class CeilingState extends ScanSubstate {
    static #MIN_HEIGHT = 150;
    static #DEFAULT_HEIGHT = 250;
    static #MIN_DOWN_DOT = 0.9;

    #floorPoints;
    #floorView;
    #views;
    #ceilingView = null;

    constructor(floorPoints, floorView, views) {
        super();
        this.#floorPoints = floorPoints;
        this.#floorView = floorView;
        this.#views = views;
    }

    getStep() {
        return ScanStep.CEILING;
    }

    getPointMaterial(views) {
        return views.floorPointMaterial;
    }

    getViews() {
        return this.#ceilingView ? [this.#ceilingView] : [];
    }

    accepts(hit) {
        return hit.normal.dot(vec3.up()) <= -CeilingState.#MIN_DOWN_DOT
            && hit.position.y - this.#getFloorY() >= CeilingState.#MIN_HEIGHT;
    }

    addPoint(hit) {
        if (this.accepts(hit)) {
            this.#build(hit.position.y - this.#getFloorY());
        }
    }

    press(button) {
        if (button === ScanButton.BACK) {
            this.back();
        } else if (button === ScanButton.DONE) {
            this.#build(CeilingState.#DEFAULT_HEIGHT);
        }
    }

    discard() {
        if (!this.#ceilingView) {
            return;
        }

        this.#floorView.raise(0);
        this.#ceilingView.destroy();
        this.#ceilingView = null;
    }

    #getFloorY() {
        return this.#floorPoints[0].y;
    }

    #build(height) {
        const floorY = this.#getFloorY();
        this.#floorView.raise(height);
        this.#ceilingView = this.#views.createCeilingView();

        for (const point of this.#floorPoints) {
            this.#ceilingView.addPoint(new vec3(point.x, floorY + height, point.z));
        }

        this.#ceilingView.close();
        this.finished(new RoomBounds(this.#floorPoints, height));
    }
}
//#endregion

//#region AutoCeilingState
// builds the walls and ceiling at the default height without asking the player
class AutoCeilingState extends CeilingState {
    start() {
        this.press(ScanButton.DONE);
    }
}
//#endregion

//#region ScanSurfaceState
class ScanSurfaceState extends ScanOutlineState {
    static #MIN_HEIGHT = 20;

    #bounds;

    constructor(createView, bounds) {
        super(createView);
        this.#bounds = bounds;
    }

    getStep() {
        return ScanStep.SURFACES;
    }

    getPointMaterial(views) {
        return views.surfacePointMaterial;
    }

    accepts(hit) {
        return super.accepts(hit)
            && hit.position.y - this.#bounds.floorY >= ScanSurfaceState.#MIN_HEIGHT
            && this.#bounds.contains(hit.position);
    }

    isButtonActive(button) {
        switch (button) {
            case ScanButton.DONE:
                return true;
            case ScanButton.REMOVE_LAST:
                return this.hasPoints() || this.getViews().length > 0;
            default:
                return super.isButtonActive(button);
        }
    }

    outlineFinished(points, view) {
        view.raise(this.#bounds.floorY - points[0].y);
    }

    // an outline in progress is dropped whole, else the last finished surface goes
    removeLast() {
        if (this.hasPoints()) {
            this.clearOutline();
        } else {
            this.removeLastFinished();
        }
    }

    press(button) {
        switch (button) {
            case ScanButton.DONE:
                this.clearOutline();
                this.finished();
                break;
            case ScanButton.BACK:
                this.back();
                break;
            default:
                super.press(button);
        }
    }
}
//#endregion

//#region BuildSaveState
class BuildSaveState extends ScanSubstate {
    #area;
    #floor;
    #ceiling;
    #surfaces;
    #views;

    constructor(area, floor, ceiling, surfaces, views) {
        super();
        this.#area = area;
        this.#floor = floor;
        this.#ceiling = ceiling;
        this.#surfaces = surfaces;
        this.#views = views;
    }

    getStep() {
        return ScanStep.BUILD;
    }

    // the scan views are replaced by the area built under the anchor
    async start() {
        const room = {
            floor: this.#floor.points,
            height: this.#ceiling.points[0].y - this.#floor.points[0].y,
            surfaces: this.#surfaces.map((view) => view.points)
        };

        for (const view of [this.#floor, this.#ceiling, ...this.#surfaces]) {
            view.destroy();
        }

        try {
            await this.#area.save(room);
        } catch (error) {
            print("Area was not saved: " + error);
        }

        this.#views.fadeOut();
        this.finished();
    }
}
//#endregion

module.exports = {
    ScanSubstate, ScanOutlineState, FloorState, CeilingState, AutoCeilingState, ScanSurfaceState, BuildSaveState
};
