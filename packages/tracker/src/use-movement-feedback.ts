"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createBrowserMovementFeedback } from "@movement/tracker/movement-feedback";
import type { MovementType } from "@movement/tracker/types";

export function useMovementFeedback() {
  const feedback = useRef<ReturnType<typeof createBrowserMovementFeedback> | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);

  useEffect(() => {
    const current = createBrowserMovementFeedback();
    feedback.current = current;
    setSoundEnabled(current.isSoundEnabled());
    return () => {
      feedback.current = null;
      current.dispose();
    };
  }, []);

  const prepareFeedback = useCallback(() => feedback.current?.prepareFeedback(), []);
  const playFeedback = useCallback((type: MovementType) => feedback.current?.playFeedback(type), []);
  const toggleSound = useCallback(() => {
    const current = feedback.current;
    if (!current) return;
    const enabled = !current.isSoundEnabled();
    current.setSoundEnabled(enabled);
    // Unmuting is itself a user gesture, so audio may be resumed here safely.
    if (enabled) current.prepareFeedback();
    setSoundEnabled(enabled);
  }, []);

  return { soundEnabled, toggleSound, prepareFeedback, playFeedback };
}
