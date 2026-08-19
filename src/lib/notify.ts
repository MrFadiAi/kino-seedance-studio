"use client";

/** Desktop notification + soft chime when a take lands. */

// ── Auto-QA pub-sub: polling → chat panel, without store round-trips. ──────

type AutoQAListener = (jobId: string) => void;
const autoQAListeners = new Set<AutoQAListener>();

export function emitAutoQA(jobId: string): void {
  for (const listener of autoQAListeners) listener(jobId);
}

export function onAutoQA(listener: AutoQAListener): () => void {
  autoQAListeners.add(listener);
  return () => autoQAListeners.delete(listener);
}

let chimeCtx: AudioContext | null = null;

export async function requestNotifyPermission(): Promise<void> {
  if (typeof Notification === "undefined" || Notification.permission !== "default") return;
  try {
    await Notification.requestPermission();
  } catch {
    // ignore — notifications stay off
  }
}

function chime(): void {
  try {
    chimeCtx ??= new AudioContext();
    const ctx = chimeCtx;
    const now = ctx.currentTime;
    // Two-tone "take ready": E5 → A5, quick decay.
    [659.25, 880].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, now + i * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.06, now + i * 0.12 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.12 + 0.5);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + i * 0.12);
      osc.stop(now + i * 0.12 + 0.55);
    });
  } catch {
    // audio blocked — silent
  }
}

export function notifyTakeReady(title: string, body: string): void {
  chime();
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  try {
    new Notification(title, { body: body.slice(0, 120), silent: true });
  } catch {
    // ignore
  }
}

export function notifyJobFailed(title: string, body: string): void {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  try {
    new Notification(title, { body: body.slice(0, 120), silent: true });
  } catch {
    // ignore
  }
}
