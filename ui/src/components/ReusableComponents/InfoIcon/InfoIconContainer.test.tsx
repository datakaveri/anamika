// @ts-nocheck
import { render, cleanup } from "@testing-library/react";
import InfoIconContainer from "./InfoIconContainer";
import { it, expect, describe, afterEach } from "bun:test";

describe("InfoIconContainer Component", () => {
	afterEach(() => {
		cleanup();
	});

	it("renders children and info icon", () => {
		const { container } = render(
			<InfoIconContainer tooltipText="Test tooltip">
				<div>Test Child Content</div>
			</InfoIconContainer>
		);
		expect(container.textContent.includes("Test Child Content")).toBeTruthy();
		const infoIcon = container.querySelector('[data-testid="InfoIcon"]');
		expect(infoIcon).toBeTruthy();
	});

	it("applies correct CSS class", () => {
		const { container } = render(
			<InfoIconContainer tooltipText="Test tooltip">
				<span>Content</span>
			</InfoIconContainer>
		);
		const infoContainer = container.querySelector(".infoIconContainer");
		expect(infoContainer).toBeTruthy();
	});

	it("renders tooltip with IconButton", () => {
		const tooltipText = "This is a helpful tooltip";
		const { container } = render(
			<InfoIconContainer tooltipText={tooltipText}>
				<span>Content</span>
			</InfoIconContainer>
		);
		const iconButton = container.querySelector('.MuiIconButton-root');
		expect(iconButton).toBeTruthy();
	});
});