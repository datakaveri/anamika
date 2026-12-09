// @ts-nocheck
import { render, cleanup } from "@testing-library/react";
import { CustomTabPanel } from "./CustomTabPanel";
import { it, expect, describe, afterEach } from "bun:test";

describe("CustomTabPanel Component", () => {
	afterEach(() => {
		cleanup();
	});

	it("renders children when value matches index", () => {
		const { container } = render(
			<CustomTabPanel value={0} index={0}>
				<div>Test Content</div>
			</CustomTabPanel>
		);
		expect(container.textContent.includes("Test Content")).toBeTruthy();
		const tabpanel = container.querySelector('[role="tabpanel"]');
		expect(tabpanel).toBeTruthy();
		expect(tabpanel.hasAttribute("hidden")).toBeFalsy();
	});

	it("hides children when value does not match index", () => {
		const { container } = render(
			<CustomTabPanel value={1} index={0}>
				<div>Hidden Content</div>
			</CustomTabPanel>
		);
		const tabpanel = container.querySelector('[role="tabpanel"]');
		expect(tabpanel).toBeTruthy();
		expect(tabpanel.hasAttribute("hidden")).toBeTruthy();
	});

	it("sets correct aria attributes", () => {
		const { container } = render(
			<CustomTabPanel value={2} index={2}>
				<div>Aria Content</div>
			</CustomTabPanel>
		);
		const tabpanel = container.querySelector('[role="tabpanel"]');
		expect(tabpanel.getAttribute("id")).toBe("simple-tabpanel-2");
		expect(tabpanel.getAttribute("aria-labelledby")).toBe("simple-tab-2");
	});
});