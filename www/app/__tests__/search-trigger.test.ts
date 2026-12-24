import { runInNewContext } from "node:vm";
import { renderToString } from "preact-render-to-string";
import { expect, it, vi } from "vitest";
import RootLayout from "../shared/layouts/_layout.tsx";

it("opens the lazy search island from the rendered header and the keyboard shortcut", async () => {
	const html = renderToString(
		await RootLayout({
			children: null,
			data: {},
			route: { path: "/", params: {}, query: new URLSearchParams() },
		}),
	);
	const button = html.match(/<button[^>]*aria-label="Search documentation"[^>]*>/)?.[0];
	expect(button).toContain("data-search-trigger");

	const script = [...html.matchAll(/<script>(.*?)<\/script>/gs)].find(([, body]) =>
		body.includes("avalon:open-search"),
	)?.[1];
	expect(script).toBeDefined();

	const listeners = new Map<string, (event: unknown) => void>();
	const document = {
		documentElement: { dataset: {} },
		addEventListener: listeners.set.bind(listeners),
		dispatchEvent: vi.fn(),
	};
	class Element {
		constructor(private insideButton: boolean) {}
		closest(selector: string) {
			return this.insideButton && selector === "[data-search-trigger]" ? button : null;
		}
	}
	runInNewContext(script ?? "", { document, Element, CustomEvent });

	listeners.get("click")?.({ target: new Element(false) });
	expect(document.dispatchEvent).not.toHaveBeenCalled();
	listeners.get("click")?.({ target: new Element(true) });
	expect(document.documentElement.dataset).toMatchObject({ avalonOpenSearchPending: "1" });
	expect(document.dispatchEvent).toHaveBeenCalledExactlyOnceWith(
		expect.objectContaining({ type: "avalon:open-search" }),
	);

	const preventDefault = vi.fn();
	listeners.get("keydown")?.({ key: "k", metaKey: true, preventDefault });
	expect(preventDefault).toHaveBeenCalledOnce();
	expect(document.dispatchEvent).toHaveBeenCalledTimes(2);
});
