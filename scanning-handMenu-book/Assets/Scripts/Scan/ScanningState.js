const {ScanningPopup} = require("./ScanningPopup");
const {FloorState, AutoCeilingState, ScanSurfaceState, BuildSaveState} = require("./ScanSubstates");

//#region ScanningState
class ScanningState {
    static #RAY_LENGTH = 500;

    // finished()
    finished = null;

    #popup;
    #input;
    #raycaster;
    #marker;
    #views;
    #substates = [];
    #area;
    #audio;

    constructor(popupRefs, input, raycaster, marker, views, area, audio) {
        this.#area = area;
        this.#audio = audio;
        this.#popup = new ScanningPopup(popupRefs);
        this.#input = input;
        this.#raycaster = raycaster;
        this.#marker = marker;
        this.#views = views;
    }

    get #substate() {
        return this.#substates[this.#substates.length - 1] || null;
    }

    enter() {
        this.#popup.open();
        const floor = new FloorState(() => this.#views.createFloorView());
        floor.finished = (points, view) => this.#push(this.#createCeiling(points, view));
        this.#push(floor);
        this.#audio.playSpeech([this.#audio.SpeechName.SETUP_PLAYGROUND]);
    }

    exit() {
        this.#audio.stopSpeech();
        this.#discardAll();
        this.#marker.hide();
        this.#popup.close();
    }

    update() {
        if (!this.#substate) {
            return;
        }

        this.#handlePresses();

        if (!this.#substate) {
            return;
        }

        this.#popup.setActiveButtons(this.#substate);
        this.#updateMarker();

        for (const ray of this.#input.getRequestedRays()) {
            this.#castRay(ray, (hit) => this.#substate?.addPoint(hit));
        }
    }

    #createCeiling(points, floorView) {
        const ceiling = new AutoCeilingState(points, floorView, this.#views);
        ceiling.finished = () => this.#push(this.#createBuild());

        return ceiling;
    }

    #createSurfaces(bounds) {
        const surfaces = new ScanSurfaceState(() => this.#views.createSurfaceView(), bounds);
        surfaces.finished = () => this.#push(this.#createBuild());

        return surfaces;
    }

    // Build & Save is not pushed yet, so only the states before it give their views
    #createBuild() {
        const [floor, ceiling, surfaces = []] =this.#substates.map((substate) => substate.getViews());
        const build = new BuildSaveState(this.#area, floor[0], ceiling[0], surfaces, this.#views);
        build.finished = () => this.#complete();

        return build;
    }

    // the built area stays in the scene, so nothing is discarded
    #complete() {
        this.#substates = [];
        this.finished();
    }

    #push(substate) {
        substate.back = () => this.#goBack();
        this.#substates.push(substate);
        this.#show(substate);
        substate.start();
    }

    #goBack() {
        this.#substates.pop().discard();
        const previous = this.#substate;
        previous.discard();
        this.#show(previous);
    }

    #discardAll() {
        for (const substate of [...this.#substates].reverse()) {
            substate.discard();
        }

        this.#substates = [];
    }

    #show(substate) {
        this.#popup.show(substate.getStep());
    }

    #handlePresses() {
        const button = this.#popup.takePress();

        if (button) {
            this.#substate.press(button);
        }
    }

    #updateMarker() {
        const ray = this.#input.getAimRay();

        if (!ray) {
            this.#marker.hide();

            return;
        }

        this.#castRay(ray, (hit) => this.#showMarker(hit));
    }

    #castRay(ray, hitFound) {
        const end = ray.start.add(ray.direction.uniformScale(ScanningState.#RAY_LENGTH));
        this.#raycaster.cast(ray.start, end, hitFound);
    }

    // the hit test answers later, the substate may be gone by then
    #showMarker(hit) {
        if (this.#substate) {
            const material = this.#substate.accepts(hit) ? this.#substate.getPointMaterial(this.#views) : null;
            this.#marker.show(hit.position, hit.normal, material);
        }
    }
}
//#endregion

module.exports = ScanningState;
