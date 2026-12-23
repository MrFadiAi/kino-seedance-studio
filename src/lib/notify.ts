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

// ── Balance refresh pub-sub: polling → top bar credits display. ────────────

type BalanceListener = () => void;
const balanceListeners = new Set<BalanceListener>();

export function emitBalanceRefresh(): void {
  for (const listener of balanceListeners) listener();
}

export function onBalanceRefresh(listener: BalanceListener): () => void {
  balanceListeners.add(listener);
  return () => balanceListeners.delete(listener);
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
    // Autoplay policy: a context created outside a user gesture (our case —
    // chimes fire from polling) starts suspended and stays silent until
    // resumed, so nudge it before scheduling.
    if (ctx.state === "suspended") void ctx.resume();
    const now = ctx.currentTime;
    // Gentle lowpass warms the sine pair — darkroom hum, not a doorbell.
    const warm = ctx.createBiquadFilter();
    warm.type = "lowpass";
    warm.frequency.value = 2400;
    warm.Q.value = 0.5;
    warm.connect(ctx.destination);
    // Two-tone "take ready": E5 → A5, quick decay.
    [659.25, 880].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, now + i * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.06, now + i * 0.12 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.12 + 0.5);
      osc.connect(gain).connect(warm);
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
