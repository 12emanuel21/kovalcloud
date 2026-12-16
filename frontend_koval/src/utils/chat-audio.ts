'use client';

// ── Mensajes de WhatsApp: sonido corto y suave, distinto del timbre de "nuevo pedido" ──

let chatAudioCtx: AudioContext | null = null;
let unlockInstalled = false;

function getChatAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (chatAudioCtx) return chatAudioCtx;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  try {
    chatAudioCtx = new AudioCtx();
  } catch {
    chatAudioCtx = null;
  }
  return chatAudioCtx;
}

/**
 * Política de autoplay: el AudioContext solo suena tras una interacción del usuario. Se crea / reanuda
 * en el primer clic o tecla de la sesión, y desde entonces los avisos pueden sonar en segundo plano.
 */
export function installChatAudioUnlock() {
  if (unlockInstalled || typeof window === 'undefined') return;
  unlockInstalled = true;
  const done = () => {
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  function unlock() {
    const ctx = getChatAudioContext();
    if (!ctx) return done();
    if (ctx.state === 'running') return done();
    void ctx.resume().then(() => {
      if (ctx.state === 'running') done();
    }, () => undefined);
  }
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
}

/** "Pop" doble y suave (Mi5 -> La5, ~0,25 s, volumen bajo). Sin archivos: nada que dé 404 */
export function playChatMessageSound() {
  const ctx = getChatAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    const notes: Array<[number, number]> = [
      [659.25, 0],
      [880, 0.11],
    ];
    for (const [frequency, offset] of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = ctx.currentTime + offset;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(frequency, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.09, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.15);
    }
  } catch (e) {
    console.warn('No se pudo reproducir el aviso de chat', e);
  }
}
