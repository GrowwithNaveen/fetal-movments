import { describe, expect, it, vi } from "vitest";
import { createMovementFeedback, readSoundPreference, saveSoundPreference } from "../packages/tracker/src/movement-feedback";

function audioFixture(initialState: AudioContextState = "running") {
  const oscillators: Array<{
    frequency: { setValueAtTime: ReturnType<typeof vi.fn> };
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    onended: (() => void) | null;
  }> = [];
  const gains: Array<{ disconnect: ReturnType<typeof vi.fn> }> = [];
  const audio = {
    state: initialState,
    currentTime: 5,
    destination: {},
    createOscillator: vi.fn(() => {
      const oscillator = {
        type: "sine", frequency: { setValueAtTime: vi.fn() }, connect: vi.fn(),
        disconnect: vi.fn(), start: vi.fn(), stop: vi.fn(), onended: null as (() => void) | null,
      };
      oscillators.push(oscillator);
      return oscillator;
    }),
    createGain: vi.fn(() => {
      const gain = {
        gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(), disconnect: vi.fn(),
      };
      gains.push(gain);
      return gain;
    }),
    resume: vi.fn(async () => { audio.state = "running"; }),
    close: vi.fn(async () => { audio.state = "closed"; }),
  };
  const createAudioContext = vi.fn(() => audio as unknown as AudioContext);
  const vibrate = vi.fn();
  const feedback = createMovementFeedback({ createAudioContext, vibrate });
  return { audio, oscillators, gains, createAudioContext, vibrate, feedback };
}

describe("optional movement sound and vibration", () => {
  it("does not create or queue audio before an explicit interaction prepares it", () => {
    const { feedback, createAudioContext, audio, vibrate } = audioFixture();
    expect(createAudioContext).not.toHaveBeenCalled();
    feedback.playFeedback("kick");
    expect(createAudioContext).not.toHaveBeenCalled();
    expect(vibrate).toHaveBeenCalledWith(12);
    feedback.prepareFeedback();
    expect(createAudioContext).toHaveBeenCalledTimes(1);
    expect(audio.createOscillator).not.toHaveBeenCalled();
  });

  it("plays a short single kick chime and a distinct two-note rotation chime", () => {
    const { feedback, oscillators, vibrate } = audioFixture();
    feedback.prepareFeedback();
    feedback.playFeedback("kick");
    expect(oscillators).toHaveLength(1);
    expect(oscillators[0].frequency.setValueAtTime).toHaveBeenCalledWith(523.25, 5);
    expect(oscillators[0].stop).toHaveBeenCalledWith(5.18);
    feedback.playFeedback("rotation");
    expect(oscillators).toHaveLength(3);
    expect(oscillators[0].disconnect).toHaveBeenCalledOnce();
    expect(oscillators[1].frequency.setValueAtTime).toHaveBeenCalledWith(659.25, 5);
    expect(oscillators[2].frequency.setValueAtTime).toHaveBeenCalledWith(783.99, 5.11);
    expect(vibrate.mock.calls).toEqual([[12], [[10, 35, 10]]]);
  });

  it("stops current audio when muted, remembers the choice, and leaves haptics available", () => {
    const { audio, createAudioContext, vibrate } = audioFixture();
    const savePreference = vi.fn();
    const feedback = createMovementFeedback({ createAudioContext, vibrate, savePreference });
    feedback.prepareFeedback();
    feedback.playFeedback("kick");
    feedback.setSoundEnabled(false);
    expect(feedback.isSoundEnabled()).toBe(false);
    expect(savePreference).toHaveBeenCalledWith(false);
    feedback.playFeedback("rotation");
    expect(audio.createOscillator).toHaveBeenCalledTimes(1);
    expect(vibrate).toHaveBeenLastCalledWith([10, 35, 10]);
  });

  it("starts muted when that preference was saved without opening an audio context", () => {
    const createAudioContext = vi.fn(() => null);
    const feedback = createMovementFeedback({ createAudioContext, readPreference: () => false });
    feedback.prepareFeedback();
    feedback.playFeedback("kick");
    expect(feedback.isSoundEnabled()).toBe(false);
    expect(createAudioContext).not.toHaveBeenCalled();
  });

  it("plays a quick kick once audio finishes resuming, without repeating its vibration", async () => {
    const { feedback, audio, vibrate } = audioFixture("suspended");
    let resume!: () => void;
    audio.resume.mockImplementation(() => new Promise<void>((resolve) => { resume = resolve; }));
    feedback.prepareFeedback();
    feedback.playFeedback("kick");
    expect(audio.createOscillator).not.toHaveBeenCalled();
    audio.state = "running";
    resume();
    await Promise.resolve();
    expect(audio.createOscillator).toHaveBeenCalledOnce();
    expect(vibrate).toHaveBeenCalledOnce();
  });

  it("retries resume on the accepted movement and plays only the latest waiting chime", async () => {
    const { feedback, audio, oscillators, vibrate } = audioFixture("suspended");
    const resumes: Array<() => void> = [];
    audio.resume.mockImplementation(() => new Promise<void>(resolve => { resumes.push(resolve); }));
    feedback.prepareFeedback();
    feedback.playFeedback("kick");
    feedback.playFeedback("rotation");
    // A touch release can unlock audio even when its earlier pointerdown could not.
    expect(audio.resume).toHaveBeenCalledTimes(3);
    audio.state = "running";
    resumes.forEach(resolve => resolve());
    await Promise.resolve();
    expect(oscillators).toHaveLength(2);
    expect(oscillators[0].frequency.setValueAtTime).toHaveBeenCalledWith(659.25, 5);
    expect(vibrate).toHaveBeenCalledTimes(2);
  });

  it.each(["mute", "dispose", "stale"])("does not replay a waiting chime after %s", async reason => {
    vi.useFakeTimers();
    try {
      const { feedback, audio } = audioFixture("suspended");
      const resumes: Array<() => void> = [];
      audio.resume.mockImplementation(() => new Promise<void>(resolve => { resumes.push(resolve); }));
      feedback.prepareFeedback();
      feedback.playFeedback("kick");
      if (reason === "mute") { feedback.setSoundEnabled(false); feedback.setSoundEnabled(true); }
      if (reason === "dispose") feedback.dispose();
      if (reason === "stale") vi.advanceTimersByTime(501);
      audio.state = "running";
      resumes.forEach(resolve => resolve());
      await Promise.resolve();
      expect(audio.createOscillator).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it("safely handles unsupported hardware, blocked audio, and preference failures", () => {
    const feedback = createMovementFeedback({
      createAudioContext: () => { throw new Error("Unavailable"); },
      vibrate: () => { throw new Error("Unavailable"); },
      readPreference: () => { throw new Error("Blocked storage"); },
      savePreference: () => { throw new Error("Blocked storage"); },
    });
    expect(() => {
      feedback.prepareFeedback(); feedback.playFeedback("kick"); feedback.setSoundEnabled(false); feedback.dispose();
    }).not.toThrow();
    const unsupported = createMovementFeedback({ createAudioContext: () => null });
    expect(() => { unsupported.prepareFeedback(); unsupported.playFeedback("rotation"); unsupported.dispose(); }).not.toThrow();
  });

  it("handles rejected resume and close promises without unhandled failures", async () => {
    const { feedback, audio } = audioFixture("suspended");
    audio.resume.mockRejectedValue(new Error("Autoplay blocked"));
    audio.close.mockRejectedValue(new Error("Already closed"));
    expect(() => { feedback.prepareFeedback(); feedback.playFeedback("kick"); feedback.dispose(); }).not.toThrow();
    await Promise.resolve();
  });

  it("disconnects finished voices and closes audio on disposal without later playback", () => {
    const { feedback, audio, oscillators, gains, vibrate } = audioFixture();
    feedback.prepareFeedback();
    feedback.playFeedback("kick");
    oscillators[0].onended?.();
    expect(oscillators[0].disconnect).toHaveBeenCalledOnce();
    expect(gains[0].disconnect).toHaveBeenCalledOnce();
    feedback.playFeedback("rotation");
    feedback.dispose();
    feedback.dispose();
    expect(audio.close).toHaveBeenCalledOnce();
    expect(oscillators[1].disconnect).toHaveBeenCalledOnce();
    expect(oscillators[2].disconnect).toHaveBeenCalledOnce();
    const previousCalls = vibrate.mock.calls.length;
    feedback.prepareFeedback();
    feedback.playFeedback("kick");
    expect(oscillators).toHaveLength(3);
    expect(vibrate).toHaveBeenCalledTimes(previousCalls);
  });
});

describe("sound preference storage stays independent from recovery", () => {
  it("persists and restores only its own on/off preference", () => {
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
    expect(readSoundPreference(storage)).toBe(true);
    saveSoundPreference(false, storage);
    expect(readSoundPreference(storage)).toBe(false);
    saveSoundPreference(true, storage);
    expect(readSoundPreference(storage)).toBe(true);
    expect([...values.keys()]).toEqual(["baby-movement-tracker:sound"]);
  });

  it("continues with in-memory preferences when storage is blocked", () => {
    const storage = { getItem: () => { throw new Error("Blocked"); }, setItem: () => { throw new Error("Blocked"); } };
    expect(readSoundPreference(storage)).toBe(true);
    expect(() => saveSoundPreference(false, storage)).not.toThrow();
  });
});
