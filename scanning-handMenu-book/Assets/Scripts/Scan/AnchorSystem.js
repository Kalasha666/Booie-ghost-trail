//#region AreaStorage
// keeps the anchor id and room points between sessions
class AreaStorage {
    static #KEY = "savedArea";

    save(anchorId, room) {
        const data = {
            anchorId,
            height: room.height,
            floor: this.#pack(room.floor),
            surfaces: room.surfaces.map((points) => this.#pack(points))
        };

        global.persistentStorageSystem.store.putString(AreaStorage.#KEY, JSON.stringify(data));
    }

    load() {
        const text = global.persistentStorageSystem.store.getString(AreaStorage.#KEY);

        if (!text) {
            return null;
        }

        const data = JSON.parse(text);

        return {
            anchorId: data.anchorId,
            room: {
                height: data.height,
                floor: this.#unpack(data.floor),
                surfaces: data.surfaces.map((points) => this.#unpack(points))
            }
        };
    }

    #pack(points) {
        return points.map((point) => [point.x, point.y, point.z]);
    }

    #unpack(points) {
        return points.map(([x, y, z]) => new vec3(x, y, z));
    }
}
//#endregion

//#region AreaAnchor
// pins an object to a real place, so it can be found again
class AreaAnchor {
    static #AREA = "game-room";

    #module = require("LensStudio:AnchorModule");
    #session = null;

    async save(object, position) {
        const session = await this.#openSession();
        await session.clearArea();
        const anchor = await session.createWorldAnchor(mat4.fromTranslation(position));
        await session.saveAnchor(anchor);
        print("[Anchor] saved " + anchor.id);
        this.#attach(object, anchor);

        return anchor.id;
    }

    async restore(object, anchorId) {
        print("[Anchor] restoring " + anchorId);
        const session = await this.#openSession();
        this.#attach(object, await session.resolveAnchor(anchorId));
    }

    isTracking(object) {
        const component = object.getComponent("Component.AnchorComponent");

        return !!component && component.state === AnchorModule.AnchorTrackingState.Tracking;
    }

    async #openSession() {
        if (!this.#session) {
            const options = new AnchorModule.AnchorSessionOptions();
            options.area = AreaAnchor.#AREA;
            this.#session = await this.#module.openSession(options);
        }

        return this.#session;
    }

    #attach(object, anchor) {
        const component = object.createComponent("Component.AnchorComponent");
        component.onStateChanged.add((state) => print("[Anchor] state " + state));
        component.anchor = anchor;
    }
}
//#endregion

//#region AreaBuilder
// turns room points into visible colliders
class AreaBuilder {
    static #GROUND_NAME = "GroundCollider";
    static #GROUND_THICKNESS = 100;
    static #GROUND_MARGIN = 100;

    #views;

    constructor(views) {
        this.#views = views;
    }

    // room points are local to the parent
    build(parent, room) {
        this.#buildGround(parent, room.floor);
        const up = vec3.up().uniformScale(room.height);
        const ceiling = room.floor.map((point) => point.add(up));
        this.#buildOutline(this.#views.createFloorView(parent), room.floor, room.height);
        this.#buildOutline(this.#views.createCeilingView(parent), ceiling, 0);

        for (const points of room.surfaces) {
            const drop = room.floor[0].y - points[0].y;
            this.#buildOutline(this.#views.createSurfaceView(parent), points, drop);
        }
    }

    // a flat mesh lets fast items pass through, a thick box stops them
    #buildGround(parent, floor) {
        const xs = floor.map((point) => point.x);
        const zs = floor.map((point) => point.z);
        const minX = Math.min(...xs);
        const maxX = Math.max(...xs);
        const minZ = Math.min(...zs);
        const maxZ = Math.max(...zs);
        const y = floor[0].y - AreaBuilder.#GROUND_THICKNESS / 2;
        const shape = Shape.createBoxShape();
        shape.size = new vec3(
            maxX - minX + AreaBuilder.#GROUND_MARGIN * 2,
            AreaBuilder.#GROUND_THICKNESS,
            maxZ - minZ + AreaBuilder.#GROUND_MARGIN * 2
        );
        const object = global.scene.createSceneObject(AreaBuilder.#GROUND_NAME);
        object.setParent(parent);
        object.getTransform().setLocalPosition(new vec3((minX + maxX) / 2, y, (minZ + maxZ) / 2));
        object.createComponent("Physics.ColliderComponent").shape = shape;
    }

    #buildOutline(view, points, sideHeight) {
        for (const point of points) {
            view.addPoint(point);
        }

        view.close();
        view.raise(sideHeight);
        view.convertToColliders();
    }
}
//#endregion

//#region AnchorSystem
// saves the scanned room and restores it; the only class used from outside
class AnchorSystem {
    static #ROOT_NAME = "AreaRoot";

    #storage = new AreaStorage();
    #anchor = new AreaAnchor();
    #builder;
    #root = null;
    // local to the root
    #floor = [];
    #height = 0;

    constructor(views) {
        this.#builder = new AreaBuilder(views);
    }

    // the floor outline in world space
    get floor() {
        const matrix = this.#root.getTransform().getWorldTransform();

        return this.#floor.map((point) => matrix.multiplyPoint(point));
    }

    // from the floor to the ceiling, cm
    get height() {
        return this.#height;
    }

    get isTracking() {
        return !!this.#root && this.#anchor.isTracking(this.#root);
    }

    // false when nothing is saved
    async restore() {
        const saved = this.#storage.load();

        if (!saved) {
            return false;
        }

        // empty until the anchor is found
        this.#createRoot(vec3.zero());
        await this.#anchor.restore(this.#root, saved.anchorId);

        return true;
    }

    // call once the restored anchor is tracking
    buildRestored() {
        const {room} = this.#storage.load();
        this.#floor = room.floor;
        this.#height = room.height;
        this.#builder.build(this.#root, room);
    }

    // room points are in world space, they are stored local to the floor center
    async save(room) {
        const sum = room.floor.reduce((total, point) => total.add(point), vec3.zero());
        const average = sum.uniformScale(1 / room.floor.length);
        const center = new vec3(average.x, room.floor[0].y, average.z);
        const toLocal = (points) => points.map((point) => point.sub(center));
        const local = {height: room.height, floor: toLocal(room.floor), surfaces: room.surfaces.map(toLocal)};
        this.#floor = local.floor;
        this.#height = local.height;
        this.#createRoot(center);
        this.#builder.build(this.#root, local);
        this.#storage.save(await this.#anchor.save(this.#root, center), local);
    }

    destroy() {
        this.#root?.destroy();
        this.#root = null;
    }

    #createRoot(position) {
        this.#root = global.scene.createSceneObject(AnchorSystem.#ROOT_NAME);
        this.#root.getTransform().setWorldPosition(position);
    }
}
//#endregion

module.exports = AnchorSystem;
