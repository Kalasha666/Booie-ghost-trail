//#region TreeGrowth
// every item dropped into the box under the tree shows the next tree part
class TreeGrowth {
    // the box is ~17 cm wide, the zone is bigger so a throw does not need to be exact
    static #CATCH_RADIUS = 25;
    static #CATCH_HEIGHT = 40;
    static #ITEM_DURATION = 0.3;
    static #PART_DURATION = 0.6;
    static #BACK_OVERSHOOT = 1.70158;
    // node names in BoxTree_V1.glb, bottom to top; used when no parts are set in the Inspector
    static #PART_NAMES = ["tree_5", "tree_4", "tree_3", "tree_2", "tree_1"];

    grown = null;

    // tree parts shown so far: one for every item dropped into the box
    get shownCount() {
        return this.#shownCount;
    }

    #tree;
    #items;
    #parts;
    #itemScales;
    #partScales;
    #caught = new Set();
    #shownCount = 0;
    #animations = [];

    // parts go from the bottom of the tree to the top
    constructor(tree, items, parts) {
        this.#tree = tree;
        this.#items = items.filter((item) => item);
        this.#parts = parts.filter((part) => part);

        if (this.#parts.length === 0) {
            this.#parts = this.#findParts(tree);
        }

        this.#itemScales = this.#items.map((item) => item.getTransform().getLocalScale());
        this.#partScales = this.#parts.map((part) => part.getTransform().getLocalScale());
    }

    reset() {
        this.#caught.clear();
        this.#animations = [];
        this.#shownCount = 0;
        this.#items.forEach((item, i) => item.getTransform().setLocalScale(this.#itemScales[i]));
        this.#parts.forEach((part, i) => {
            part.getTransform().setLocalScale(this.#partScales[i]);
            part.enabled = false;
        });
    }

    update(deltaTime) {
        for (const item of this.#items) {
            if (!this.#caught.has(item) && item.enabled && this.#isReleased(item) && this.#isInBox(item)) {
                this.#catch(item);
            }
        }

        this.#animations = this.#animations.filter((animation) => animation(deltaTime));
    }

    // held and not yet grabbed items are kinematic, thrown ones are dynamic
    #isReleased(item) {
        const body = item.getComponent("Physics.BodyComponent");

        return !body || body.dynamic;
    }

    #isInBox(item) {
        const center = this.#tree.getTransform().getWorldPosition();
        const position = item.getTransform().getWorldPosition();
        const height = position.y - center.y;
        const flat = new vec3(position.x - center.x, 0, position.z - center.z);

        return height <= TreeGrowth.#CATCH_HEIGHT && flat.length <= TreeGrowth.#CATCH_RADIUS;
    }

    #catch(item) {
        this.#caught.add(item);
        const body = item.getComponent("Physics.BodyComponent");

        if (body) {
            body.dynamic = false;
            body.clearMotion();
        }

        this.#animations.push(this.#createItemAnimation(item));

        if (this.#shownCount < this.#parts.length) {
            this.#animations.push(this.#createPartAnimation(this.#shownCount));
            this.#shownCount++;
        }
    }

    // shrinks into the box, then hides
    #createItemAnimation(item) {
        const transform = item.getTransform();
        const start = transform.getWorldPosition();
        const target = this.#tree.getTransform().getWorldPosition();
        const scale = transform.getLocalScale();
        let time = 0;

        return (deltaTime) => {
            time = Math.min(time + deltaTime, TreeGrowth.#ITEM_DURATION);
            const t = time / TreeGrowth.#ITEM_DURATION;
            transform.setWorldPosition(vec3.lerp(start, target, t));
            transform.setLocalScale(scale.uniformScale(1 - t));

            if (t < 1) {
                return true;
            }

            item.enabled = false;
            return false;
        };
    }

    // pops out from nothing a bit past its size
    #createPartAnimation(index) {
        const part = this.#parts[index];
        const transform = part.getTransform();
        const scale = this.#partScales[index];
        let time = 0;
        transform.setLocalScale(vec3.zero());
        part.enabled = true;

        return (deltaTime) => {
            time = Math.min(time + deltaTime, TreeGrowth.#PART_DURATION);
            const t = time / TreeGrowth.#PART_DURATION;
            transform.setLocalScale(scale.uniformScale(this.#easeOutBack(t)));

            if (t < 1) {
                return true;
            }

            if (index === this.#parts.length - 1) {
                this.grown?.();
            }

            return false;
        };
    }

    #findParts(root) {
        const found = new Map();
        const visit = (object) => {
            if (TreeGrowth.#PART_NAMES.includes(object.name) && !found.has(object.name)) {
                found.set(object.name, object);
            }

            for (let i = 0; i < object.getChildrenCount(); i++) {
                visit(object.getChild(i));
            }
        };
        visit(root);

        const parts = TreeGrowth.#PART_NAMES.map((name) => found.get(name)).filter((part) => part);

        if (parts.length < TreeGrowth.#PART_NAMES.length) {
            print(`[TreeGrowth] found ${parts.length} of ${TreeGrowth.#PART_NAMES.length} tree parts, set treeParts on Manager`);
        }

        return parts;
    }

    #easeOutBack(t) {
        const c = TreeGrowth.#BACK_OVERSHOOT;
        const p = t - 1;

        return 1 + (c + 1) * p * p * p + c * p * p;
    }
}
//#endregion

module.exports = TreeGrowth;
