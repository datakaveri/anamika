import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { stripReviewNotes } from "./docsReviewNotes";

describe("stripReviewNotes", () => {
	test("removes a multi-line review note and its trailing blank line, keeps other callouts", () => {
		const md = [
			"Intro.",
			"",
			"> **To review:** first line",
			"> - second line",
			"",
			"> **Note:** a reader-facing callout",
			"",
			"Outro.",
		].join("\n");
		expect(stripReviewNotes(md)).toBe(
			["Intro.", "", "> **Note:** a reader-facing callout", "", "Outro."].join("\n"),
		);
	});

	test("removes a note at the end of a file", () => {
		expect(stripReviewNotes("Text.\n\n> **To review, a blocker:** x\n> y")).toBe("Text.\n");
	});

	test("leaves no review text in any shipped guide page", () => {
		const dir = join(import.meta.dir, "../src/pages/Docs/content");
		for (const file of readdirSync(dir).filter((f) => f.endsWith(".md"))) {
			const stripped = stripReviewNotes(readFileSync(join(dir, file), "utf8"));
			expect(stripped).not.toContain("To review");
		}
	});
});
