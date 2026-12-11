//#region ScanMarker
class ScanMarker {
    static #NAME = "ScanMarker";
    static #SIZE = new vec3(8, 0.5, 8);

    #object;
    #invalidMaterial;

    // material: null when a point cannot be placed here
    show(position, normal, material) {
        const transform = this.#object.getTransform();
        transform.setWorldPosition(position);
        transform.setWorldRotation(quat.rotationFromTo(vec3.up(), normal));
        const visual = this.#object.getComponent("Component.RenderMeshVisual");
        visual.mainMaterial = material || this.#invalidMaterial;
        this.#object.enabled = true;
    }

    hide() {
        this.#object.enabled = false;
    }

    constructor(factory, invalidMaterial) {
        this.#invalidMaterial = invalidMaterial;
        this.#object = factory.createBox(ScanMarker.#NAME, null, invalidMaterial);
        factory.setBoxSize(this.#object, ScanMarker.#SIZE);
        this.#object.enabled = false;
    }
}
//#endregion

module.exports = ScanMarker;
