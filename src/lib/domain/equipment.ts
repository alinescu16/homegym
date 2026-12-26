export const EQUIPMENT_IDS = [
	'bar',
	'zbar',
	'landmine',
	'vhandle',
	'dumbbells',
	'plate',
	'neckstrap',
	'wristroller',
	'bench',
	'trx',
	'bands',
	'clamps',
	'roller',
	'handles',
	'rope',
	'rack',
	'step',
	'pack'
] as const;

export type EquipmentId = (typeof EQUIPMENT_IDS)[number];
export type Use = 'use' | 'rare' | 'never';
export type Equipment = Record<EquipmentId, { owned: boolean; use: Use }>;

export const EQUIPMENT_LABELS: Record<EquipmentId, string> = {
	bar: 'Bară olimpică',
	zbar: 'Bară Z',
	landmine: 'Landmine',
	vhandle: 'Mâner V',
	dumbbells: 'Gantere',
	plate: 'Disc ținut în mâini',
	neckstrap: 'Curea pentru cap și gât',
	wristroller: 'Rolă pentru încheietura mâinii',
	bench: 'Bancă',
	trx: 'TRX',
	bands: 'Benzi elastice',
	clamps: 'Clești pentru antebraț',
	roller: 'Roată pentru abdomen',
	handles: 'Mânere pentru flotări',
	rope: 'Coardă',
	rack: 'Rack',
	step: 'Treaptă joasă',
	pack: 'Rucsac'
};

export function isEquipmentId(id: string): id is EquipmentId {
	return (EQUIPMENT_IDS as readonly string[]).includes(id);
}

/** The pieces not owned, in the order of `gear`. An unknown id counts as missing. */
export function missingGear<Id extends string>(gear: Id[], equipment: Equipment): Id[] {
	return gear.filter((id) => !isEquipmentId(id) || !equipment[id].owned);
}

/** "Îți lipsește: Rack", "Îți lipsesc: Bancă, Rack" */
export function missingText(missing: EquipmentId[]): string {
	const names = missing.map((id) => EQUIPMENT_LABELS[id]).join(', ');
	return `${missing.length === 1 ? 'Îți lipsește' : 'Îți lipsesc'}: ${names}`;
}

export function canDo(gear: string[], equipment: Equipment): boolean {
	return missingGear(gear, equipment).length === 0;
}

/** The strictest use among the pieces. */
export function gearUse(gear: string[], equipment: Equipment): Use {
	const uses = gear.filter(isEquipmentId).map((id) => equipment[id].use);
	if (uses.includes('never')) return 'never';
	return uses.includes('rare') ? 'rare' : 'use';
}
