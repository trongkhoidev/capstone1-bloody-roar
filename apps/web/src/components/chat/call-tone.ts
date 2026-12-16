import { useEffect } from "react";

const TONES = {
  ring: { frequencies: [480, 620], on: 0.4, gap: 0.2, bursts: 2, every: 3000 },
  ringback: { frequencies: [425], on: 1, gap: 0, bursts: 1, every: 4000 },
};
const UNLOCK_EVENTS = ["pointerdown", "keydown"] as const;

export function useCallTone(tone: keyof typeof TONES | null, rang?: { at?: number }) {
  useEffect(() => {
    if (!tone || typeof AudioContext === "undefined") return;
    const { frequencies, on, gap, bursts, every } = TONES[tone];
    let context: AudioContext;
    try {
      context = new AudioContext();
    } catch {
      return;
    }
    const play = () => {
      if (context.state !== "running") return listen();
      if (rang) rang.at ??= Date.now();
      for (let burst = 0; burst < bursts; burst++) {
        const at = context.currentTime + burst * (on + gap);
        for (const frequency of frequencies) {
          const oscillator = context.createOscillator();
          const gain = context.createGain();
          oscillator.frequency.value = frequency;
          gain.gain.value = 0.08;
          oscillator.connect(gain).connect(context.destination);
          oscillator.start(at);
          oscillator.stop(at + on);
        }
      }
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const tick = () => {
      play();
      timer = setTimeout(tick, every);
    };
    const start = () => {
      if (stopped || timer) return;
      const wait = rang?.at === undefined ? 0 : (every - ((Date.now() - rang.at) % every)) % every;
      if (wait > 0) timer = setTimeout(tick, wait);
      else tick();
    };
    const listen = () => { if (!stopped) for (const event of UNLOCK_EVENTS) window.addEventListener(event, unlock); };
    const unlock = () => {
      for (const event of UNLOCK_EVENTS) window.removeEventListener(event, unlock);
      void context.resume().then(() => context.state === "running" ? start() : listen(), listen);
    };
    context.onstatechange = () => { if (context.state !== "running" && context.state !== "closed") listen(); };
    if (context.state === "running") start();
    else listen();
    return () => {
      stopped = true;
      clearTimeout(timer);
      for (const event of UNLOCK_EVENTS) window.removeEventListener(event, unlock);
      void context.close();
    };
  }, [tone, rang]);
}
