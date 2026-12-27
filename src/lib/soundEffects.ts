export type SoundKind = 'click' | 'success' | 'warning' | 'error' | 'toggle' | 'nav';

const STORAGE_KEY = 'sapa_maja_sound_enabled';

let sharedCtx: AudioContext | null = null;
let cachedIndonesianVoice: SpeechSynthesisVoice | null = null;

function pickIndonesianVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return cachedIndonesianVoice;

  const exactId = voices.find((v) => v.lang.toLowerCase() === 'id-id' && /google|gadis|natural|andika/i.test(v.name));
  const anyExactId = voices.find((v) => v.lang.toLowerCase() === 'id-id');
  const anyId = voices.find((v) => v.lang.toLowerCase().startsWith('id'));
  cachedIndonesianVoice = exactId || anyExactId || anyId || null;
  return cachedIndonesianVoice;
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  window.speechSynthesis.addEventListener?.('voiceschanged', () => {
    cachedIndonesianVoice = null;
    pickIndonesianVoice();
  });
}

function getAudioContext(): AudioContext | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedCtx || sharedCtx.state === 'closed') {
      sharedCtx = new AudioCtx();
    }
    if (sharedCtx.state === 'suspended') {
      void sharedCtx.resume().catch(() => {});
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

export function isSoundEnabled(): boolean {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === null) return true;
    return raw === '1';
  } catch {
    return true;
  }
}

export function setSoundEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage quota / privacy mode errors
  }
  if (!enabled) {
    stopSpeaking();
  }
}

export function stopSpeaking(): void {
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // Ignore speech synthesis errors
  }
}

/**
 * Speaks a natural Indonesian human voice notification using the browser's Speech Synthesis API.
 * Automatically cancels any previous pending speech so rapid clicks never backlog.
 */
export function speakIndonesian(text: string): void {
  if (!isSoundEnabled()) return;
  const cleaned = text.trim();
  if (!cleaned) return;
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

  try {
    const synth = window.speechSynthesis;
    synth.cancel();

    const utterance = new SpeechSynthesisUtterance(cleaned);
    utterance.lang = 'id-ID';
    const voice = pickIndonesianVoice();
    if (voice) {
      utterance.voice = voice;
    }
    utterance.rate = 1.04;
    utterance.pitch = 1.02;
    utterance.volume = 1;

    synth.speak(utterance);
  } catch {
    // Ignore browser speech restriction errors
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  volume: number,
  type: OscillatorType = 'sine',
  endFreq?: number
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const start = ctx.currentTime + startOffset;
  const end = start + duration;

  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (endFreq !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(endFreq, end);
  }

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(end + 0.02);
}

export function playActionSound(kind: SoundKind = 'click', spokenText?: string): void {
  if (!isSoundEnabled()) return;

  if (spokenText && typeof window !== 'undefined' && 'speechSynthesis' in window) {
    speakIndonesian(spokenText);
    return;
  }

  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    switch (kind) {
      case 'success':
        playTone(ctx, 587.33, 0, 0.11, 0.055, 'sine');
        playTone(ctx, 880, 0.075, 0.14, 0.06, 'sine');
        break;
      case 'warning':
        playTone(ctx, 520, 0, 0.08, 0.05, 'triangle');
        playTone(ctx, 390, 0.07, 0.12, 0.045, 'triangle');
        break;
      case 'error':
        playTone(ctx, 260, 0, 0.11, 0.055, 'sawtooth', 180);
        break;
      case 'toggle':
        playTone(ctx, 640, 0, 0.05, 0.04, 'sine', 760);
        break;
      case 'nav':
        playTone(ctx, 520, 0, 0.045, 0.035, 'sine', 620);
        break;
      case 'click':
      default:
        playTone(ctx, 480, 0, 0.04, 0.035, 'sine', 360);
        break;
    }
  } catch {
    // Ignore audio context restriction errors
  }
}
