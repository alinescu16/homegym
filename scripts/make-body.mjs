/* eslint-disable @typescript-eslint/ban-ts-comment, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return, @typescript-eslint/unbound-method */
// @ts-nocheck -- run once per release of the model, whose files have no types.
/**
 * Makes static/body.bin, the body under "Mușchi lucrați", from a release of human-muscle-rig:
 *   node scripts/make-body.mjs <folder with human-muscle-rig.glb and human-muscle-rig.json>
 * Given static/body.bin instead, it marks the neck and places the labels in that file again.
 * Every triangle is kept. What goes is what a body that stands still doesn't need: bones and
 * weights. Added are the muscle of the app that each point belongs to, and for 36 directions
 * where each muscle is seen best, which is where its label points.
 *
 * Model: human-muscle-rig (c) 2026 Robin Neubauer, CC BY 4.0, adapted from BodyParts3D (c) The
 * Database Center for Life Science, CC BY 4.0. Changed here: fuller muscles, no rig.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const folder = process.argv[2];
if (!folder) throw new Error('Spune folderul cu human-muscle-rig.glb');

/** The order is the number stored per point; 0 is everything else. */
const MUSCLES = {
	chest: ['chest'],
	back: ['lats', 'upper_back', 'lower_back', 'traps', 'rotator_cuff'],
	shoulders: ['shoulders'],
	biceps: ['biceps'],
	triceps: ['triceps'],
	forearms: ['forearm_flexors', 'forearm_extensors'],
	core: ['abs', 'obliques', 'serratus', 'deep_core'],
	quads: ['quads'],
	hamstrings: ['hamstrings'],
	glutes: ['glutes'],
	calves: ['calves', 'deep_calf'],
	// Found by its place, see `markNeck`.
	neck: []
};
/** The same athletic build as in the exercise videos, in millimetres. */
const FULLER = {
	chest: 9, lats: 7, shoulders: 10, biceps: 9, triceps: 9, forearm_flexors: 5, forearm_extensors: 5,
	glutes: 9, quads: 11, hamstrings: 9, calves: 9, traps: 6, adductors: 6, shins: 4, peroneals: 3,
	abs: 3, obliques: 3, upper_back: 5, lower_back: 4, hip_abductors: 6, rotator_cuff: 5
}; // prettier-ignore
const STEPS = 36;

const positions = [], normals = [], shades = [], muscles = [], indices = []; // prettier-ignore
const SCALE = 16000;
if (folder.endsWith('.bin')) readMade();
else readModel();
markNeck();

/** The points of a body made before. */
function readMade() {
	const { buffer } = Uint8Array.from(readFileSync(folder));
	const headLength = new DataView(buffer).getUint32(0, true);
	const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, headLength)));
	let at = 4 + headLength;
	const take = (Type, length) => {
		const part = new Type(buffer, at, length);
		at += part.byteLength;
		return part;
	};
	for (const i of take(Uint32Array, head.indexCount)) indices.push(i);
	for (const v of take(Int16Array, head.count * 3)) positions.push(v / head.scale);
	for (const v of take(Int8Array, head.count * 3)) normals.push(v / 127);
	for (const v of take(Uint8Array, head.count)) shades.push(v / 255);
	const names = [null, ...Object.keys(MUSCLES)];
	for (const v of take(Uint8Array, head.count)) {
		const name = [null, ...head.muscles][v & 127];
		muscles.push(names.indexOf(name) | (v & 128));
	}
}

/**
 * The muscles of the neck are the ones of no other group that end under the head: each is a
 * piece of its own, whose top is between the shoulders and the jaw.
 */
function markNeck() {
	const parent = shades.map((_, i) => i);
	const find = (i) => {
		while (parent[i] !== i) i = parent[i] = parent[parent[i]];
		return i;
	};
	for (let t = 0; t < indices.length; t += 3) {
		for (const other of [indices[t + 1], indices[t + 2]]) parent[find(indices[t])] = find(other);
	}
	const feet = positions.reduce(
		(least, v, i) => (i % 3 === 1 ? Math.min(least, v) : least),
		Infinity
	);
	const tops = new Map();
	for (let i = 0; i < shades.length; i++) {
		const root = find(i);
		tops.set(root, Math.max(tops.get(root) ?? 0, positions[i * 3 + 1] - feet));
	}
	const neck = Object.keys(MUSCLES).indexOf('neck') + 1;
	for (let i = 0; i < shades.length; i++) {
		const top = tops.get(find(i));
		if (muscles[i] === 0 && top > 1.48 && top < 1.6) muscles[i] = neck;
	}
}

function readModel() {
	const glb = readFileSync(join(folder, 'human-muscle-rig.glb'));
	const meta = JSON.parse(readFileSync(join(folder, 'human-muscle-rig.json'), 'utf8'));
	const jsonLength = glb.readUInt32LE(12);
	const gltf = JSON.parse(glb.toString('utf8', 20, 20 + jsonLength));
	const data = glb.subarray(20 + jsonLength + 8);

	/** @param {number} index */
	function read(index) {
		const accessor = gltf.accessors[index];
		const view = gltf.bufferViews[accessor.bufferView];
		const width = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[accessor.type];
		const [bytes, get] = {
			5126: [4, data.readFloatLE],
			5123: [2, data.readUInt16LE],
			5125: [4, data.readUInt32LE]
		}[accessor.componentType];
		const step = view.byteStride ?? bytes * width;
		const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
		const out = new Float64Array(accessor.count * width);
		for (let i = 0; i < accessor.count; i++) {
			for (let k = 0; k < width; k++)
				out[i * width + k] = get.call(data, start + i * step + k * bytes);
		}
		return out;
	}

	const cellOf = new Map(meta.structures.map((s) => [s.id, s.cell]));
	const structuresOf = new Map(meta.groups.map((g) => [g.id, g.structures]));
	const covers = new Map(meta.patches.map((p) => [p.cell, cellOf.get(p.covering)]));
	const muscleOfCell = new Map();
	Object.values(MUSCLES).forEach((groups, i) => {
		for (const group of groups) {
			for (const s of structuresOf.get(group)) {
				if (!muscleOfCell.has(cellOf.get(s))) muscleOfCell.set(cellOf.get(s), i + 1);
			}
		}
	});
	const fullerCell = new Map();
	for (const [group, mm] of Object.entries(FULLER)) {
		for (const s of structuresOf.get(group)) fullerCell.set(cellOf.get(s), mm / 1000);
	}
	for (const [id, cell] of cellOf) if (id.startsWith('sartorius')) fullerCell.set(cell, 0.009);

	gltf.meshes[0].primitives.forEach((primitive, layer) => {
		const base = positions.length / 3;
		const p = read(primitive.attributes.POSITION);
		const n = read(primitive.attributes.NORMAL);
		const uv = read(primitive.attributes.TEXCOORD_0);
		for (let i = 0; i < p.length / 3; i++) {
			let cell = Math.floor(uv[i * 2] * 512);
			cell = covers.get(cell) ?? cell;
			const shade = Math.min(1, Math.max(0, (uv[i * 2 + 1] * 8 - 0.5) / 7));
			const more = (fullerCell.get(cell) ?? 0) * (0.35 + 0.65 * shade);
			for (let k = 0; k < 3; k++) {
				positions.push(p[i * 3 + k] + n[i * 3 + k] * more);
				normals.push(n[i * 3 + k]);
			}
			shades.push(shade);
			// Bones, tendons and the head are a little lighter than muscles at rest.
			muscles.push((muscleOfCell.get(cell) ?? 0) + (layer === 0 ? 0 : 128));
		}
		for (const i of read(primitive.indices)) indices.push(i + base);
	});
}

let low = Infinity, high = -Infinity; // prettier-ignore
for (let i = 1; i < positions.length; i += 3) {
	low = Math.min(low, positions[i]);
	high = Math.max(high, positions[i]);
}
const count = shades.length;
// Metres, feet at 0; `SCALE` of a metre is finer than the model.
for (let i = 1; i < positions.length; i += 3) positions[i] -= low;

/**
 * For each direction, the point in the middle of the largest visible patch of each muscle, on
 * the left and on the right of the picture.
 */
function lookAround() {
	const W = 240, H = 440, PX = 235; // prettier-ignore
	const steps = [];
	for (let step = 0; step < STEPS; step++) {
		const turn = (step / STEPS) * 2 * Math.PI;
		const sin = Math.sin(turn), cos = Math.cos(turn); // prettier-ignore
		const depth = new Float32Array(W * H).fill(-Infinity);
		const id = new Uint8Array(W * H);
		const X = new Float32Array(count), Y = new Float32Array(count), Z = new Float32Array(count); // prettier-ignore
		for (let i = 0; i < count; i++) {
			const x = positions[i * 3], z = positions[i * 3 + 2]; // prettier-ignore
			X[i] = W / 2 + (x * cos + z * sin) * PX;
			Y[i] = H - 10 - positions[i * 3 + 1] * PX;
			Z[i] = z * cos - x * sin;
		}
		for (let t = 0; t < indices.length; t += 3) {
			const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]];
			const area = (X[b] - X[a]) * (Y[c] - Y[a]) - (X[c] - X[a]) * (Y[b] - Y[a]);
			if (Math.abs(area) < 1e-9) continue;
			const x0 = Math.max(0, Math.ceil(Math.min(X[a], X[b], X[c])));
			const x1 = Math.min(W - 1, Math.floor(Math.max(X[a], X[b], X[c])));
			const y0 = Math.max(0, Math.ceil(Math.min(Y[a], Y[b], Y[c])));
			const y1 = Math.min(H - 1, Math.floor(Math.max(Y[a], Y[b], Y[c])));
			for (let y = y0; y <= y1; y++) {
				for (let x = x0; x <= x1; x++) {
					const u = ((X[b] - x) * (Y[c] - y) - (X[c] - x) * (Y[b] - y)) / area;
					const v = ((X[c] - x) * (Y[a] - y) - (X[a] - x) * (Y[c] - y)) / area;
					if (u < 0 || v < 0 || u + v > 1) continue;
					const z = u * Z[a] + v * Z[b] + (1 - u - v) * Z[c];
					if (z <= depth[y * W + x]) continue;
					depth[y * W + x] = z;
					id[y * W + x] = muscles[a] & 127;
				}
			}
		}
		// How far each pixel is from the edge of its muscle: the largest is the middle.
		const inside = new Uint16Array(W * H);
		const best = Object.keys(MUSCLES).map(() => [0, 1].map(() => ({ inside: 0, at: 0 })));
		for (let i = W + 1; i < W * H; i++) {
			if (!id[i]) continue;
			const same = [i - 1, i - W, i - W - 1].every((j) => id[j] === id[i]);
			inside[i] = same ? 1 + Math.min(inside[i - 1], inside[i - W], inside[i - W - 1]) : 1;
			const b = best[id[i] - 1][(i % W) - inside[i] / 2 < W / 2 ? 0 : 1];
			if (inside[i] > b.inside) Object.assign(b, { inside: inside[i], at: i });
		}
		steps.push(
			best.map((sides) =>
				sides.map(({ inside, at }) => {
					if (inside < 8) return null;
					const half = Math.floor(inside / 2);
					const px = (at % W) - half, py = Math.floor(at / W) - half; // prettier-ignore
					const right = (px - W / 2) / PX, z = depth[py * W + px]; // prettier-ignore
					const point = [right * cos - z * sin, (H - 10 - py) / PX, right * sin + z * cos];
					return [...point.map((v) => Math.round(v * 1000) / 1000), inside];
				})
			)
		);
	}
	return steps;
}

const header = {
	count,
	indexCount: indices.length,
	scale: SCALE,
	height: high - low,
	muscles: Object.keys(MUSCLES),
	labels: lookAround()
};
let head = Buffer.from(JSON.stringify(header));
head = Buffer.concat([head, Buffer.alloc((4 - (head.length % 4)) % 4, ' ')]);
const size = Buffer.alloc(4);
size.writeUInt32LE(head.length);
const position = Int16Array.from(positions, (v) => Math.round(v * SCALE));
const parts = [
	size,
	head,
	Buffer.from(Uint32Array.from(indices).buffer),
	Buffer.from(position.buffer),
	Buffer.from(Int8Array.from(normals, (v) => Math.round(v * 127)).buffer),
	Buffer.from(Uint8Array.from(shades, (v) => Math.round(v * 255)).buffer),
	Buffer.from(Uint8Array.from(muscles).buffer)
];
writeFileSync('static/body.bin', Buffer.concat(parts));
console.log(`static/body.bin: ${count} puncte, ${indices.length / 3} triunghiuri`);
