import type { MovementType } from "./types";

const SOUND_PREFERENCE_KEY = "baby-movement-tracker:sound";

type PreferenceStorage = Pick<Storage, "getItem" | "setItem">;

export function readSoundPreference(storage?: PreferenceStorage): boolean {
  try {
    const source = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
    return source?.getItem(SOUND_PREFERENCE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function saveSoundPreference(enabled: boolean, storage?: PreferenceStorage): void {
  try {
    const target = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
    target?.setItem(SOUND_PREFERENCE_KEY, enabled ? "on" : "off");
  } catch {
    // A convenience preference must never affect session recovery or recording.
  }
}

interface FeedbackEnvironment {
  createAudioContext: () => AudioContext | null;
  vibrate?: (pattern: number | number[]) => unknown;
  readPreference?: () => boolean;
  savePreference?: (enabled: boolean) => void;
}

interface Voice {
  oscillator: OscillatorNode;
  gain: GainNode;
}

export function createMovementFeedback(environment: FeedbackEnvironment) {
  let context: AudioContext | null = null;
  let disposed = false;
  let soundEnabled = true;
  let playbackVersion = 0;
  const voices = new Set<Voice>();
  try { soundEnabled = environment.readPreference?.() ?? true; } catch { /* Use the default. */ }

  function release(voice: Voice) {
    voices.delete(voice);
    try { voice.oscillator.disconnect(); } catch { /* Optional feedback. */ }
    try { voice.gain.disconnect(); } catch { /* Optional feedback. */ }
  }

  function stopVoices() {
    for (const voice of voices) {
      voice.oscillator.onended = null;
      try { voice.oscillator.stop(); } catch { /* It may already have stopped. */ }
      release(voice);
    }
  }

  // Call directly from a pointer/key event or Start click, before awaiting work.
  function prepareFeedback() {
    if (disposed || !soundEnabled) return;
    try {
      if (!context || context.state === "closed") context = environment.createAudioContext();
      if (context && context.state !== "running") void context.resume().catch(() => {});
    } catch {
      // Unsupported or blocked audio must not prevent tracking.
    }
  }

  function note(frequency: number, delay: number, duration: number) {
    if (!context) return;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const voice = { oscillator, gain };
    voices.add(voice);
    try {
      const start = context.currentTime + delay;
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(frequency, start);
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.055, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.onended = () => release(voice);
      oscillator.start(start);
      oscillator.stop(start + duration + 0.02);
    } catch {
      try { oscillator.stop(); } catch { /* It might not have started. */ }
      release(voice);
    }
  }

  // The caller invokes this only after a movement was accepted by the tracker.
  function playFeedback(type: MovementType) {
    if (disposed) return;
    const version = ++playbackVersion;
    try { environment.vibrate?.(type === "kick" ? 12 : [10, 35, 10]); } catch { /* Optional hardware. */ }
    if (!soundEnabled || !context) return;
    const preparedContext = context;
    const requestedAt = Date.now();
    function play() {
      if (disposed || !soundEnabled || version !== playbackVersion || context !== preparedContext ||
          context.state !== "running" || Date.now() - requestedAt > 500) return;
      try {
        // Do not accumulate sounds when movements are entered quickly.
        stopVoices();
        if (type === "kick") note(523.25, 0, 0.16);
        else {
          note(659.25, 0, 0.17);
          note(783.99, 0.11, 0.18);
        }
      } catch {
        stopVoices();
      }
    }
    if (context.state === "running") play();
    else try {
      // A quick pointerup can beat the resume started by pointerdown. Retry from
      // this accepted gesture and allow only its latest, still-recent chime.
      void context.resume().then(play).catch(() => {});
    } catch { /* Blocked audio must not prevent tracking. */ }
  }

  function setSoundEnabled(enabled: boolean) {
    if (disposed) return;
    playbackVersion++;
    soundEnabled = enabled;
    if (!enabled) stopVoices();
    try { environment.savePreference?.(enabled); } catch { /* Keep it for this visit. */ }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    playbackVersion++;
    stopVoices();
    try {
      if (context && context.state !== "closed") void context.close().catch(() => {});
    } catch { /* Optional feedback cleanup. */ }
    context = null;
  }

  return { prepareFeedback, playFeedback, setSoundEnabled, isSoundEnabled: () => soundEnabled, dispose };
}

export function createBrowserMovementFeedback() {
  return createMovementFeedback({
    createAudioContext: () => {
      if (typeof window === "undefined") return null;
      const AudioContextConstructor = window.AudioContext ??
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      return AudioContextConstructor ? new AudioContextConstructor() : null;
    },
    vibrate: (pattern) => {
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") navigator.vibrate(pattern);
    },
    readPreference: readSoundPreference,
    savePreference: saveSoundPreference,
  });
}
