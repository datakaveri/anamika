// @ts-nocheck
import { render, cleanup } from "@testing-library/react";
import ErrorComponent from "./ErrorComponent";
import { it, expect, describe, afterEach } from "bun:test";

describe("ErrorComponent", () => {
	afterEach(() => {
		cleanup();
	});

	it("renders error message and image", () => {
		const testMessage = "Something went wrong";
		const { container } = render(<ErrorComponent message={testMessage} />);
		expect(container.textContent.includes(testMessage)).toBeTruthy();
		const image = container.querySelector('img[alt="Error"]');
		expect(image).toBeTruthy();
		expect(image.getAttribute("src")).toContain("Error.png");
	});

	it("applies correct CSS classes", () => {
		const { container } = render(<ErrorComponent message="Test error" />);
		const errorContainer = container.querySelector(".error-container");
		const errorImage = container.querySelector(".error-image");
		const errorMessage = container.querySelector(".error-message");
		expect(errorContainer).toBeTruthy();
		expect(errorImage).toBeTruthy();
		expect(errorMessage).toBeTruthy();
	});

	it("renders different error messages", () => {
		const customMessage = "Network connection failed";
		const { container } = render(<ErrorComponent message={customMessage} />);
		expect(container.textContent.includes(customMessage)).toBeTruthy();
	});
});