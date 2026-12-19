import { createRequire } from "node:module";

type JsdomWindow = typeof globalThis.window & {
	matchMedia?: typeof globalThis.matchMedia;
	HTMLMetaElement: unknown;
	HTMLInputElement: unknown;
	HTMLButtonElement: unknown;
	SVGElement: unknown;
	HTMLElement: unknown;
	Element: unknown;
	Node: unknown;
	Text: unknown;
	DocumentFragment: unknown;
	Event: unknown;
	CustomEvent: unknown;
	PopStateEvent: unknown;
	MouseEvent: unknown;
	KeyboardEvent: unknown;
	MutationObserver: unknown;
};

const require = createRequire(import.meta.url);
const { JSDOM } = require("jsdom") as {
	JSDOM: new (html: string, options: { url: string }) => { window: JsdomWindow };
};

const dom = new JSDOM("<!doctype html><html><head></head><body></body></html>", {
	url: "http://localhost/",
});
const { window } = dom;

Object.defineProperty(window.document, "visibilityState", {
	value: "visible",
	configurable: true,
});

const globals: Record<string, unknown> = {
	window,
	document: window.document,
	navigator: window.navigator,
	location: window.location,
	history: window.history,
	HTMLElement: window.HTMLElement,
	HTMLMetaElement: window.HTMLMetaElement,
	HTMLInputElement: window.HTMLInputElement,
	HTMLButtonElement: window.HTMLButtonElement,
	SVGElement: window.SVGElement,
	Element: window.Element,
	Node: window.Node,
	Text: window.Text,
	DocumentFragment: window.DocumentFragment,
	Event: window.Event,
	CustomEvent: window.CustomEvent,
	PopStateEvent: window.PopStateEvent,
	MouseEvent: window.MouseEvent,
	KeyboardEvent: window.KeyboardEvent,
	MutationObserver: window.MutationObserver,
	getComputedStyle: window.getComputedStyle.bind(window),
	requestAnimationFrame: (callback: FrameRequestCallback) =>
		setTimeout(() => callback(performance.now()), 0),
	cancelAnimationFrame: (id: number) => clearTimeout(id),
	IS_REACT_ACT_ENVIRONMENT: true,
};

for (const [key, value] of Object.entries(globals)) {
	Object.defineProperty(globalThis, key, {
		value,
		configurable: true,
		writable: true,
	});
}

// Bun keeps Node globalThis separate from jsdom's window, so forward
// vi.stubGlobal("matchMedia", ...) calls to window.matchMedia.
const originalMatchMedia = window.matchMedia?.bind(window);
Object.defineProperty(window, "matchMedia", {
	configurable: true,
	get: () => {
		const globalFn = (globalThis as { matchMedia?: typeof window.matchMedia }).matchMedia;
		return globalFn ?? originalMatchMedia;
	},
	set: (value: typeof window.matchMedia) => {
		Object.defineProperty(globalThis, "matchMedia", {
			value,
			configurable: true,
			writable: true,
		});
	},
});
