/*
 * The sound of the intro (PLAN.md section 7.3): a deep, soft tone around
 * 55 Hz with a faint swell of filtered noise. Made with Web Audio; there are
 * no audio files.
 *
 * Phone speakers cannot play 55 Hz, so the tone carries quiet harmonics
 * (110 to 330 Hz): the speaker plays those and the ear fills in the pitch.
 */

export type Tone = {
  /** The hold: the tone sinks to a quieter level. */
  settle: () => void;
  /** Fades to silence over `seconds` and stops. Resolves when it is silent. */
  stop: (seconds: number) => Promise<void>;
};

/** The loudest the tone gets. Conservative: it should be felt more than heard. */
const PEAK = 0.2;

/**
 * Starts the tone now. `brief` is the reduced-motion version: one short
 * swell. The envelope otherwise follows the picture: it fades in while the
 * screen goes black, grows through the ridges and peaks at dawn.
 */
export function startTone(context: AudioContext, brief: boolean): Tone {
  const start = context.currentTime;

  const partials = new Float32Array([0, 1, 0.42, 0.3, 0.2, 0.1, 0.05]);
  const wave = context.createPeriodicWave(new Float32Array(partials.length), partials);
  const low = new OscillatorNode(context, { frequency: 55, periodicWave: wave });
  // A second voice a few cents away makes the tone move slowly instead of standing still.
  const beside = new OscillatorNode(context, { frequency: 55, detune: 6, periodicWave: wave });
  const voices = new GainNode(context, { gain: 0.5 });
  const soften = new BiquadFilterNode(context, { type: "lowpass", frequency: 900, Q: 0.5 });
  low.connect(voices);
  beside.connect(voices);
  voices.connect(soften);

  // Two seconds of noise, looped, through a band-pass that opens towards dawn.
  const length = context.sampleRate * 2;
  const buffer = new AudioBuffer({ length, numberOfChannels: 1, sampleRate: context.sampleRate });
  const samples = buffer.getChannelData(0);
  for (let index = 0; index < length; index++) samples[index] = Math.random() * 2 - 1;
  const noise = new AudioBufferSourceNode(context, { buffer, loop: true });
  const band = new BiquadFilterNode(context, { type: "bandpass", frequency: 240, Q: 0.8 });
  const air = new GainNode(context, { gain: 0 });
  noise.connect(band).connect(air);

  // `envelope` carries the scheduled shape. `out` is only touched by stop(),
  // so the last fade is a clean ramp to zero whatever the envelope is doing.
  const envelope = new GainNode(context, { gain: 0 });
  const out = new GainNode(context, { gain: 1 });
  soften.connect(envelope);
  air.connect(envelope);
  envelope.connect(out).connect(context.destination);

  envelope.gain.setValueAtTime(0, start);
  if (brief) {
    envelope.gain.linearRampToValueAtTime(PEAK * 0.6, start + 0.5);
  } else {
    envelope.gain.linearRampToValueAtTime(PEAK * 0.6, start + 0.6);
    envelope.gain.linearRampToValueAtTime(PEAK, start + 3.4);
    air.gain.setValueAtTime(0, start + 1.2);
    air.gain.linearRampToValueAtTime(0.5, start + 4.4);
    air.gain.linearRampToValueAtTime(0.12, start + 6.0);
    band.frequency.setValueAtTime(240, start + 1.2);
    band.frequency.exponentialRampToValueAtTime(900, start + 4.6);
  }

  low.start(start);
  beside.start(start);
  noise.start(start);

  let stopped: Promise<void> | null = null;
  return {
    settle() {
      envelope.gain.setTargetAtTime(PEAK * 0.45, context.currentTime, 0.25);
    },
    stop(seconds) {
      if (stopped) return stopped;
      const now = context.currentTime;
      out.gain.setValueAtTime(1, now);
      out.gain.linearRampToValueAtTime(0, now + seconds);
      stopped = new Promise<void>((resolve) => {
        low.onended = () => {
          out.disconnect();
          resolve();
        };
        // If the context is suspended or closed meanwhile, "ended" never comes.
        setTimeout(resolve, (seconds + 0.5) * 1000);
      });
      for (const source of [low, beside, noise]) source.stop(now + seconds + 0.05);
      return stopped;
    },
  };
}
