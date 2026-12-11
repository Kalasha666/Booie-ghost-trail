const {IK} = require("InteractionKit.lspkg/IK");
const {InteractorInputType, InteractorTriggerType} = require("InteractionKit.lspkg/Core/Interactor/Interactor");

//#region PointerInput
class PointerInput {
    #panel;

    constructor(panel) {
        this.#panel = panel;
    }

    // ray the user is aiming with right now, or null
    getAimRay() {
        const aiming = IK.InteractionManager.getInteractorsByType(InteractorInputType.All)
            .find((interactor) => this.#isAiming(interactor));

        return aiming ? this.#toRay(aiming) : null;
    }

    getRequestedRays() {
        return IK.InteractionManager.getInteractorsByType(InteractorInputType.All)
            .filter((interactor) => this.#isRequested(interactor))
            .map((interactor) => this.#toRay(interactor));
    }

    #isRequested(interactor) {
        return this.#isAiming(interactor)
            && interactor.previousTrigger === InteractorTriggerType.None
            && interactor.currentTrigger !== InteractorTriggerType.None;
    }

    #isAiming(interactor) {
        return interactor.isActive() && interactor.isTargeting() && !this.#isBlocked(interactor)
            && Boolean(interactor.startPoint) && Boolean(interactor.direction);
    }

    // the pointer goes through the panel, but not through its buttons
    #isBlocked(interactor) {
        const target = interactor.currentInteractable;

        return Boolean(target) && target.sceneObject !== this.#panel;
    }

    #toRay(interactor) {
        return {start: interactor.startPoint, direction: interactor.direction};
    }
}
//#endregion

module.exports = PointerInput;
