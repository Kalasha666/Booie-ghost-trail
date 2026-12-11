// @input string tool = "Hand" {"widget": "combobox", "values": [{"label": "Hand", "value": "Hand"}, {"label": "Book", "value": "Book"}, {"label": "Wand", "value": "Wand"}]}
// @input bool isEnabled = true {"hint": "Locked tools show the lock icon and ignore presses"}
// @input SceneObject primaryObject {"hint": "Shown while the tool is active"}
// @input SceneObject secondaryObject {"hint": "Shown while the tool is not active"}
// @input Component.ScriptComponent primaryButton {"hint": "UI Kit Button on the primary object, pressing an active tool again"}
// @input Component.ScriptComponent secondaryButton {"hint": "UI Kit Button on the secondary object"}
// @input Component.ScriptComponent secondaryContent {"hint": "UI Kit ElementContent on the secondary object"}
// @input Asset.Texture activeIcon {"hint": "Icon of an unlocked tool"}
// @input Asset.Texture lockIcon {"hint": "Icon of a locked tool"}

//#region HandMenuButton
class HandMenuButton {
    constructor() {
        script.createEvent("OnStartEvent").bind(() => this.#onStart());
    }

    setActive(isActive) {
        script.primaryObject.enabled = isActive;
        script.secondaryObject.enabled = !isActive;
    }

    setEnabled(isEnabled) {
        script.isEnabled = isEnabled;
        script.secondaryContent.leadingIcon = isEnabled ? script.activeIcon : script.lockIcon;
    }

    #onStart() {
        script.primaryButton.onTriggerUp.add(() => this.#onTriggerUp());
        script.secondaryButton.onTriggerUp.add(() => this.#onTriggerUp());
        this.setEnabled(script.isEnabled);
    }

    #onTriggerUp() {
        if (script.isEnabled) {
            script.pressed?.(script.tool);
        }
    }
}
//#endregion

const handMenuButton = new HandMenuButton();

// pressed(tool) is set by HandMenu
script.pressed = null;
script.setActive = (isActive) => handMenuButton.setActive(isActive);
script.setEnabled = (isEnabled) => handMenuButton.setEnabled(isEnabled);
