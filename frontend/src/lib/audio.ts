"use client";

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!sharedAudioCtx) {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (Ctx) sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx?.state === "suspended") {
    void sharedAudioCtx.resume();
  }
  return sharedAudioCtx;
}

/** Synthesizes realistic S1-S2 heartbeats (104 bpm) or clear vesicular breath sounds. */
export function playAuscultationClip(audioType: string): () => void {
  const ctx = getAudioContext();
  if (!ctx) return () => {};

  let stopped = false;
  const timers: number[] = [];

  if (audioType.startsWith("heart")) {
    const triggerLubDub = (startTime: number) => {
      // Lub (S1) ~65 Hz
      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      osc1.type = "sine";
      osc1.frequency.setValueAtTime(70, startTime);
      osc1.frequency.exponentialRampToValueAtTime(38, startTime + 0.11);
      gain1.gain.setValueAtTime(0.001, startTime);
      gain1.gain.exponentialRampToValueAtTime(0.45, startTime + 0.02);
      gain1.gain.exponentialRampToValueAtTime(0.001, startTime + 0.13);
      osc1.connect(gain1).connect(ctx.destination);
      osc1.start(startTime);
      osc1.stop(startTime + 0.14);

      // Dub (S2) ~85 Hz, 0.22s later
      const s2 = startTime + 0.22;
      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.type = "sine";
      osc2.frequency.setValueAtTime(92, s2);
      osc2.frequency.exponentialRampToValueAtTime(48, s2 + 0.09);
      gain2.gain.setValueAtTime(0.001, s2);
      gain2.gain.exponentialRampToValueAtTime(0.35, s2 + 0.015);
      gain2.gain.exponentialRampToValueAtTime(0.001, s2 + 0.1);
      osc2.connect(gain2).connect(ctx.destination);
      osc2.start(s2);
      osc2.stop(s2 + 0.11);
    };

    // Play 6 beats at ~104 bpm (575 ms interval)
    for (let i = 0; i < 6; i++) {
      const id = window.setTimeout(() => {
        if (!stopped) triggerLubDub(ctx.currentTime + 0.02);
      }, i * 575);
      timers.push(id);
    }
  } else if (audioType === "lung_wheeze") {
    // Polyphonic expiratory wheeze (high-pitched musical tones on expiration)
    const freqs = [380, 510, 640];
    const t0 = ctx.currentTime;
    freqs.forEach((f) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(f, t0);
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(0.055, t0 + 0.55);
      gain.gain.linearRampToValueAtTime(0.001, t0 + 1.45);
      gain.gain.linearRampToValueAtTime(0.055, t0 + 2.15);
      gain.gain.linearRampToValueAtTime(0.001, t0 + 3.15);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 3.2);
    });
  } else {
    // Vesicular lung breath sounds (2 smooth inhale-exhale cycles of low-passed noise)
    const bufferSize = ctx.sampleRate * 3.6;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 340;
    filter.Q.value = 0.8;

    const gain = ctx.createGain();
    const t0 = ctx.currentTime;
    gain.gain.setValueAtTime(0.001, t0);
    // Cycle 1
    gain.gain.linearRampToValueAtTime(0.18, t0 + 0.7);
    gain.gain.linearRampToValueAtTime(0.01, t0 + 1.6);
    // Cycle 2
    gain.gain.linearRampToValueAtTime(0.18, t0 + 2.4);
    gain.gain.linearRampToValueAtTime(0.001, t0 + 3.5);

    noise.connect(filter).connect(gain).connect(ctx.destination);
    noise.start(t0);
    noise.stop(t0 + 3.6);
  }

  return () => {
    stopped = true;
    timers.forEach((id) => window.clearTimeout(id));
  };
}

/** Speaks patient response via Web Speech API and drives lip-sync amplitude callback. */
export function speakPatientReply(
  text: string,
  onAmplitude: (level: number) => void,
  onEnd?: () => void
): () => void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    onAmplitude(0);
    onEnd?.();
    return () => {};
  }

  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.rate = 0.98;
  utterance.pitch = 0.95;

  let rafId = 0;
  let speaking = true;
  let phase = 0;

  const tick = () => {
    if (!speaking) {
      onAmplitude(0);
      return;
    }
    phase += 0.35;
    const envelope = 0.35 + 0.55 * Math.abs(Math.sin(phase) * Math.cos(phase * 0.47));
    onAmplitude(envelope);
    rafId = window.requestAnimationFrame(tick);
  };

  utterance.onstart = () => {
    rafId = window.requestAnimationFrame(tick);
  };
  utterance.onend = () => {
    speaking = false;
    window.cancelAnimationFrame(rafId);
    onAmplitude(0);
    onEnd?.();
  };
  utterance.onerror = () => {
    speaking = false;
    window.cancelAnimationFrame(rafId);
    onAmplitude(0);
    onEnd?.();
  };

  window.speechSynthesis.speak(utterance);

  return () => {
    speaking = false;
    window.cancelAnimationFrame(rafId);
    window.speechSynthesis.cancel();
    onAmplitude(0);
  };
}
