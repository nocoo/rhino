import { expect, type Page, test } from "@playwright/test";

import { addDays, localDateInTimeZone } from "../../src/domain/dates";
import { sessionTarget, uuid } from "../helpers/fixtures";
import { assertMarker, type TestRun } from "../helpers/isolation";

test.beforeEach(async () => {
	const state = process.env.RHINO_TEST_STATE,
		id = process.env.RHINO_TEST_RUN_ID,
		config = process.env.RHINO_TEST_CONFIG;
	if (!state || !id || !config) throw new Error("L3 requires the isolated runner");
	await assertMarker({ state, id, config, env: process.env } satisfies TestRun);
});
async function openCalendar(page: Page) {
	const menu = page.getByRole("button", { name: "打开导航", exact: true });
	if (await menu.isVisible()) await menu.click();
	await page.getByRole("button", { name: "训练日历", exact: true }).click();
	await expect(page.getByRole("region", { name: "训练月历" })).toBeVisible();
}
test("calendar reads older months and preserves selection after record review", async ({
	page,
}, info) => {
	await page.goto("/");
	const today = localDateInTimeZone(new Date(), "Asia/Shanghai");
	const date = addDays(today, -450);
	const response = await page.request.put(`/api/sessions/${uuid()}`, {
		headers: { Origin: new URL(page.url()).origin },
		data: {
			expectedVersion: 0,
			mutationId: uuid(),
			sourcePlanRevision: null,
			localDate: date,
			timezone: "Asia/Shanghai",
			status: "draft",
			target: sessionTarget(),
			actual: null,
		},
	});
	expect(response.ok()).toBe(true);
	await openCalendar(page);
	await page.getByLabel("日历月份", { exact: true }).fill(date.slice(0, 7));
	await page.getByRole("button", { name: new RegExp(`^${date}`) }).click();
	await page.getByRole("button", { name: "修改训练记录", exact: true }).first().click();
	await expect(page.locator(".workout-topbar")).toContainText(date);
	await page.getByRole("button", { name: "离开", exact: true }).click();
	await expect(page.getByRole("button", { name: new RegExp(`^${date}`) })).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	await page.getByRole("button", { name: "下个月", exact: true }).click();
	await page.getByRole("button", { name: "上个月", exact: true }).click();
	await page.screenshot({ path: info.outputPath("calendar-history.png") });
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	const minWidth = await page
		.locator(".calendar-day")
		.first()
		.evaluate((el) => el.getBoundingClientRect().width);
	expect(minWidth).toBeGreaterThanOrEqual(40);
});

test("installed metadata uses approved icons and preserves online-only data access", async ({
	page,
}) => {
	await page.goto("/");
	await page.locator(".page-body").waitFor();
	await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
		"content",
		/viewport-fit=cover/,
	);
	await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute(
		"content",
		"yes",
	);
	await expect(page.locator('meta[name="apple-mobile-web-app-status-bar-style"]')).toHaveCount(0);
	const manifestPath = await page.locator('link[rel="manifest"]').getAttribute("href");
	expect(manifestPath).toBe("/manifest.webmanifest");
	const manifest = await (await page.request.get(manifestPath ?? "")).json();
	expect(manifest).toMatchObject({
		id: "/",
		scope: "/",
		start_url: "/",
		display: "standalone",
		short_name: "Rhino",
	});
	for (const icon of manifest.icons) {
		const response = await page.request.get(icon.src);
		expect(response.ok()).toBe(true);
		expect(response.headers()["content-type"]).toContain("image/png");
		const dimensions = await page.evaluate(async (path) => {
			const image = new Image();
			image.src = path;
			await image.decode();
			return `${image.naturalWidth}x${image.naturalHeight}`;
		}, icon.src);
		expect(dimensions).toBe(icon.sizes);
	}
	const themeMetas = page.locator('meta[name="theme-color"]');
	await expect(themeMetas).toHaveCount(2);
	const color = await themeMetas.first().getAttribute("content");
	await page.getByRole("button", { name: "切换主题", exact: true }).click();
	await expect(themeMetas.first()).not.toHaveAttribute("content", color ?? "");
	await expect(themeMetas.nth(1)).not.toHaveAttribute("content", color ?? "");
	expect(
		await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length),
	).toBe(0);
	expect(await page.evaluate(async () => (await caches.keys()).length)).toBe(0);
});
