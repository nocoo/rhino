import { useEffect } from "react";

export function useBrowserChrome() {
	useEffect(() => {
		const root = document.documentElement;
		const metas = Array.from(
			document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'),
		);
		if (!metas.length) return;
		const originals = metas.map((meta) => [meta, meta.content] as const);
		const update = () => {
			const color = getComputedStyle(root).backgroundColor;
			for (const meta of metas) meta.content = color;
		};
		const observer = new MutationObserver(update);
		observer.observe(root, { attributes: true, attributeFilter: ["class", "data-workout-tone"] });
		const mobile = window.matchMedia("(max-width: 767px), (hover: none) and (pointer: coarse)");
		mobile.addEventListener("change", update);
		update();
		return () => {
			observer.disconnect();
			mobile.removeEventListener("change", update);
			for (const [meta, original] of originals) meta.content = original;
		};
	}, []);
}

export function useWorkoutChrome(tone: string | null) {
	useEffect(() => {
		const root = document.documentElement;
		if (tone) root.dataset.workoutTone = tone;
		else delete root.dataset.workoutTone;
		return () => {
			delete root.dataset.workoutTone;
		};
	}, [tone]);
}
