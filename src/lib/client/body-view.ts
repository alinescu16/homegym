import {
	BufferAttribute,
	BufferGeometry,
	Color,
	DirectionalLight,
	HemisphereLight,
	Mesh,
	MeshStandardMaterial,
	PerspectiveCamera,
	Scene,
	SRGBColorSpace,
	Vector3,
	WebGLRenderer
} from 'three';
import type { Muscle } from '#lib/domain/exercise.js';
import { isSwiping, whenStill } from './page-swipe.js';

/** x, y, z in metres on the body, and how large the visible patch around it is. */
type Label = [number, number, number, number] | null;

type Header = {
	count: number;
	indexCount: number;
	scale: number;
	height: number;
	muscles: Muscle[];
	/** For each direction around the body, for each muscle, left and right of the picture. */
	labels: [Label, Label][][];
};

/** In pixels of the canvas, from its top left corner. */
export type Mark = { muscle: Muscle; isLeft: boolean; x: number; y: number };

type Colors = Partial<Record<Muscle, string>>;

export type BodyView = {
	/** Colours the muscles; those left out stay grey. */
	paint: (colors: Colors) => void;
	/** In radians; 0 is the front, positive turns the body to its left. */
	turn: (angle: number) => void;
	resize: (width: number, height: number) => void;
	/** Where a label can point: up to one place on each side for a muscle that is seen. */
	marks: (muscles: Muscle[]) => Mark[];
	/** The angle from which a muscle is seen best. */
	bestAngle: (muscle: Muscle) => number;
	destroy: () => void;
};

const REST = '#777b84';
const OTHER = '#a3a6ad';
/** Parts that aren't muscles are marked with this bit by `make-body.mjs`. */
const OTHER_BIT = 128;

function decode(file: ArrayBuffer) {
	const headLength = new DataView(file).getUint32(0, true);
	const header = JSON.parse(
		new TextDecoder().decode(new Uint8Array(file, 4, headLength))
	) as Header;
	let at = 4 + headLength;
	const take = (bytes: number) => (at += bytes) - bytes;
	const { count, indexCount } = header;
	return {
		header,
		index: new Uint32Array(file, take(indexCount * 4), indexCount),
		position: new Int16Array(file, take(count * 6), count * 3),
		normal: new Int8Array(file, take(count * 3), count * 3),
		shade: new Uint8Array(file, take(count), count),
		muscle: new Uint8Array(file, take(count), count)
	};
}

/** Between two steps of what takes long: once nothing else is on, and no finger moves a screen. */
async function pause(): Promise<void> {
	do {
		await whenStill();
		await new Promise((resolve) => requestIdleCallback(resolve, { timeout: 1000 }));
	} while (isSwiping());
}

/** One drawing surface of the graphics card for all the pages: a second would cost it all again. */
let stage: Promise<Stage> | undefined;
type Stage = Awaited<ReturnType<typeof setUp>>;

async function setUp(url: string) {
	// 3 MB, once: more time than the five seconds that reads of data get.
	const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
	if (!response.ok) throw new Error(`body: ${response.status}`);
	const file = await response.arrayBuffer();
	await pause();
	const { header, index, position, normal, shade, muscle } = decode(file);
	const geometry = new BufferGeometry();
	geometry.setIndex(new BufferAttribute(index, 1));
	const metres = new Float32Array(position.length);
	for (let i = 0; i < metres.length; i++) metres[i] = position[i] / header.scale;
	geometry.setAttribute('position', new BufferAttribute(metres, 3));
	geometry.setAttribute('normal', new BufferAttribute(normal, 3, true));
	const color = new BufferAttribute(new Uint8Array(header.count * 4), 4, true);
	geometry.setAttribute('color', color);
	await pause();

	const renderer = new WebGLRenderer({ alpha: true, antialias: true });
	renderer.outputColorSpace = SRGBColorSpace;
	const scene = new Scene();
	const camera = new PerspectiveCamera(16, 1, 1, 20);
	const body = new Mesh(
		geometry,
		new MeshStandardMaterial({ vertexColors: true, roughness: 0.55 })
	);
	scene.add(body);
	scene.add(new HemisphereLight('#e8edf6', '#30343c', 1.5));
	for (const [hex, power, x, y, z] of [
		['#fff4ea', 2.6, -2, 3, 3],
		['#dfe9ff', 0.9, 3, 1.5, 2.5],
		['#e6eeff', 2.2, 2, 2.5, -3],
		['#fff0e4', 1.3, -2.5, 2, -2.5]
	] as const) {
		const light = new DirectionalLight(hex, power);
		light.position.set(x, y, z);
		scene.add(light);
	}
	await pause();
	await renderer.compileAsync(scene, camera);
	await pause();

	/** Those that are painted anew when the graphics card gives the surface back. */
	const redraws = new Set<() => void>();
	renderer.domElement.addEventListener('webglcontextrestored', () => {
		for (const redraw of redraws) redraw();
	});

	let painted = '';
	const paint = (colors: Colors) => {
		const key = JSON.stringify(colors);
		if (key === painted) return;
		painted = key;
		const rgb = (hex: string) => {
			const { r, g, b } = new Color(hex);
			return [r * 255, g * 255, b * 255];
		};
		const palette = [
			rgb(REST),
			...header.muscles.map((name) => rgb(colors[name] ?? REST)),
			rgb(OTHER)
		];
		const array = color.array as Uint8Array;
		for (let i = 0; i < header.count; i++) {
			const own = palette[muscle[i] & OTHER_BIT ? palette.length - 1 : muscle[i]];
			// Darker in the folds between the muscles.
			const light = 0.3 + 0.7 * (shade[i] / 255);
			for (let k = 0; k < 3; k++) array[i * 4 + k] = own[k] * light;
			array[i * 4 + 3] = 255;
		}
		color.needsUpdate = true;
	};

	/** Puts the body and the camera as one picture wants them. */
	const pose = (angle: number, width: number, height: number) => {
		body.rotation.y = angle;
		camera.aspect = width / height;
		const middle = header.height / 2;
		const away = (header.height * 0.53) / Math.tan((camera.fov * Math.PI) / 360);
		camera.position.set(0, middle, away);
		camera.lookAt(0, middle, 0);
		camera.updateProjectionMatrix();
	};

	return { header, renderer, scene, camera, body, redraws, paint, pose };
}

/**
 * The body in three dimensions, as a picture on `canvas`. It stands still, so it is one draw call,
 * made only when something changed: nothing runs while nobody touches it. The picture stays while
 * the finger moves the screens; what changed meanwhile is drawn after.
 */
export async function createBody(canvas: HTMLCanvasElement, url: string): Promise<BodyView> {
	stage ??= setUp(url).catch((error: unknown) => {
		stage = undefined;
		throw error;
	});
	const { header, renderer, scene, camera, body, redraws, paint, pose } = await stage;
	const picture = canvas.getContext('2d')!;

	let colors: Colors = {};
	let angle = 0;
	let size = { width: 0, height: 0 };
	let frame = 0;
	let isWaiting = false;
	let isGone = false;

	const render = () => {
		frame = 0;
		if (isGone || !size.width || !size.height) return;
		if (isSwiping()) return draw();
		// More than two per pixel only costs time.
		const ratio = Math.min(2, window.devicePixelRatio);
		const [width, height] = [Math.floor(size.width * ratio), Math.floor(size.height * ratio)];
		const surface = renderer.domElement;
		if (surface.width !== width || surface.height !== height) {
			renderer.setSize(width, height, false);
		}
		if (canvas.width !== width || canvas.height !== height)
			Object.assign(canvas, { width, height });
		paint(colors);
		pose(angle, size.width, size.height);
		renderer.render(scene, camera);
		picture.clearRect(0, 0, width, height);
		picture.drawImage(surface, 0, 0);
	};
	const draw = () => {
		if (frame || isWaiting) return;
		if (!isSwiping()) {
			frame = requestAnimationFrame(render);
			return;
		}
		isWaiting = true;
		void pause().then(() => {
			isWaiting = false;
			draw();
		});
	};
	redraws.add(draw);

	const labelsAt = (at: number) => {
		const steps = header.labels.length;
		const step = Math.round((at / (2 * Math.PI)) * steps);
		return header.labels[((step % steps) + steps) % steps];
	};

	return {
		paint(next) {
			colors = next;
			draw();
		},
		turn(next) {
			angle = next;
			draw();
		},
		resize(width, height) {
			if (width === size.width && height === size.height) return;
			size = { width, height };
			draw();
		},
		marks(muscles) {
			pose(angle, size.width || 1, size.height || 1);
			body.updateMatrixWorld();
			camera.updateMatrixWorld();
			const labels = labelsAt(angle);
			const project = ([x, y, z]: [number, number, number, number]) => {
				const point = new Vector3(x, y, z).applyMatrix4(body.matrixWorld).project(camera);
				return {
					x: ((point.x + 1) / 2) * size.width,
					y: ((1 - point.y) / 2) * size.height
				};
			};
			return muscles.flatMap((name) =>
				labels[header.muscles.indexOf(name)].flatMap((label, side) =>
					label ? [{ muscle: name, isLeft: side === 0, ...project(label) }] : []
				)
			);
		},
		bestAngle(name) {
			const i = header.muscles.indexOf(name);
			const sizes = header.labels.map((labels) =>
				Math.max(...labels[i].map((label) => label?.[3] ?? 0))
			);
			return (sizes.indexOf(Math.max(...sizes)) / sizes.length) * 2 * Math.PI;
		},
		destroy() {
			isGone = true;
			cancelAnimationFrame(frame);
			redraws.delete(draw);
		}
	};
}
