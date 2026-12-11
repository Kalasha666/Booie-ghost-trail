//#region MeshFactory
class MeshFactory {
    #boxMesh;

    createBox(name, parent, material) {
        return this.#createObject(name, parent, material, this.#boxMesh);
    }

    // size in world units (parents are unscaled), whatever the source mesh dimensions are
    setBoxSize(object, size) {
        const meshSize = this.#boxMesh.aabbMax.sub(this.#boxMesh.aabbMin);
        object.getTransform().setLocalScale(new vec3(size.x / meshSize.x, size.y / meshSize.y, size.z / meshSize.z));
    }

    // flat, upward facing polygon from points local to the parent
    createPolygon(name, parent, material, points) {
        const builder = new MeshBuilder([
            {name: "position", components: 3},
            {name: "normal", components: 3},
            {name: "texture0", components: 2}
        ]);
        builder.topology = MeshTopology.Triangles;
        builder.indexType = MeshIndexType.UInt16;

        for (const point of points) {
            builder.appendVerticesInterleaved([point.x, point.y, point.z, 0, 1, 0, 0, 0]);
        }

        builder.appendIndices(this.#triangulate(points));
        builder.updateMesh();

        return this.#createObject(name, parent, material, builder.getMesh());
    }

    constructor(boxMesh) {
        this.#boxMesh = boxMesh;
    }

    #createObject(name, parent, material, mesh) {
        const object = global.scene.createSceneObject(name);

        if (parent) {
            object.setParent(parent);
        }

        const visual = object.createComponent("Component.RenderMeshVisual");
        visual.mesh = mesh;
        visual.mainMaterial = material;

        return object;
    }

    // ear clipping
    #triangulate(points) {
        const remaining = points.map((point, index) => index);
        const indices = [];
        let area = 0;

        for (let i = 0; i < points.length; i++) {
            const a = points[i];
            const b = points[(i + 1) % points.length];
            area += b.x * a.z - a.x * b.z;
        }

        if (area < 0) {
            remaining.reverse();
        }

        while (remaining.length > 3) {
            const ear = remaining.findIndex((index, i) => this.#isEar(points, remaining, i));

            if (ear < 0) {
                break;
            }

            const count = remaining.length;
            indices.push(remaining[(ear + count - 1) % count], remaining[ear], remaining[(ear + 1) % count]);
            remaining.splice(ear, 1);
        }

        indices.push(remaining[0], remaining[1], remaining[2]);

        return indices;
    }

    #isEar(points, remaining, i) {
        const count = remaining.length;
        const corner = [remaining[(i + count - 1) % count], remaining[i], remaining[(i + 1) % count]];
        const [a, b, c] = corner.map((index) => points[index]);

        if (this.#getTurn(a, b, c) <= 0) {
            return false;
        }

        return !remaining.some((index) => !corner.includes(index)
            && this.#getTurn(a, b, points[index]) >= 0
            && this.#getTurn(b, c, points[index]) >= 0
            && this.#getTurn(c, a, points[index]) >= 0);
    }

    // positive = left turn, seen from above
    #getTurn(a, b, c) {
        return (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
    }
}
//#endregion

module.exports = MeshFactory;
