import { expect, type Locator } from '@playwright/test'
import { test } from './support/isolated-test'
import { type SharedWebShellFixture, startSharedWebShellFixture } from './support/shared-web-shell-fixture'

const PAGE = '/e2e/fixtures/notification-rows.html'
let fixture: SharedWebShellFixture

test.describe.configure({ mode: 'default' })
test.beforeAll(async () => {
	fixture = await startSharedWebShellFixture({ pages: [PAGE] })
})
test.afterAll(async () => {
	await fixture?.close()
})

const ROW = '.tds-notification'

async function measure(rows: Locator) {
	return rows.evaluateAll((nodes) =>
		nodes.map((node) => ({
			says: (node.textContent ?? '').slice(0, 24),
			height: Math.round(node.getBoundingClientRect().height),
			shared: node.matches('.tds-notification') || node.querySelector('.tds-notification') !== null,
			icon: node.querySelector('[data-notification-category] svg') !== null,
		})),
	)
}

const SURFACES = [
	{ name: 'the header list', query: 'surface=menu', width: 1280, height: 1000, rows: 10 },
	{ name: 'the phone sheet', query: 'surface=sheet', width: 390, height: 1000, rows: 10 },
	{ name: 'the Home widget', query: 'surface=home', width: 1280, height: 800, rows: 5 },
	{ name: 'the Home widget, the rest', query: 'surface=home&from=5', width: 1280, height: 800, rows: 5 },
] as const

for (const surface of SURFACES) {
	// @covers design-system: One notification row
	test(`every notification in ${surface.name} is one shared row of one size with a category icon`, async ({ page }, info) => {
		await page.setViewportSize({ width: surface.width, height: surface.height })
		await page.goto(`${fixture.origin}${PAGE}?${surface.query}`)
		if (surface.query === 'surface=menu') await page.getByRole('button', { name: /^Notifications/ }).click()
		const rows = page.locator(ROW)
		await expect(rows).toHaveCount(surface.rows)
		const measured = await measure(rows)
		await info.attach('rows', { body: JSON.stringify(measured, null, 2), contentType: 'application/json' })
		expect.soft(new Set(measured.map((row) => row.height)).size, `heights: ${measured.map((row) => `${row.says}=${row.height}`).join(' | ')}`).toBe(1)
		expect.soft(measured.filter((row) => !row.shared).map((row) => row.says), 'rows not drawn by the shared component').toEqual([])
		expect.soft(measured.filter((row) => !row.icon).map((row) => row.says), 'rows with no category icon').toEqual([])
	})
}

const BOTH = [
	{ name: 'the header list', query: 'surface=menu&set=categories', width: 1280, touch: false, height: 52 },
	{ name: 'the phone sheet', query: 'surface=sheet&set=categories', width: 390, touch: true, height: 60 },
] as const

for (const surface of BOTH) {
	test.describe(`every category in ${surface.name}`, () => {
		test.use({ viewport: { width: surface.width, height: 1000 }, hasTouch: surface.touch, isMobile: surface.touch })

		// @covers design-system: One notification row
		// @covers design-system: Notification categories
		test('is the pointer\'s height, with an icon that is its own', async ({ page }, info) => {
			await page.goto(`${fixture.origin}${PAGE}?${surface.query}`)
			if (!surface.touch) await page.getByRole('button', { name: /^Notifications/ }).click()
			const rows = page.locator(ROW)
			await expect(rows).toHaveCount(15)
			expect([...new Set((await measure(rows)).map((row) => row.height))]).toEqual([surface.height])
			const drawn = await rows.evaluateAll((nodes) =>
				nodes.map((node) => [node.getAttribute('data-notification-category'), node.querySelector('.tds-slot svg')?.innerHTML]),
			)
			const icons = new Map(drawn.map(([category, icon]) => [category, icon]))
			expect([...icons.keys()].sort()).toEqual(['agent', 'bot', 'error', 'file', 'info', 'run', 'success', 'terminal', 'update', 'warning'])
			expect(new Set(icons.values()).size).toBe(10)
			for (const scheme of ['dark', 'light'] as const) {
				await page.emulateMedia({ colorScheme: scheme })
				await page.screenshot({ animations: 'disabled', path: info.outputPath(`categories-${surface.width}-${scheme}.png`) })
			}
		})

		// @covers design-system: Reading a cut notification
		test('opens its whole text from More, and Escape closes only the menu', async ({ page }) => {
			await page.goto(`${fixture.origin}${PAGE}?${surface.query}`)
			if (!surface.touch) await page.getByRole('button', { name: /^Notifications/ }).click()
			const rows = page.locator(ROW)
			const long = page.locator('[data-notification-category="bot"]')
			const other = page.locator('[data-notification-category="file"]').first()
			const height = (row: Locator) => row.evaluate((node) => Math.round(node.getBoundingClientRect().height))
			const more = long.getByRole('button', { name: 'More for Terminay' })
			const item = (name: string | RegExp) => page.getByRole('menuitem', { name })

			// A short row with nothing of its own to do has no More.
			await expect(page.locator('[data-notification-category="warning"]').getByRole('button', { name: /^More/ })).toHaveCount(0)

			await more.click()
			await expect(item('Show all text')).toBeVisible()
			await page.keyboard.press('Escape')
			await expect(item('Show all text')).toHaveCount(0)
			await expect(long).toBeVisible()
			await expect(more).toBeFocused()
			// The list starts its rows level with its own heading.
			const left = (at: Locator) => at.evaluate((node) => node.getBoundingClientRect().left + parseFloat(getComputedStyle(node).paddingLeft))
			const heading = page.locator(surface.touch ? '.compact-notifications__title' : '.terminal-activity-menu__section-label')
			expect(Math.abs((await left(heading)) - (await left(long.locator('.tds-slot'))))).toBeLessThanOrEqual(0.6)

			await more.click()
			await item('Show all text').click()
			await expect.poll(() => height(long)).toBeGreaterThan(surface.height)
			expect(await height(other)).toBe(surface.height)
			expect(await long.locator('.tds-notification-detail').evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true)
			await more.click()
			await item('Show less').click()
			await expect.poll(() => height(long)).toBe(surface.height)

			await other.getByRole('button', { name: /^More/ }).click()
			await expect(item(/^Show in (Finder|Explorer|Files)$/)).toBeVisible()
			await expect(item('Open in browser')).toBeVisible()
			await expect(item('Show all text')).toHaveCount(0)
			await page.keyboard.press('Escape')

			// Cut text joins a row's own actions.
			const both = page.locator('[data-notification-category="file"]').last()
			await both.getByRole('button', { name: /^More/ }).click()
			await expect(page.getByRole('menuitem')).toHaveText([/^Show in/, 'Open in browser', 'Show all text'])
			await page.keyboard.press('Escape')

			// A message sent with no title is its own headline, and opens too.
			const untitled = rows.last()
			await untitled.getByRole('button', { name: /^More/ }).click()
			await item('Show all text').click()
			await expect.poll(() => height(untitled)).toBeGreaterThan(surface.height)

			// With no menu open, Escape closes the list.
			await page.keyboard.press('Escape')
			await expect(rows).toHaveCount(0)
		})
	})
}

// @covers design-system: Reading a cut notification
test('a Home row starts on its tile\'s edge, opens and closes its text, and a new message starts cut', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 800 })
	await page.goto(`${fixture.origin}${PAGE}?surface=home`)
	const row = page.locator('[data-notification-category="bot"]')
	const height = () => row.evaluate((node) => Math.round(node.getBoundingClientRect().height))
	const choose = async (name: string) => {
		await row.getByRole('button', { name: /^More/ }).click()
		await page.getByRole('menuitem', { name }).click()
	}
	const edge = await page.locator('.home-widget').evaluate((node) => node.getBoundingClientRect().left + parseFloat(getComputedStyle(node).paddingLeft))
	expect(Math.abs((await row.locator('.tds-slot').evaluate((node) => node.getBoundingClientRect().left)) - edge)).toBeLessThanOrEqual(0.6)

	await choose('Show all text')
	await expect.poll(height).toBeGreaterThan(52)
	await choose('Show less')
	await expect.poll(height).toBe(52)

	await choose('Show all text')
	await expect.poll(height).toBeGreaterThan(52)
	await page.getByRole('button', { name: 'Post again' }).click()
	await expect(row).toContainText('Now #1380 is merged too')
	await expect.poll(height).toBe(52)
})
