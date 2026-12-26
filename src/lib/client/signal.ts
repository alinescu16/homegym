/** The sound and vibration at the end of a rest. */

let context: AudioContext | undefined;

/** Call it from a tap: the browser lets a page make sounds only after one. */
export function unlockSound(): void {
	try {
		context ??= new AudioContext();
		if (context.state === 'suspended') void context.resume().catch(() => {});
	} catch {
		// Without sound there is still the vibration and the text.
	}
}

const NOTES = [
	{ hz: 660, from: 0, to: 0.16 },
	{ hz: 880, from: 0.2, to: 0.55 }
];
const LOUDNESS = 0.4;
const FADE_S = 0.02;

function beep(audio: AudioContext): void {
	for (const { hz, from, to } of NOTES) {
		const [start, end] = [audio.currentTime + from, audio.currentTime + to];
		const tone = audio.createOscillator();
		const volume = audio.createGain();
		tone.frequency.value = hz;
		// Eased in and out, else it clicks.
		volume.gain.setValueAtTime(0, start);
		volume.gain.linearRampToValueAtTime(LOUDNESS, start + FADE_S);
		volume.gain.setValueAtTime(LOUDNESS, end - FADE_S);
		volume.gain.linearRampToValueAtTime(0, end);
		tone.connect(volume).connect(audio.destination);
		tone.start(start);
		tone.stop(end);
	}
}

export function signalRestEnd(sound: boolean): void {
	navigator.vibrate?.([200, 100, 200]);
	if (sound && context?.state === 'running') beep(context);
}
