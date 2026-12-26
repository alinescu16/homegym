import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { box, swipe } from './helpers';

/** Waits for the page to be interactive: before that, presses are lost. */
async function open(page: Page): Promise<void> {
	await page.goto('/dev/ui', { waitUntil: 'networkidle' });
}

async function expectAccessible(page: Page): Promise<void> {
	// Mid-animation colours are blended, and would fail for nothing.
	await page.waitForFunction(() =>
		document.getAnimations().every(
			(animation) =>
				animation.playState !== 'running' ||
				// The phone's drawer is tied to its scrolling, not to time.
				animation.timeline !== document.timeline ||
				// The Skeleton's pulse never ends.
				animation.effect?.getTiming().iterations === Infinity
		)
	);
	expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
}

async function expectBigTargets(page: Page, scope: string): Promise<void> {
	const targets = page
		.locator(scope)
		.locator('button, input, [role=option], [role=radio], [role=switch]')
		.filter({ visible: true });
	expect(await targets.count()).toBeGreaterThan(0);
	for (const target of await targets.all()) {
		// Hidden inputs that only carry a form's value.
		if ((await target.getAttribute('aria-hidden')) === 'true') continue;
		const { width, height } = await box(target);
		const markup = await target.evaluate((element) => element.outerHTML);
		// Transforms can leave 43.99.
		expect(Math.round(height), markup).toBeGreaterThanOrEqual(44);
		expect(Math.round(width), markup).toBeGreaterThanOrEqual(44);
	}
}

test('Dialog', async ({ page }) => {
	await open(page);
	const opener = page.getByRole('button', { name: 'Deschide Dialog' });
	await opener.click();
	const dialog = page.getByRole('dialog', { name: 'Pauza dintre seturi' });
	await expect(dialog).toBeVisible();
	await expect(dialog).toHaveAccessibleDescription('Se aplică de la următorul set.');
	await expect(page.getByTestId('dialog-value')).toHaveText('deschis');
	await expectAccessible(page);
	await expectBigTargets(page, '[role=dialog]');

	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
	await expect(opener).toBeFocused();
	await expect(page.getByTestId('dialog-value')).toHaveText('închis');

	await opener.click();
	await dialog.getByRole('button', { name: 'Închide', exact: true }).click();
	await expect(dialog).toBeHidden();
	await expect(opener).toBeFocused();
});

test('AlertDialog', async ({ page }) => {
	await open(page);
	const opener = page.getByRole('button', { name: 'Deschide AlertDialog' });
	const dialog = page.getByRole('alertdialog', { name: 'Ștergi setul 3?' });
	const value = page.getByTestId('alert-dialog-value');

	await opener.click();
	await expect(dialog).toBeVisible();
	await expectAccessible(page);
	await expectBigTargets(page, '[role=alertdialog]');
	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
	await expect(opener).toBeFocused();

	await opener.click();
	await dialog.getByRole('button', { name: 'Renunță' }).click();
	await expect(dialog).toBeHidden();
	await expect(value).toHaveText('0');

	await opener.click();
	await dialog.getByRole('button', { name: 'Șterge' }).dblclick();
	await expect(dialog).toBeHidden();
	await expect(value).toHaveText('1');
});

test('Drawer', async ({ page }, { project }) => {
	await open(page);
	const opener = page.getByRole('button', { name: 'Deschide Drawer' });
	await opener.click();
	const drawer = page.getByRole('dialog', { name: 'Filtre' });
	await expect(drawer).toBeVisible();

	const viewport = page.viewportSize()!;
	await expect
		.poll(async () => {
			const { x, y, width, height } = await box(drawer);
			return project.name === 'phone'
				? [Math.round(y + height), Math.round(width)]
				: [Math.round(x + width), Math.round(height)];
		})
		.toEqual(
			project.name === 'phone'
				? [viewport.height, viewport.width]
				: [viewport.width, viewport.height]
		);
	const { width, height } = await box(drawer);
	if (project.name === 'phone') expect(height).toBeLessThanOrEqual(viewport.height * 0.85 + 1);
	else expect(width).toBeLessThanOrEqual(420);

	// Long content scrolls inside, and the footer stays in view.
	const last = drawer.getByRole('switch', { name: 'Filtrul 30' });
	await expect(last).not.toBeInViewport();
	await last.scrollIntoViewIfNeeded();
	await expect(last).toBeInViewport();
	await expect(drawer.getByRole('button', { name: 'Arată rezultatele' })).toBeInViewport({
		ratio: 1
	});

	await expectAccessible(page);
	await expectBigTargets(page, '[role=dialog]');
	await page.keyboard.press('Escape');
	await expect(drawer).toBeHidden();
	await expect(opener).toBeFocused();
	await expect(page.getByTestId('drawer-value')).toHaveText('închis');
});

test('Drawer opens and closes within 200 ms', async ({ page }) => {
	await open(page);
	/** How long the sheet visibly moves after `press`, from its first to its last step. */
	const motion = async (press: () => Promise<void>, until: 'visible' | 'hidden') => {
		await page.evaluate(() => {
			const store = window as typeof window & { steps: number[]; watching: boolean };
			store.steps = [];
			store.watching = true;
			let last: string | undefined;
			const watch = () => {
				const sheet = document.querySelector('[data-slot="drawer-content"]');
				if (sheet) {
					const { x, y } = sheet.getBoundingClientRect();
					const place = `${Math.round(x)},${Math.round(y)}`;
					if (last !== undefined && place !== last) store.steps.push(performance.now());
					last = place;
				}
				if (store.watching) requestAnimationFrame(watch);
			};
			watch();
		});
		await press();
		await page.getByRole('dialog', { name: 'Filtre' }).waitFor({ state: until });
		// Longer than the limit, so that a late step is seen.
		await page.waitForTimeout(400);
		return page.evaluate(() => {
			const store = window as typeof window & { steps: number[]; watching: boolean };
			store.watching = false;
			return { count: store.steps.length, ms: store.steps.at(-1)! - store.steps[0] };
		});
	};
	const opening = await motion(
		() => page.getByRole('button', { name: 'Deschide Drawer' }).tap(),
		'visible'
	);
	expect(opening.count).toBeGreaterThan(1);
	expect(opening.ms).toBeLessThanOrEqual(200);
	const closing = await motion(
		() => page.getByRole('dialog').getByRole('button', { name: 'Închide' }).tap(),
		'hidden'
	);
	expect(closing.count).toBeGreaterThan(1);
	expect(closing.ms).toBeLessThanOrEqual(200);
});

test.describe('with a mouse', () => {
	// Touch screens have no hover styles.
	test.use({ hasTouch: false, isMobile: false });

	test('destructive text has contrast on every surface, hovered too', async ({ page }) => {
		await open(page);
		const contrast = async (scope: string) => {
			const { violations, passes } = await new AxeBuilder({ page })
				.include(scope)
				.withRules(['color-contrast'])
				.analyze();
			expect(violations, scope).toEqual([]);
			// What axe can't work out would otherwise go unnoticed.
			return passes.flatMap(({ nodes }) => nodes).length;
		};
		for (const surface of ['background', 'card', 'popover']) {
			const scope = `[data-testid="destructive-${surface}"]`;
			await page.mouse.move(0, 0);
			expect(await contrast(scope)).toBe(4);
			for (const target of ['button', 'a']) {
				const element = page.locator(`${scope} ${target}`);
				const colour = () => element.evaluate((e) => getComputedStyle(e).backgroundColor);
				const before = await colour();
				await element.hover();
				expect(await colour()).not.toBe(before);
				expect(await contrast(`${scope} ${target}`)).toBe(1);
			}
		}
	});
});

test('Menu', async ({ page }) => {
	await open(page);
	const trigger = page.getByRole('button', { name: 'Mai multe' });
	const value = page.getByTestId('menu-value');
	await trigger.focus();
	await page.keyboard.press('Enter');
	const items = page.getByRole('menuitem');
	await expect(items).toHaveText(['Corectează', 'Șterge']);
	await expect(items.first()).toBeFocused();
	await expectAccessible(page);
	await page.keyboard.press('Escape');
	await expect(items).toHaveCount(0);
	await expect(trigger).toBeFocused();
	await expect(value).toHaveText('gol');

	await page.keyboard.press('Enter');
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('Enter');
	await expect(value).toHaveText('delete');
	await trigger.tap();
	await items.first().tap();
	await expect(items).toHaveCount(0);
	await expect(value).toHaveText('delete, edit');
});

test('Select', async ({ page }) => {
	await open(page);
	const select = page.getByLabel('Grupă', { exact: true });
	const value = page.getByTestId('select-value');
	await expect(select).toContainText('Alege o grupă');
	await expect(value).toHaveText('nimic, 0 schimbări');

	await select.focus();
	await page.keyboard.press('Enter');
	const list = page.getByRole('listbox', { name: 'Grupă' });
	await expect(list).toBeVisible();
	await expectAccessible(page);
	await expectBigTargets(page, '[data-slot="select-content"]');
	await page.keyboard.press('ArrowDown');
	await expect(page.getByRole('option', { name: 'Spate' })).toHaveCSS('outline-style', 'solid');
	await page.keyboard.press('Enter');
	await expect(list).toBeHidden();
	await expect(select).toContainText('Spate');
	await expect(select).toBeFocused();
	await expect(value).toHaveText('back, 1 schimbări');

	await select.tap();
	await page.getByRole('option', { name: 'Picioare' }).tap();
	await expect(value).toHaveText('legs, 2 schimbări');
	await expect(page.getByLabel('Grupă, oprit')).toBeDisabled();
});

test('Switch', async ({ page }) => {
	await open(page);
	const control = page.getByRole('switch', { name: 'Sunet la final' });
	const value = page.getByTestId('switch-value');
	await expect(control).toHaveAccessibleDescription('Un semnal scurt când se termină pauza.');
	await expect(value).toHaveText('oprit, 0 schimbări');
	await control.focus();
	await page.keyboard.press('Space');
	await expect(control).toBeChecked();
	await expect(value).toHaveText('pornit, 1 schimbări');
	await page.getByText('Sunet la final', { exact: true }).tap();
	await expect(control).not.toBeChecked();
	await expect(value).toHaveText('oprit, 2 schimbări');
	await expect(page.getByRole('switch', { name: 'Vibrație' })).toBeDisabled();
});

test('SegmentedControl', async ({ page }) => {
	await open(page);
	const group = page.getByRole('radiogroup', { name: 'Perioadă' });
	const value = page.getByTestId('segmented-control-value');
	await expect(group.getByRole('radio', { name: 'Lună' })).toBeChecked();
	await group.getByRole('radio', { name: 'Lună' }).focus();
	await page.keyboard.press('ArrowRight');
	await expect(group.getByRole('radio', { name: 'An' })).toBeChecked();
	await expect(value).toHaveText('year, 1 schimbări');
	await group.getByRole('radio', { name: 'Săptămână' }).tap();
	await expect(value).toHaveText('week, 2 schimbări');
});

test('SearchField', async ({ page }) => {
	await open(page);
	const field = page.getByRole('searchbox', { name: 'Caută un exercițiu' });
	const clear = page.getByRole('button', { name: 'Șterge căutarea' });
	const value = page.getByTestId('search-field-value');
	await expect(clear).toBeHidden();
	await field.fill('squat');
	await expect(value).toHaveText('squat');
	await expectBigTargets(page, '[data-slot="input-group"]');
	await clear.click();
	await expect(field).toHaveValue('');
	await expect(value).toHaveText('gol');
	await expect(field).toBeFocused();

	await page.keyboard.type('row');
	await expect(clear).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(field).toHaveValue('');
	await expect(clear).toBeHidden();
	await expect(field).toBeFocused();
});

test('NumberStepper', async ({ page }) => {
	await open(page);
	const field = page.getByLabel('Greutatea barei');
	const value = page.getByTestId('number-stepper-value');
	const stepper = page.locator('[data-slot="number-input"]').filter({ has: field });
	await expect(field).toHaveValue('7,5');
	await expect(field).toHaveAttribute('inputmode', 'decimal');
	await expect(value).toHaveText('7.5, 0 schimbări');

	await stepper.getByRole('button', { name: 'Crește' }).click();
	await expect(field).toHaveValue('7,6');
	await expect(value).toHaveText('7.6, 1 schimbări');
	await stepper.getByRole('button', { name: 'Scade' }).click();
	await expect(value).toHaveText('7.5, 2 schimbări');

	await field.fill('8,5');
	await expect(value).toContainText('2 schimbări');
	await field.press('Enter');
	await expect(value).toHaveText('8.5, 3 schimbări');

	await field.fill('99');
	await field.press('Enter');
	await expect(field).toHaveValue('50');
	await expect(value).toHaveText('50, 4 schimbări');

	await field.fill('');
	await field.press('Enter');
	await expect(value).toHaveText('gol, 5 schimbări');
});

test.describe('Toasts', () => {
	async function openWithClock(page: Page) {
		await page.clock.install();
		await open(page);
		return {
			show: page.getByRole('button', { name: 'Arată cu anulare' }),
			undo: page.getByRole('button', { name: 'Anulează' }),
			log: page.getByTestId('toasts-value'),
			region: page.getByRole('region', { name: 'Notificări' })
		};
	}

	test('"Anulează" takes the change back and nothing follows', async ({ page }) => {
		const { show, undo, log } = await openWithClock(page);
		await show.tap();
		await expect(undo).toBeInViewport({ ratio: 1 });
		await expectBigTargets(page, '[data-slot="toast"]');
		await undo.tap();
		await expect(log).toHaveText('undo');
		await page.clock.runFor(10_000);
		await expect(undo).toHaveCount(0);
		await expect(log).toHaveText('undo');
	});

	test('left alone, it expires once after 8 s', async ({ page }) => {
		const { show, undo, log } = await openWithClock(page);
		await show.tap();
		await expect(undo).toBeVisible();
		await page.clock.runFor(7000);
		await expect(undo).toBeVisible();
		await expect(log).toHaveText('gol');
		await page.clock.runFor(1500);
		await expect(undo).toHaveCount(0);
		await expect(log).toHaveText('expire');
		await page.clock.runFor(10_000);
		await expect(log).toHaveText('expire');
	});

	test('dismissed with Escape, it expires once', async ({ page }) => {
		const { show, undo, log } = await openWithClock(page);
		await show.tap();
		await expect(undo).toBeVisible();
		await page.keyboard.press('F6');
		await page.keyboard.press('Escape');
		await expect(undo).toHaveCount(0);
		await page.clock.runFor(10_000);
		await expect(log).toHaveText('expire');
	});

	test('swiped away, it expires once', async ({ page }) => {
		const { show, undo, log, region } = await openWithClock(page);
		await show.tap();
		await expect(undo).toBeVisible();
		// While it still slides in, the finger would land where it was, below the screen of the tablet.
		await region
			.locator('[data-slot="toast"]:not([data-starting-style])')
			.evaluate(async (toast) => {
				await Promise.all(toast.getAnimations().map(({ finished }) => finished));
			});
		const { x, y } = await box(region.getByText('Set șters'));
		// Few steps: on a busy machine many would be too slow for a flick.
		await swipe(page, { x: x + 5, y: y + 5 }, 60, { steps: 4, holdMs: 0 });
		await expect(undo).toHaveCount(0);
		await page.clock.runFor(10_000);
		await expect(log).toHaveText('expire');
	});

	test('two in a row give one entry each', async ({ page }) => {
		const { show, undo, log } = await openWithClock(page);
		await show.tap();
		await show.tap();
		await expect(undo).toHaveCount(2);
		await page.clock.runFor(9000);
		await expect(undo).toHaveCount(0);
		await expect(log).toHaveText('expire, expire');
	});

	test('sits above the tabs and passes axe', async ({ page }, { project }) => {
		const { region } = await openWithClock(page);
		await page.getByRole('button', { name: 'Arată o eroare' }).tap();
		await expect(region.getByText('Nu s-a putut salva.')).toBeVisible();
		await page.getByRole('button', { name: 'Arată un mesaj' }).tap();
		await expect(region.getByText('Salvat')).toBeVisible();
		const { x, y, width, height } = await box(region);
		expect(x).toBeGreaterThanOrEqual(16);
		expect(x + width).toBeLessThanOrEqual(page.viewportSize()!.width - 16);
		const tabs = await box(page.getByRole('navigation', { name: 'Principal' }));
		const floor = project.name === 'phone' ? tabs.y : page.viewportSize()!.height;
		expect(y + height).toBeLessThan(floor);
		await expectAccessible(page);
	});
});

test('the components at rest are big enough to hit', async ({ page }) => {
	// Hundreds of them, one after another.
	test.slow();
	await open(page);
	await expectBigTargets(page, 'main');
});

test('open overlays fit a width of 360 px', async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 640 });
	await open(page);
	for (const name of ['Dialog', 'AlertDialog', 'Drawer']) {
		await page.getByRole('button', { name: `Deschide ${name}`, exact: true }).click();
		const overlay = page.locator('[role=dialog], [role=alertdialog]');
		await expect(overlay).toBeVisible();
		const { x, width } = await box(overlay);
		expect(x).toBeGreaterThanOrEqual(0);
		expect(x + width).toBeLessThanOrEqual(360);
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
		await page.keyboard.press('Escape');
		await expect(overlay).toBeHidden();
	}
});

test('TextField', async ({ page }) => {
	await open(page);
	const field = page.getByRole('textbox', { name: 'Greutatea unui disc', exact: true });
	const value = page.getByTestId('text-field-value');
	expect((await box(field)).height).toBeGreaterThanOrEqual(44);

	await field.press('Enter');
	await expect(value).toHaveText('enter');
	await field.fill('5');
	await field.press('Enter');
	await expect(value).toHaveText('enter, commit 5, enter');
	await field.press('Tab');
	await expect(value).toHaveText('enter, commit 5, enter');
	await field.fill('7');
	await field.press('Tab');
	await expect(value).toHaveText('enter, commit 5, enter, commit 7');

	const wrong = page.getByRole('textbox', { name: 'Greutatea unui disc, greșită' });
	await expect(wrong).toHaveAttribute('aria-invalid', 'true');
	await expect(wrong).toHaveAccessibleDescription('Scrie o greutate între 0,1 și 50 kg.');
	await expect(field).not.toHaveAttribute('aria-invalid', 'true');
});
