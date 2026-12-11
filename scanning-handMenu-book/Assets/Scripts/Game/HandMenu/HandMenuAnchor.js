// @input SceneObject menu {"hint": "HandMenu object: moved to the hand, hidden when the palm is not shown"}
// @input Component.Camera camera {"hint": "Camera the menu faces"}
// @input vec3 offset = {0, 0, 2} {"hint": "cm from the middle finger, in menu space: x screen-right, y up, z toward the camera"}
// @input float followSpeed = 12 {"hint": "Higher follows the hand faster"}
// @input bool isDebugVisible = false {"hint": "Keep the menu visible in front of the camera while no hand is shown (for Preview)"}

const {IK} = require("InteractionKit.lspkg/IK");

//#region HandMenuAnchor
class HandMenuAnchor {
    static #HAND_TYPE = "left";
    static #DEBUG_OFFSET = new vec3(0, -11, -50); // cm from the camera

    isShown = false;

    #isPlaced = false;

    constructor() {
        script.createEvent("UpdateEvent").bind(() => this.#onUpdate());
    }

    #onUpdate() {
        if (!this.isShown) {
            script.menu.enabled = false;
            this.#isPlaced = false;

            return;
        }

        const hand = IK.HandInputData.getHand(HandMenuAnchor.#HAND_TYPE);
        // The palm faces the camera while the system menu is shown on it
        const isVisible = hand.isTracked() && hand.isFacingCamera();

        script.menu.enabled = isVisible || script.isDebugVisible;

        if (!isVisible) {
            this.#isPlaced = false;

            if (script.isDebugVisible) {
                this.#placeInFrontOfCamera();
            }

            return;
        }

        this.#follow(hand.middleMidJoint.position);
    }

    #follow(handPoint) {
        const transform = script.menu.getTransform();
        const toCamera = script.camera.getTransform().getWorldPosition().sub(handPoint).normalize();
        const rotation = quat.lookAt(toCamera, vec3.up());
        const target = handPoint.add(rotation.multiplyVec3(script.offset));

        if (this.#isPlaced) {
            const blend = 1 - Math.exp(-script.followSpeed * getDeltaTime());

            transform.setWorldPosition(vec3.lerp(transform.getWorldPosition(), target, blend));
            transform.setWorldRotation(quat.slerp(transform.getWorldRotation(), rotation, blend));
        } else {
            transform.setWorldPosition(target);
            transform.setWorldRotation(rotation);
        }

        this.#isPlaced = true;
    }

    #placeInFrontOfCamera() {
        const cameraTransform = script.camera.getTransform();
        const rotation = cameraTransform.getWorldRotation();
        const offset = rotation.multiplyVec3(HandMenuAnchor.#DEBUG_OFFSET);
        const transform = script.menu.getTransform();
        transform.setWorldPosition(cameraTransform.getWorldPosition().add(offset));
        transform.setWorldRotation(rotation);
    }
}
//#endregion

const handMenuAnchor = new HandMenuAnchor();

script.setShown = (isShown) => {
    handMenuAnchor.isShown = isShown;
};
