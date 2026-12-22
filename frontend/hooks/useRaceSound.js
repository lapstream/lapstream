import { useEffect, useState } from "react";
import { TEST_GAP_MS, TEST_SOUNDS, howToPlay, inTime, unheard } from "@/lib/raceSounds";

// Which tab plays race control's sounds, and the playing (docs/design/race-control.md, "The race
// bar"): the tab the race director turned the sound on in, as two would echo. The
// tabs of one browser agree over a BroadcastChannel, and a tab keeps its choice in its own
// sessionStorage, as the race bar mounts again on every page. Every sound a tab has seen is
// remembered, played or not, so turning the sound on, or opening a page, never plays an old one.
// The words are the browser's own voice; the tones are made here.

const KEY = "raceSound";
const LOUDNESS = 0.25;
const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel("race-sound") : null;
const heard = new Set();
let primed = false;
let context = null;

// Chrome loads its voices on first asking.
if (typeof window !== "undefined") window.speechSynthesis?.getVoices();

// Whether this tab plays the sounds, as it last said; storage can be refused (a private window),
// and then the choice lasts until the page changes.
function storedOn() {
  try {
    return sessionStorage.getItem(KEY) === "on";
  } catch {
    return false;
  }
}
function store(on) {
  try {
    if (on) sessionStorage.setItem(KEY, "on");
    else sessionStorage.removeItem(KEY);
  } catch {
    // As above.
  }
}

// The tab's audio. A browser lets a page make sound only once someone has used it, so it is made
// or woken by a click or a key: the click that turns the sound on, and after a reload the next
// one, such as Space starting the race.
function audio() {
  context ??= new AudioContext();
  if (context.state === "suspended") context.resume();
  return context;
}

// Plays `notes` (raceSounds.js, TONES), with a few milliseconds' fade at each end of a note so it
// doesn't click.
function playNotes(notes) {
  const ctx = audio();
  let at = ctx.currentTime + 0.02;
  for (const { hz, ms, gapMs = 0 } of notes) {
    const end = at + ms / 1000;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = "triangle";
    oscillator.frequency.value = hz;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(LOUDNESS, at + 0.01);
    gain.gain.setValueAtTime(LOUDNESS, end - 0.01);
    gain.gain.linearRampToValueAtTime(0, end);
    oscillator.connect(gain).connect(ctx.destination);
    oscillator.start(at);
    oscillator.stop(end);
    at = end + gapMs / 1000;
  }
}

// Says `text` in the browser's own voice, British English where it has one.
function speak(text) {
  const speech = window.speechSynthesis;
  if (!speech) return;
  const words = new SpeechSynthesisUtterance(text);
  words.lang = "en-GB";
  words.voice = speech.getVoices().find((voice) => voice.lang === "en-GB") ?? null;
  speech.speak(words);
}

function play(sound) {
  const how = howToPlay(sound);
  if (how?.say) speak(how.say);
  else if (how?.notes) playNotes(how.notes);
}

// For the race bar's `sounds`, timed by the server's clock (`serverNow`): whether this tab plays them (`here`), whether another tab does
// (`elsewhere`), `toggle()` to turn this tab's on or off, and `test()` to hear a beep and the voice
// here. Turning it on here takes it from any other tab.
export default function useRaceSound(sounds, serverNow) {
  const [here, setHere] = useState(storedOn);
  const [elsewhere, setElsewhere] = useState(false);

  // One tab turning the sound on takes it from the rest; a page opening asks who has it, and a
  // tab closing with it on lets it go.
  useEffect(() => {
    if (!channel) return undefined;
    const listen = ({ data }) => {
      if (data === "claim") {
        setHere(false);
        store(false);
        setElsewhere(true);
      } else if (data === "release") setElsewhere(false);
      else if (data === "who" && storedOn()) channel.postMessage("claim");
    };
    const leave = () => storedOn() && channel.postMessage("release");
    channel.addEventListener("message", listen);
    window.addEventListener("pagehide", leave);
    channel.postMessage(storedOn() ? "claim" : "who");
    return () => {
      channel.removeEventListener("message", listen);
      window.removeEventListener("pagehide", leave);
    };
  }, []);

  useEffect(() => {
    if (!here) return undefined;
    const wake = () => audio();
    window.addEventListener("pointerdown", wake, true);
    window.addEventListener("keydown", wake, true);
    return () => {
      window.removeEventListener("pointerdown", wake, true);
      window.removeEventListener("keydown", wake, true);
    };
  }, [here]);

  // The first sounds a tab sees came before it was looking, so they are only remembered.
  useEffect(() => {
    if (!Array.isArray(sounds)) return;
    const fresh = unheard(sounds, heard);
    fresh.forEach((sound) => heard.add(sound.id));
    if (!primed) {
      primed = true;
      return;
    }
    if (here) fresh.filter((sound) => inTime(sound, serverNow())).forEach(play);
  }, [sounds, here, serverNow]);

  const toggle = () => {
    if (here) {
      setHere(false);
      store(false);
      channel?.postMessage("release");
      return;
    }
    audio();
    setHere(true);
    setElsewhere(false);
    store(true);
    channel?.postMessage("claim");
  };
  const test = () => {
    const [beep, words] = TEST_SOUNDS;
    play(beep);
    setTimeout(() => play(words), TEST_GAP_MS);
  };
  return { here, elsewhere, toggle, test };
}
