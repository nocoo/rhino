import { afterEach, expect, it, vi } from "bun:test";

import { act, cleanup, renderHook, waitFor } from "@testing-library/react";

import { useBrowserChrome, useWorkoutChrome } from "../../../src/hooks/use-browser-chrome";

afterEach(() => {
	cleanup();
	document.head.innerHTML = "";
	vi.unstubAllGlobals();
});
it("syncs resolved chrome on theme, workout and viewport changes and cleans up", async () => {
	document.head.innerHTML =
		'<meta name="theme-color" media="(prefers-color-scheme: light)" content="#f2f2f2">' +
		'<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#131313">';
	const remove = vi.fn();
	let change!: () => void;
	vi.stubGlobal("matchMedia", () => ({
		addEventListener: (_: string, callback: () => void) => {
			change = callback;
		},
		removeEventListener: remove,
	}));
	let color = "rgb(20, 30, 40)";
	vi.stubGlobal("getComputedStyle", () => ({ backgroundColor: color }));
	const hook = renderHook(
		({ tone }) => {
			useBrowserChrome();
			useWorkoutChrome(tone);
		},
		{ initialProps: { tone: "strength" as string | null } },
	);
	const metas = Array.from(document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'));
	expect(metas.map((meta) => meta.content)).toEqual([color, color]);
	expect(document.documentElement.dataset.workoutTone).toBe("strength");
	color = "rgb(25, 94, 69)";
	hook.rerender({ tone: "rest" });
	await waitFor(() => expect(metas.map((meta) => meta.content)).toEqual([color, color]));
	color = "rgb(242, 242, 242)";
	act(() => change());
	expect(metas.map((meta) => meta.content)).toEqual([color, color]);
	hook.rerender({ tone: null });
	expect(document.documentElement.dataset.workoutTone).toBeUndefined();
	hook.unmount();
	expect(metas.map((meta) => meta.content)).toEqual(["#f2f2f2", "#131313"]);
	expect(remove).toHaveBeenCalledWith("change", change);
});
it("does not require optional metadata", () => {
	const hook = renderHook(useBrowserChrome);
	hook.unmount();
});
