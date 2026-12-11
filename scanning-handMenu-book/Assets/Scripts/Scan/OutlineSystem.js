//#region Outline
// the points of one polygon and the rules for adding them
class Outline {
    static #MIN_POINTS = 3;
    static #SNAP_DISTANCE = 20;
    static #CLOSE_DISTANCE = 15;
    static #HEIGHT_TOLERANCE = 10;

    #points = [];
    #isClosed = false;

    get points() {
        return this.#points;
    }

    get isClosed() {
        return this.#isClosed;
    }

    get canClose() {
        return !this.#isClosed && this.#points.length >= Outline.#MIN_POINTS;
    }

    canAddPoint(position) {
        if (this.#isClosed) {
            return false;
        }

        if (this.#points.length === 0) {
            return true;
        }

        if (Math.abs(position.y - this.#points[0].y) > Outline.#HEIGHT_TOLERANCE) {
            return false;
        }

        const point = this.#flatten(position);

        return this.#isSnap(point)
            || !this.#points.some((other) => point.distance(other) <= Outline.#CLOSE_DISTANCE);
    }

    addPoint(position) {
        if (!this.canAddPoint(position)) {
            return false;
        }

        const point = this.#flatten(position);

        if (this.#isSnap(point)) {
            return this.close();
        }

        this.#points.push(point);

        return true;
    }

    removeLastPoint() {
        if (this.#isClosed || this.#points.length === 0) {
            return false;
        }

        this.#points.pop();

        return true;
    }

    close() {
        if (!this.canClose) {
            return false;
        }

        this.#isClosed = true;

        return true;
    }

    // every point after the first sits at the first point's height
    #flatten(position) {
        return this.#points.length === 0 ? position : new vec3(position.x, this.#points[0].y, position.z);
    }

    #isSnap(point) {
        return this.#points.length >= Outline.#MIN_POINTS
            && point.distance(this.#points[0]) <= Outline.#SNAP_DISTANCE;
    }
}
//#endregion

//#region OutlineView
// draws one outline: point cubes, sides and top
class OutlineView {
    static #POINT_NAME = "OutlinePoint";
    static #SIDE_NAME = "OutlineSide";
    static #TOP_NAME = "OutlineTop";
    static #POINT_SIZE = 5;
    static #SIDE_WIDTH = 2;
    static #STRIP_HEIGHT = 1;
    static #GROW_SECONDS = 0.8;

    #factory;
    #pointMaterial;
    #sideMaterial;
    #topMaterial;
    #renderOrder;
    #points = [];
    #cubes = [];
    #sides = [];
    #top = null;
    #sideHeight = 0;
    #growTime = OutlineView.#GROW_SECONDS;
    #parent;

    get points() {
        return this.#points;
    }

    // positions are local to the parent, world positions without one
    addPoint(position) {
        const cube = this.#factory.createBox(OutlineView.#POINT_NAME, this.#parent, this.#pointMaterial);
        this.#setRenderOrder(cube);
        cube.getTransform().setLocalPosition(position);
        this.#factory.setBoxSize(cube, vec3.one().uniformScale(OutlineView.#POINT_SIZE));

        if (this.#points.length > 0) {
            this.#addSide(this.#points[this.#points.length - 1], position);
        }

        this.#points.push(position);
        this.#cubes.push(cube);
    }

    // only for an outline that is not closed yet
    removeLastPoint() {
        this.#cubes.pop().destroy();
        this.#points.pop();

        if (this.#points.length > 0) {
            this.#sides.pop().object.destroy();
        }
    }

    // closes the loop and builds the top polygon, the sides stay flat strips
    close() {
        this.#addSide(this.#points[this.#points.length - 1], this.#points[0]);
        this.#top = this.#factory.createPolygon(OutlineView.#TOP_NAME, this.#parent, this.#topMaterial, this.#points);
        this.#setRenderOrder(this.#top);
    }

    // sideHeight: positive raises walls, negative drops sides to the floor
    raise(sideHeight) {
        this.#sideHeight = sideHeight;
        this.#growTime = 0;
    }

    // adds colliders to the sides and top, the point cubes go
    convertToColliders() {
        this.#applyGrowth(1);
        this.#growTime = OutlineView.#GROW_SECONDS;

        for (const object of [this.#top, ...this.#sides.map((side) => side.object)]) {
            const shape = Shape.createMeshShape();
            shape.mesh = object.getComponent("Component.RenderMeshVisual").mesh;
            object.createComponent("Physics.ColliderComponent").shape = shape;
        }

        for (const cube of this.#cubes) {
            cube.destroy();
        }

        this.#cubes = [];
    }

    update(deltaTime) {
        if (this.#growTime >= OutlineView.#GROW_SECONDS) {
            return;
        }

        this.#growTime = Math.min(this.#growTime + deltaTime, OutlineView.#GROW_SECONDS);
        this.#applyGrowth(this.#growTime / OutlineView.#GROW_SECONDS);
    }

    destroy() {
        this.#growTime = OutlineView.#GROW_SECONDS;

        for (const object of [this.#top, ...this.#cubes, ...this.#sides.map((side) => side.object)]) {
            object?.destroy();
        }
    }

    constructor(factory, pointMaterial, sideMaterial, topMaterial, renderOrder, parent) {
        this.#parent = parent;
        this.#factory = factory;
        this.#pointMaterial = pointMaterial;
        this.#sideMaterial = sideMaterial;
        this.#topMaterial = topMaterial;
        this.#renderOrder = renderOrder;
    }

    #addSide(from, to) {
        const direction = to.sub(from);
        const object = this.#factory.createBox(OutlineView.#SIDE_NAME, this.#parent, this.#pointMaterial);
        this.#setRenderOrder(object);
        const side = {object, middle: from.add(to).uniformScale(0.5), length: direction.length};
        object.getTransform().setLocalRotation(quat.angleAxis(Math.atan2(direction.x, direction.z), vec3.up()));
        this.#setSideHeight(side, OutlineView.#STRIP_HEIGHT);
        this.#sides.push(side);
    }

    #applyGrowth(progress) {
        for (const side of this.#sides) {
            side.object.getComponent("Component.RenderMeshVisual").mainMaterial = this.#sideMaterial;
            this.#setSideHeight(side, this.#sideHeight * progress);
        }
    }

    #setRenderOrder(object) {
        object.getComponent("Component.RenderMeshVisual").setRenderOrder(this.#renderOrder);
    }

    #setSideHeight(side, height) {
        side.object.getTransform().setLocalPosition(side.middle.add(vec3.up().uniformScale(height / 2)));
        const size = Math.max(Math.abs(height), OutlineView.#STRIP_HEIGHT);
        this.#factory.setBoxSize(side.object, new vec3(OutlineView.#SIDE_WIDTH, size, side.length));
    }
}
//#endregion

//#region MaterialFade
// lowers the alpha of the materials to zero
class MaterialFade {
    static #SECONDS = 5;

    #passes;
    #startAlphas;
    #time = 0;

    update(deltaTime) {
        if (this.#time >= MaterialFade.#SECONDS) {
            return;
        }

        this.#time = Math.min(this.#time + deltaTime, MaterialFade.#SECONDS);
        const left = 1 - this.#time / MaterialFade.#SECONDS;

        this.#passes.forEach((pass, index) => {
            const color = pass.baseColor;
            pass.baseColor = new vec4(color.r, color.g, color.b, this.#startAlphas[index] * left);
        });
    }

    constructor(materials) {
        this.#passes = materials.map((material) => material.mainPass);
        this.#startAlphas = this.#passes.map((pass) => pass.baseColor.a);
    }
}
//#endregion

//#region OutlineViewFactory
// creates the views with their materials and animates them
class OutlineViewFactory {
    static #FLOOR_RENDER_ORDER = 0;
    static #SURFACE_RENDER_ORDER = 1;

    #factory;
    #wallMaterial;
    #groundMaterial;
    #surfaceMaterial;
    #floorPointMaterial;
    #views = [];
    #fade = null;

    get floorPointMaterial() {
        return this.#floorPointMaterial;
    }

    get surfacePointMaterial() {
        return this.#surfaceMaterial;
    }

    constructor(factory, wallMaterial, groundMaterial, surfaceMaterial, floorPointMaterial) {
        this.#factory = factory;
        this.#wallMaterial = wallMaterial;
        this.#groundMaterial = groundMaterial;
        this.#surfaceMaterial = surfaceMaterial;
        this.#floorPointMaterial = floorPointMaterial;
    }

    createFloorView(parent = null) {
        return this.#create(
            this.#floorPointMaterial,
            this.#wallMaterial,
            this.#groundMaterial,
            OutlineViewFactory.#FLOOR_RENDER_ORDER,
            parent
        );
    }

    createSurfaceView(parent = null) {
        return this.#create(
            this.#surfaceMaterial,
            this.#surfaceMaterial,
            this.#surfaceMaterial,
            OutlineViewFactory.#SURFACE_RENDER_ORDER,
            parent
        );
    }

    createCeilingView(parent = null) {
        return this.#create(
            this.#floorPointMaterial,
            this.#wallMaterial,
            this.#wallMaterial,
            OutlineViewFactory.#FLOOR_RENDER_ORDER,
            parent
        );
    }

    fadeOut() {
        this.#fade = new MaterialFade([this.#wallMaterial, this.#groundMaterial, this.#surfaceMaterial]);
    }

    update(deltaTime) {
        for (const view of this.#views) {
            view.update(deltaTime);
        }

        this.#fade?.update(deltaTime);
    }

    #create(pointMaterial, sideMaterial, topMaterial, renderOrder, parent) {
        const view = new OutlineView(this.#factory, pointMaterial, sideMaterial, topMaterial, renderOrder, parent);
        this.#views.push(view);

        return view;
    }
}
//#endregion

module.exports = {Outline, OutlineViewFactory};
