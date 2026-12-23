const VOLUME = 0.045;
const NOTES = 6;

/** A short astromech-like phrase: chirps that slide between two pitches. Times in seconds. */
export const createPhrase = (random = Math.random) => {
  let start = 0;
  return Array.from({ length: NOTES }, (_, index) => {
    const isLast = index === NOTES - 1;
    const from = 700 + random() * 1300;
    const note = {
      start,
      duration: isLast ? 0.22 : 0.05 + random() * 0.09,
      from,
      // Ending on a rising tone sounds like a happy question.
      to: isLast ? from * 1.7 : from * (0.6 + random() * 0.9),
    };
    start += note.duration + 0.02 + random() * 0.03;
    return note;
  });
};

/** Speaks only when asked to; the audio context is created on the first click. */
export class DroneVoice {
  speak() {
    if (!window.AudioContext) return;
    this.context ??= new AudioContext();
    this.context.resume();
    const now = this.context.currentTime + 0.02;
    for (const note of createPhrase()) this.play(note, now + note.start);
  }

  play({ duration, from, to }, at) {
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.type = 'triangle';
    oscillator.frequency.setValueAtTime(from, at);
    oscillator.frequency.exponentialRampToValueAtTime(to, at + duration);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(VOLUME, at + 0.012);
    gain.gain.linearRampToValueAtTime(0, at + duration);
    oscillator.connect(gain).connect(this.context.destination);
    oscillator.start(at);
    oscillator.stop(at + duration + 0.02);
  }
}
