export type ScanTone = 'bip_agudo' | 'doble_bip' | 'campana' | 'suave' | 'silencio';
export type PrintTone = 'silencio' | 'bip_corto' | 'doble_bip' | 'exito';

function getAudioCtx(): AudioContext | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    return new AudioCtx();
  } catch {
    return null;
  }
}

function beep(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  volume: number,
  type: OscillatorType = 'sine'
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffset);
  gain.gain.setValueAtTime(Math.max(0.001, Math.min(0.4, volume)), ctx.currentTime + startOffset);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + startOffset + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(ctx.currentTime + startOffset);
  osc.stop(ctx.currentTime + startOffset + duration + 0.01);
}

export function playScanTone(tone: ScanTone, volumePercent = 65): void {
  if (tone === 'silencio' || volumePercent <= 0) return;
  const ctx = getAudioCtx();
  if (!ctx) return;
  const vol = (Math.max(10, Math.min(100, volumePercent)) / 100) * 0.2;

  switch (tone) {
    case 'bip_agudo':
      beep(ctx, 1180, 0, 0.09, vol, 'sine');
      break;
    case 'doble_bip':
      beep(ctx, 1040, 0, 0.07, vol, 'sine');
      beep(ctx, 1380, 0.095, 0.08, vol, 'sine');
      break;
    case 'campana':
      beep(ctx, 880, 0, 0.16, vol, 'triangle');
      beep(ctx, 1760, 0.02, 0.18, vol * 0.4, 'sine');
      break;
    case 'suave':
      beep(ctx, 640, 0, 0.08, vol * 0.7, 'sine');
      break;
  }
}

export function playPrintTone(tone: PrintTone, volumePercent = 65): void {
  if (tone === 'silencio' || volumePercent <= 0) return;
  const ctx = getAudioCtx();
  if (!ctx) return;
  const vol = (Math.max(10, Math.min(100, volumePercent)) / 100) * 0.18;

  switch (tone) {
    case 'bip_corto':
      beep(ctx, 820, 0, 0.08, vol, 'sine');
      break;
    case 'doble_bip':
      beep(ctx, 740, 0, 0.07, vol, 'sine');
      beep(ctx, 980, 0.09, 0.09, vol, 'sine');
      break;
    case 'exito':
      beep(ctx, 523.25, 0, 0.09, vol, 'triangle');
      beep(ctx, 659.25, 0.1, 0.09, vol, 'triangle');
      beep(ctx, 783.99, 0.2, 0.16, vol, 'triangle');
      break;
  }
}

export function triggerScanVibration(enabled: boolean): void {
  if (!enabled) return;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(45);
    }
  } catch {
    // ignore unsupported vibration API
  }
}
