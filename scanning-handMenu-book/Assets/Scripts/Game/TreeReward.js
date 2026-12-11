const RoomBounds = require("../Scan/RoomBounds");

//#region TreeReward
// once the tree is fully grown the star comes on its top and the wand over the star;
// a circle drawn with the wand starts the snow
class TreeReward {
    // without a tree: close enough to pick the wand up without walking
    static #WAND_DISTANCE = 45;
    static #WAND_DROP = 20;
    // the star's lowest point sits this deep in the top of the tree, cm
    static #STAR_SINK = 3;
    // the wand hovers this high over the star (or over the tree without a star), cm
    static #WAND_ABOVE = 15;
    // a wand left hovering outside the room this long comes back over the star, seconds
    static #WAND_OUTSIDE_SECONDS = 2.5;
    static #HEIGHT_MARGIN = 10;
    static #SNOW_SHAPE = "circle";

    #wand;
    #shapes;
    #snow;
    #camera;
    #area;
    #tree;
    #star;
    #wandHand = null;
    #wandHome = null;
    #wandOutsideTime = 0;
    #bounds = null;
    #isListening = false;
    #isWaitingForShape = false;

    // snowStarted(): the circle was drawn, the snow is on
    snowStarted = null;

    // area: the scanned room (AnchorSystem), the snow fills it
    // tree: the star comes on its top, the wand over the star
    // star: PROP_06_Christmas_Star, optional
    constructor(wand, shapes, snow, camera, area, tree, star) {
        this.#wand = wand;
        this.#shapes = shapes;
        this.#snow = snow;
        this.#camera = camera;
        this.#area = area;
        this.#tree = tree ?? null;
        this.#star = star ?? null;
    }

    hide() {
        this.#isWaitingForShape = false;
        this.#wandHome = null;
        this.#setEnabled(this.#wand, false);
        this.#setEnabled(this.#star, false);
        this.#setEnabled(this.#snow, false);
    }

    // the star first (the wand goes over it); objects are placed before enabling,
    // the wand reads its position on start
    showWand() {
        const top = this.#getTop(this.#tree);
        let wandBase = top;

        if (this.#star && top) {
            this.#placeStar(top);
            wandBase = this.#getTop(this.#star) ?? top;
        }

        if (this.#wand) {
            this.#wandHome = wandBase
                ? wandBase.add(vec3.up().uniformScale(TreeReward.#WAND_ABOVE))
                : this.#getInFront();
            this.#wand.getTransform().setWorldPosition(this.#wandHome);
            this.#wand.enabled = true;
            this.#wandOutsideTime = 0;
            this.#bounds = new RoomBounds(this.#area.floor, this.#area.height);
        }

        this.#listenForShapes();
        this.#isWaitingForShape = true;
    }

    // a wand thrown out of the room (it flies through walls) comes back over the star
    update(deltaTime) {
        if (!this.#wandHome || !this.#wand?.enabled) {
            return;
        }

        const hand = this.#getWandHand();
        const position = this.#wand.getTransform().getWorldPosition();
        const isBusy = hand && (hand.isInHand() || hand.isThrown());

        if (!hand || isBusy || this.#bounds.containsLoosely(position, TreeReward.#HEIGHT_MARGIN)) {
            this.#wandOutsideTime = 0;
            return;
        }

        this.#wandOutsideTime += deltaTime;

        if (this.#wandOutsideTime >= TreeReward.#WAND_OUTSIDE_SECONDS) {
            this.#wandOutsideTime = 0;
            hand.placeAt(this.#wandHome);
            print("[TreeReward] the wand was out of the room, back over the tree");
        }
    }

    // the star stands upright on the middle of the tree, its lowest point a little inside the top,
    // its face (+Z of PROP_06_Christmas_Star) turned to the viewer
    #placeStar(treeTop) {
        const transform = this.#star.getTransform();
        const eye = this.#camera.getTransform().getWorldPosition();
        transform.setWorldRotation(quat.angleAxis(Math.atan2(eye.x - treeTop.x, eye.z - treeTop.z), vec3.up()));
        transform.setWorldPosition(treeTop);
        this.#star.enabled = true;
        const bounds = this.#getBounds(this.#star);

        if (bounds) {
            const lift = treeTop.y - TreeReward.#STAR_SINK - bounds.min.y;
            transform.setWorldPosition(treeTop.add(vec3.up().uniformScale(lift)));
        }
    }

    // over the middle of the object, at the height of its highest visible mesh; null when there is nothing to measure
    #getTop(object) {
        const bounds = this.#getBounds(object);

        if (!bounds) {
            return null;
        }

        const middle = object.getTransform().getWorldPosition();

        return new vec3(middle.x, bounds.max.y, middle.z);
    }

    // world box around the visible meshes, from their mesh bounds (right after a move too)
    #getBounds(object) {
        if (!object) {
            return null;
        }

        let min = null;
        let max = null;
        const visit = (current) => {
            if (!current.enabled) {
                return;
            }

            const matrix = current.getTransform().getWorldTransform();

            for (const visual of current.getComponents("Component.RenderMeshVisual")) {
                if (!visual.enabled || !visual.mesh) {
                    continue;
                }

                const a = visual.mesh.aabbMin;
                const b = visual.mesh.aabbMax;

                for (const x of [a.x, b.x]) {
                    for (const y of [a.y, b.y]) {
                        for (const z of [a.z, b.z]) {
                            const point = matrix.multiplyPoint(new vec3(x, y, z));
                            min = min ? new vec3(Math.min(min.x, point.x), Math.min(min.y, point.y), Math.min(min.z, point.z)) : point;
                            max = max ? new vec3(Math.max(max.x, point.x), Math.max(max.y, point.y), Math.max(max.z, point.z)) : point;
                        }
                    }
                }
            }

            for (let i = 0; i < current.getChildrenCount(); i++) {
                visit(current.getChild(i));
            }
        };
        visit(object);

        return min ? {min, max} : null;
    }

    // WandHandController on the wand; its scripts exist only once the wand was enabled
    #getWandHand() {
        if (!this.#wandHand) {
            this.#wandHand = this.#wand.getComponents("Component.ScriptComponent")
                .find((script) => typeof script.placeAt === "function") ?? null;
        }

        return this.#wandHand;
    }

    #getInFront() {
        const head = this.#camera.getTransform();
        // the camera looks along its back (-Z)
        const look = head.back;
        const forward = new vec3(look.x, 0, look.z).normalize();
        const spot = head.getWorldPosition().add(forward.uniformScale(TreeReward.#WAND_DISTANCE));

        return spot.sub(vec3.up().uniformScale(TreeReward.#WAND_DROP));
    }

    // the wand's scripts start only once it is enabled, and listeners cannot be removed: subscribe once
    #listenForShapes() {
        if (this.#isListening || !this.#shapes) {
            return;
        }

        this.#isListening = true;
        this.#shapes.addShapeListener((name) => this.#handleShape(name));
    }

    #handleShape(name) {
        if (this.#isWaitingForShape && name === TreeReward.#SNOW_SHAPE) {
            this.#isWaitingForShape = false;
            this.#showSnow();
            this.snowStarted?.();
        }
    }

    // the snow volume is centred on its pivot and sized by Scale, so it is stretched over the whole room:
    // a box along the longest floor edge, from the floor up to the ceiling
    #showSnow() {
        if (!this.#snow) {
            return;
        }

        const floor = this.#area.floor;
        const floorY = floor[0].y;
        const along = this.#getLongestEdge(floor);
        const across = new vec3(-along.z, 0, along.x);
        const us = floor.map((point) => point.dot(along));
        const vs = floor.map((point) => point.dot(across));
        const uMin = Math.min(...us);
        const uMax = Math.max(...us);
        const vMin = Math.min(...vs);
        const vMax = Math.max(...vs);
        const height = this.#area.height;

        // Area and Height of the VFX graph: the volume size at Scale 1
        const volume = this.#snow.getComponent("Component.VFXComponent").asset.properties;
        const middle = along.uniformScale((uMin + uMax) / 2).add(across.uniformScale((vMin + vMax) / 2));
        const transform = this.#snow.getTransform();
        transform.setWorldPosition(new vec3(middle.x, floorY + height / 2, middle.z));
        // the box is symmetric, so it does not matter which way along its axes Z looks
        transform.setWorldRotation(quat.lookAt(across, vec3.up()));
        transform.setWorldScale(new vec3((uMax - uMin) / volume.area, height / volume.height, (vMax - vMin) / volume.area));
        this.#snow.enabled = true;
    }

    // flat unit direction of the longest floor edge
    #getLongestEdge(floor) {
        let longest = vec3.right();
        let longestLength = 0;

        floor.forEach((start, i) => {
            const end = floor[(i + 1) % floor.length];
            const edge = new vec3(end.x - start.x, 0, end.z - start.z);

            if (edge.length > longestLength) {
                longest = edge.normalize();
                longestLength = edge.length;
            }
        });

        return longest;
    }

    #setEnabled(object, isEnabled) {
        if (object) {
            object.enabled = isEnabled;
        }
    }
}
//#endregion

module.exports = TreeReward;
