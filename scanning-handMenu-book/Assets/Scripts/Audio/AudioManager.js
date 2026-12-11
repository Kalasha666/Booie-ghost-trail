/*
 * AUDIO: how to use
 *
 * Two channels play at the same time:
 *   music  - one track, loops forever
 *   speech - plays once, and the music gets quieter while it plays
 *
 * PLAY AUDIO FROM A STATE
 * Every state (Intro, Scanning, Game, Outro) has this.#audio. Call it in enter(), exit() or any other method:
 *
 *   // one speech
 *   this.#audio.playSpeech([this.#audio.SpeechName.HAVE_PRESENT]);
 *
 *   // several, one after another
 *   this.#audio.playSpeech([this.#audio.SpeechName.ADVENTURE_BEGINS, this.#audio.SpeechName.FOLLOW_ME]);
 *
 *   // call something when all of them have played (not when they are cut off)
 *   this.#audio.playSpeech([this.#audio.SpeechName.LETS_BEGIN], () => print("done"));
 *
 *   // only if nothing is said right now (short reactions, e.g. a touch)
 *   this.#audio.playSpeechIfQuiet([this.#audio.SpeechName.TOUCH]);
 *
 *   this.#audio.isSpeaking();
 *   this.#audio.stopSpeech();
 *   this.#audio.stopMusic();
 *
 * A new playSpeech() cuts off the speech that is playing.
 * To stop a speech when its state ends, call stopSpeech() in exit().
 *
 * To use audio in a new class, pass script.audioManager to it in Manager.js.
 *
 * SETUP IN THE SCENE (object "Audio")
 *   Audio          - this script: Music Player, Speech Player, Speech Tracks (all speech files)
 *   Audio > Music  - AudioComponent with the background music, its volume is the music volume
 *   Audio > Speech - AudioComponent for speech, its volume is the speech volume
 *
 * CHANGE THE BACKGROUND MUSIC
 *   In the editor: select Audio > Music and replace its audio track.
 *   While the game runs: this.#audio.playMusic(track), where track is an audio asset
 *   received through an input in Manager.js.
 *
 * ADD A SPEECH FILE
 *   1. Put the file in Assets/Audio.
 *   2. Select "Audio" and add the file to Speech Tracks.
 *   3. Add its name (without .mp3) to SpeechName below.
 *
 * REPLACE A SPEECH FILE
 *   Add the new file as above and change the name in SpeechName. The code that plays it stays the same.
 *
 * If a speech doesn't play, look for "[Audio] speech not found" in the Logger:
 * the name in SpeechName doesn't match any file in Speech Tracks.
 */

// @input Component.AudioComponent musicPlayer
// @input Component.AudioComponent speechPlayer
// @input Asset.AudioTrackAsset[] speechTracks

//#region SpeechName
// file names of the speech tracks in Assets/Audio
class SpeechName {
    static NAME = "0-Booie-what-is-your-name";
    static SNOW = "1-Booie-lets-make-it-snow-everywhere";
    static ALMOST_CHRISTMAS = "2-Booie-christmas-is-almost-here";
    static BRING_MAGIC_BACK = "3-Booie-together-bring-magic-back";
    static LETS_BEGIN = "4-Booie-lets-begin-macical-advanture";
    static SETUP_PLAYGROUND = "5-Booie-setup-playground";
    static ADVENTURE_BEGINS = "6-Booie-christmas-advanture-begin";
    static FOLLOW_ME = "7-Booie-follow-me-my-friend";
    static HAVE_PRESENT = "8-Booie-phew-have-present";
    static PUT_ON_TREE = "9-Booie-try-put-it-on-tree";
    static ALL_TOYS_ON_TREE = "10-Booie-lets-put-all-toys-on-tree";
    static ONE_MORE_THING = "11-Booie-one-more-magical-thing";
    static MERRY_CHRISTMAS = "12-Booie-merry-christmas";
    static TOUCH = "Booie-touch";
}
//#endregion

//#region AudioManager
class AudioManager {
    static #DUCK_FACTOR = 0.3;
    static #FADE_SECONDS = 1;

    #music;
    #speech;
    #tracks;
    #musicVolume;
    #queue = [];
    #finished = null;

    constructor(music, speech, tracks) {
        this.#music = music;
        this.#musicVolume = music.volume;
        this.#speech = speech;
        this.#speech.setOnFinish(() => this.#handleSpeechEnded());
        this.#tracks = tracks;
        // the default track is set on the music component in the scene
        this.#startMusic();
    }

    playMusic(track) {
        if (this.#music.isPlaying() && this.#music.audioTrack.isSame(track)) {
            return;
        }

        if (this.#music.isPlaying()) {
            this.#music.stop(false);
        }

        this.#music.audioTrack = track;
        this.#startMusic();
    }

    stopMusic() {
        this.#music.stop(true);
    }

    // plays the files one after another, replacing the current speech;
    // finished() is called when the last one ends (not when they are cut off)
    playSpeech(names, finished) {
        this.stopSpeech();
        this.#queue = names.map((name) => this.#findTrack(name)).filter((track) => track);

        if (this.#queue.length > 0) {
            this.#finished = finished ?? null;
            this.#music.volume = this.#musicVolume * AudioManager.#DUCK_FACTOR;
            this.#playNextTrack();
        } else {
            finished?.();
        }
    }

    // plays only if nothing is said right now; true if it plays
    playSpeechIfQuiet(names) {
        if (this.isSpeaking()) {
            return false;
        }

        this.playSpeech(names);
        return true;
    }

    isSpeaking() {
        return this.#queue.length > 0 || this.#speech.isPlaying();
    }

    stopSpeech() {
        this.#queue = [];
        this.#finished = null;

        if (this.#speech.isPlaying()) {
            this.#speech.stop(false);
        }

        this.#music.volume = this.#musicVolume;
    }

    #findTrack(name) {
        const track = this.#tracks.find((item) => item.name === name);

        if (!track) {
            print("[Audio] speech not found: " + name);
        }

        return track;
    }

    // fade times can only be set once the component has a track
    #startMusic() {
        if (!this.#music.audioTrack) {
            print("[Audio] no music track on " + this.#music.getSceneObject().name);
            return;
        }

        this.#music.fadeInTime = AudioManager.#FADE_SECONDS;
        this.#music.fadeOutTime = AudioManager.#FADE_SECONDS;
        this.#music.play(-1);
    }

    #playNextTrack() {
        this.#speech.audioTrack = this.#queue.shift();
        this.#speech.play(1);
    }

    // a stopped track may report its end after the next one has started
    #handleSpeechEnded() {
        if (this.#speech.isPlaying()) {
            return;
        }

        if (this.#queue.length > 0) {
            this.#playNextTrack();
        } else {
            this.#music.volume = this.#musicVolume;
            const finished = this.#finished;
            this.#finished = null;
            finished?.();
        }
    }
}
//#endregion

const audio = new AudioManager(script.musicPlayer, script.speechPlayer, script.speechTracks);
script.SpeechName = SpeechName;
script.playMusic = (track) => audio.playMusic(track);
script.stopMusic = () => audio.stopMusic();
script.playSpeech = (names, finished) => audio.playSpeech(names, finished);
script.playSpeechIfQuiet = (names) => audio.playSpeechIfQuiet(names);
script.isSpeaking = () => audio.isSpeaking();
script.stopSpeech = () => audio.stopSpeech();
