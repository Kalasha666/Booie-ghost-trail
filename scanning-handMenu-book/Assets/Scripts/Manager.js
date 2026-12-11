// @input Component.Text titleText
// @input Component.Text guideText
// @input Component.Image image
// @input Asset.Texture floorImage
// @input Asset.Texture ceilingImage
// @input Asset.Texture surfacesImage
// @input Component.ScriptComponent doneButton
// @input Component.ScriptComponent removeLastButton
// @input Component.ScriptComponent removeAllButton
// @input Component.ScriptComponent backButton
// @input Component.ScriptComponent backPlate
// @input Asset.RenderMesh boxMesh
// @input Asset.Material wallMaterial
// @input Asset.Material surfaceMaterial
// @input Asset.Material groundMaterial
// @input Asset.Material invalidMaterial
// @input Asset.Material floorPointMaterial
// @input Component.ScriptComponent handMenu
// @input Component.ScriptComponent handMenuAnchor
// @input Component.Camera camera
// @input SceneObject bookRoot
// @input SceneObject bookContent
// @input Component.AnimationPlayer bookAnimationPlayer
// @input Component.Text bookTitleText
// @input Component.Text bookBodyText
// @input Component.ScriptComponent bookPrevButton
// @input Component.ScriptComponent bookNextButton
// @input Component.ScriptComponent bookCloseButton
// @input SceneObject anchorPopup
// @input SceneObject[] gameObjects {"hint":"Enabled only while the game state is active"}
// @input SceneObject boxTree {"hint":"Placed in the middle of the scanned room"}
// @input SceneObject[] randomObjects {"hint":"Placed randomly in the scanned room"}
// @input SceneObject[] treeParts {"hint":"Tree parts from the bottom up, one shows for every item dropped into the box"}
// @input SceneObject wand {"hint":"Shows over the star on the top of the tree when the tree is fully grown"}
// @input Component.ScriptComponent wandShapes {"hint":"ShapeGestureController on the wand"}
// @input SceneObject star {"hint":"PROP_06_Christmas_Star: comes on the top of the tree when it is fully grown, the wand over it"}
// @input SceneObject snow {"hint":"Fills the scanned room when a circle is drawn with the wand"}
// @input Component.ScriptComponent story {"hint":"BooieStory on the ghost: Booie is there from the start and introduces himself before the scan. Empty = no story"}
// @input Component.ScriptComponent audioManager
const BookPages = require("./Game/Book/BookPages");
const BookPopup = require("./Game/Book/BookPopup");
const GameState = require("./Game/GameState");
const GameStateMachine = require("./Game/GameStateMachine");
const ItemReturn = require("./Game/ItemReturn");
const IntroState = require("./Game/IntroState");
const OutroState = require("./Game/OutroState");
const RoomLayout = require("./Game/RoomLayout");
const TreeGrowth = require("./Game/TreeGrowth");
const TreeReward = require("./Game/TreeReward");
const PointerInput = require("./Input/PointerInput");
const SurfaceRaycaster = require("./Input/SurfaceRaycaster");
const AnchorSystem = require("./Scan/AnchorSystem");
const MeshFactory = require("./Scan/MeshFactory");
const {OutlineViewFactory} = require("./Scan/OutlineSystem");
const ScanMarker = require("./Scan/ScanMarker");
const ScanningState = require("./Scan/ScanningState");

//#region Manager
class Manager {
    #input = new PointerInput(script.backPlate.sceneObject);
    #raycaster = new SurfaceRaycaster();
    #views = null;
    #machine = null;

    constructor() {
        script.createEvent("OnStartEvent").bind(() => this.#onStart());
    }

    #onStart() {
        const meshFactory = new MeshFactory(script.boxMesh);
        this.#views = new OutlineViewFactory(
            meshFactory,
            script.wallMaterial,
            script.groundMaterial,
            script.surfaceMaterial,
            script.floorPointMaterial
        );

        const marker = new ScanMarker(meshFactory, script.invalidMaterial);
        const area = new AnchorSystem(this.#views);

        const popupRefs = {
            backPlate: script.backPlate,
            titleText: script.titleText,
            guideText: script.guideText,
            image: script.image,
            floorImage: script.floorImage,
            ceilingImage: script.ceilingImage,
            surfacesImage: script.surfacesImage,
            backButton: script.backButton,
            doneButton: script.doneButton,
            removeLastButton: script.removeLastButton,
            removeAllButton: script.removeAllButton
        };

        const scanning = new ScanningState(
            popupRefs,
            this.#input,
            this.#raycaster,
            marker,
            this.#views,
            area,
            script.audioManager
        );

        const book = new BookPopup({
            script,
            root: script.bookRoot,
            content: script.bookContent,
            animationPlayer: script.bookAnimationPlayer,
            titleText: script.bookTitleText,
            bodyText: script.bookBodyText,
            prevButton: script.bookPrevButton,
            nextButton: script.bookNextButton,
            closeButton: script.bookCloseButton,
            camera: script.camera
        });

        // the ghost leads the story from the start, so it is not one of the game-only objects
        const story = script.story ?? null;
        const storyObject = story?.getSceneObject() ?? null;
        const gameObjects = (script.gameObjects ?? []).filter((object) => !storyObject || !object?.isSame(storyObject));

        const game = new GameState(
            script.handMenu,
            script.handMenuAnchor,
            book,
            BookPages.GAMEPLAY_HELP,
            gameObjects,
            new RoomLayout(area, script.boxTree, script.randomObjects),
            new TreeGrowth(script.boxTree, script.randomObjects, script.treeParts),
            new TreeReward(script.wand, script.wandShapes, script.snow, script.camera.getSceneObject(), area, script.boxTree, script.star),
            story,
            new ItemReturn(area, script.randomObjects),
            script.audioManager
        );

        this.#machine = new GameStateMachine(
            new IntroState(area, script.anchorPopup, this.#views, script.audioManager),
            scanning,
            game,
            new OutroState(script.audioManager),
            story,
            script.audioManager
        );

        script.createEvent("UpdateEvent").bind(() => this.#onUpdate());
        if (story) {
            storyObject.enabled = true;
            story.start();
        }

        this.#machine.start();
    }

    #onUpdate() {
        this.#views.update(getDeltaTime());
        this.#machine.update(getDeltaTime());
    }
}
//#endregion

new Manager();
