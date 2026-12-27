import { EQ_FREQUENCIES, eqHeadroom, type Equalizer } from "./equalizer";

// 音量やフィルターの値を急に変えず、操作中の小さなノイズを抑える。
const SMOOTH_SEC = 0.015;
const OCTAVE_Q = Math.SQRT2;

function frequencyGrid(sampleRate: number): Float32Array {
  const high = Math.min(24000, sampleRate * 0.499);
  return Float32Array.from({ length: 240 }, (_, i) => 20 * (high / 20) ** (i / 239));
}

export function createEqualizer(context: AudioContext, input: AudioNode) {
  const frequencies = frequencyGrid(context.sampleRate);
  const magnitude = new Float32Array(frequencies.length);
  const phase = new Float32Array(frequencies.length);
  const response = new Float32Array(frequencies.length);
  const preamp = context.createGain();
  const bands = EQ_FREQUENCIES.map((frequency) => {
    const band = context.createBiquadFilter();
    band.type = "peaking";
    band.Q.value = OCTAVE_Q;
    band.frequency.value = Math.min(frequency, context.sampleRate * 0.499);
    return band;
  });
  // 応答の計測用。再生経路には接続せず、変化後の値で計測する。
  const meter = context.createBiquadFilter();
  meter.type = "peaking";
  meter.Q.value = OCTAVE_Q;
  let previous: AudioNode = preamp;
  for (const band of bands) {
    previous.connect(band);
    previous = band;
  }
  previous.connect(context.destination);
  input.connect(preamp);

  return {
    output: previous, // スピーカーへ出る直前の音（音の強さを読むときに、ここから分ける）
    update(eq: Equalizer, immediate = false): number {
      const now = context.currentTime;
      response.fill(0);
      bands.forEach((band, i) => {
        const gain = eq.enabled && EQ_FREQUENCIES[i] < context.sampleRate / 2 ? eq.gains[i] : 0;
        if (immediate) band.gain.value = gain;
        else band.gain.setTargetAtTime(gain, now, SMOOTH_SEC);
        if (gain === 0) return;
        meter.frequency.value = band.frequency.value;
        meter.gain.value = gain;
        meter.getFrequencyResponse(frequencies, magnitude, phase);
        for (let j = 0; j < response.length; j++) response[j] += 20 * Math.log10(magnitude[j]);
      });
      const reduction = eqHeadroom(Math.max(0, ...response));
      const level = eq.enabled ? 10 ** ((eq.preamp - reduction) / 20) : 1;
      if (immediate) preamp.gain.value = level;
      else preamp.gain.setTargetAtTime(level, now, SMOOTH_SEC);
      return reduction;
    },
  };
}
