import { describe, it, expect } from "bun:test";
import { buildTarBundle, collectFolder, FolderSelectionError } from "./folderBundle";

const ALL = ["csv", "json", "excel", "dicom", "image"] as const;

const pick = (relativePath: string, content: BlobPart = "a,b\n1,2\n", lastModified = 1_700_000_000_000) => ({
	relativePath,
	file: new File([content], relativePath.split("/").pop()!, { lastModified }),
});

/** A minimal Part 10 file: 128-byte preamble, then "DICM". */
const dicomBytes = () => {
	const bytes = new Uint8Array(200);
	bytes.set([0x44, 0x49, 0x43, 0x4d], 128);
	return bytes;
};

/** Walks a tar back into {name, size, body}, honouring pax path records. */
async function readTar(file: File) {
	const bytes = new Uint8Array(await file.arrayBuffer());
	const text = (from: number, len: number) =>
		new TextDecoder().decode(bytes.subarray(from, from + len)).replace(/\0.*$/s, "");
	const out: { name: string; size: number; body: string; checksumOk: boolean }[] = [];
	let offset = 0;
	let paxPath: string | null = null;
	while (offset < bytes.length) {
		const block = bytes.subarray(offset, offset + 512);
		if (block.every((b) => b === 0)) break;
		const size = parseInt(text(offset + 124, 12), 8);
		const type = String.fromCharCode(block[156]);
		let sum = 0;
		for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 0x20 : block[i];
		const checksumOk = parseInt(text(offset + 148, 8), 8) === sum;
		const body = new TextDecoder().decode(bytes.subarray(offset + 512, offset + 512 + size));
		if (type === "x") {
			paxPath = /\d+ path=(.*)\n/.exec(body)?.[1] ?? null;
		} else {
			out.push({ name: paxPath ?? text(offset, 100), size, body, checksumOk });
			paxPath = null;
		}
		offset += 512 + Math.ceil(size / 512) * 512;
	}
	return { entries: out, endOffset: offset, length: bytes.length };
}

describe("collectFolder", () => {
	it("strips the folder's own name and sorts by path", async () => {
		const sel = await collectFolder([pick("scans/b.csv"), pick("scans/sub/a.csv"), pick("scans/a.csv")], [...ALL]);
		expect(sel.folderName).toBe("scans");
		expect(sel.format).toBe("csv");
		expect(sel.entries.map((e) => e.path)).toEqual(["a.csv", "b.csv", "sub/a.csv"]);
	});

	it("drops OS litter silently and reports unsupported or empty files as skipped", async () => {
		const sel = await collectFolder(
			[pick("d/.DS_Store"), pick("d/.git/HEAD"), pick("d/Thumbs.db"), pick("d/notes.txt"), pick("d/empty.csv", ""), pick("d/x.csv")],
			[...ALL]
		);
		expect(sel.entries.map((e) => e.path)).toEqual(["x.csv"]);
		expect(sel.skipped).toEqual(["empty.csv", "notes.txt"]);
	});

	it("recognises extension-less DICOM by its preamble", async () => {
		const sel = await collectFolder([pick("s/IM0001", dicomBytes()), pick("s/1.2.840.113619.2.1", dicomBytes())], [...ALL]);
		expect(sel.format).toBe("dicom");
		expect(sel.entries).toHaveLength(2);
	});

	it("refuses a folder that mixes types", async () => {
		await expect(collectFolder([pick("m/a.csv"), pick("m/b.csv"), pick("m/c.json", "[]")], [...ALL])).rejects.toThrow(
			/mixes file types \(2 CSV, 1 JSON\)/
		);
	});

	it("refuses a folder with nothing usable", async () => {
		await expect(collectFolder([pick("m/readme.md")], [...ALL])).rejects.toBeInstanceOf(FolderSelectionError);
	});
});

describe("buildTarBundle", () => {
	it("archives every entry with valid headers and a proper end marker", async () => {
		const sel = await collectFolder([pick("f/one.csv", "hello"), pick("f/two.csv", "x".repeat(700))], [...ALL]);
		const tar = buildTarBundle(sel);
		const { entries, endOffset, length } = await readTar(tar);

		expect(tar.name).toBe("f.tar");
		expect(length % 512).toBe(0);
		expect(length - endOffset).toBe(1024);
		expect(entries.map(({ name, size, body }) => ({ name, size, body }))).toEqual([
			{ name: "one.csv", size: 5, body: "hello" },
			{ name: "two.csv", size: 700, body: "x".repeat(700) },
		]);
		expect(entries.every((e) => e.checksumOk)).toBe(true);
	});

	it("carries long and non-ASCII paths in a pax header", async () => {
		const long = `f/${"deep/".repeat(30)}file.csv`;
		const sel = await collectFolder([pick(long), pick("f/रोगी.csv")], [...ALL]);
		const { entries } = await readTar(buildTarBundle(sel));
		expect(entries.map((e) => e.name).sort()).toEqual([long.slice(2), "रोगी.csv"].sort());
	});

	it("is byte-identical when the same folder is picked again — resume depends on it", async () => {
		const files = () => [pick("r/b.csv", "2", 1_700_000_500_000), pick("r/a.csv", "1", 1_700_000_900_000)];
		const first = buildTarBundle(await collectFolder(files(), [...ALL]));
		const second = buildTarBundle(await collectFolder(files().reverse(), [...ALL]));
		expect(first.size).toBe(second.size);
		expect(first.lastModified).toBe(1_700_000_900_000);
		expect(second.lastModified).toBe(first.lastModified);
		expect(new Uint8Array(await first.arrayBuffer())).toEqual(new Uint8Array(await second.arrayBuffer()));
	});
});
