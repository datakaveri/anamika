import { describe, it, expect } from "bun:test";
import { crc32, uniqueNames, zipStore } from "./zipStore";

const bytes = (s: string) => new TextEncoder().encode(s);

describe("crc32", () => {
	it("matches the standard check value", () => {
		expect(crc32(bytes("123456789"))).toBe(0xcbf43926);
	});
});

describe("uniqueNames", () => {
	it("numbers repeats, case-insensitively, keeping the extension", () => {
		expect(uniqueNames(["a_redacted.pdf", "A_redacted.pdf", "a_redacted.pdf", "b.txt"])).toEqual([
			"a_redacted.pdf",
			"A_redacted (2).pdf",
			"a_redacted (3).pdf",
			"b.txt",
		]);
	});
});

describe("zipStore", () => {
	it("writes a readable stored archive with UTF-8 names", async () => {
		const blob = zipStore([
			{ name: "पत्र_redacted.txt", data: bytes("hello") },
			{ name: "pii.csv", data: bytes("a,b\n1,2\n") },
		]);
		const buf = new Uint8Array(await blob.arrayBuffer());
		const v = new DataView(buf.buffer);

		// End of central directory: two entries, directory right after the data.
		const eocd = buf.length - 22;
		expect(v.getUint32(eocd, true)).toBe(0x06054b50);
		expect(v.getUint16(eocd + 10, true)).toBe(2);
		const cdOffset = v.getUint32(eocd + 16, true);

		// Walk the central directory and read each entry back through its local header.
		const out: Record<string, string> = {};
		let p = cdOffset;
		for (let i = 0; i < 2; i++) {
			expect(v.getUint32(p, true)).toBe(0x02014b50);
			const size = v.getUint32(p + 20, true);
			const nameLen = v.getUint16(p + 28, true);
			const local = v.getUint32(p + 42, true);
			const name = new TextDecoder().decode(buf.slice(p + 46, p + 46 + nameLen));
			expect(v.getUint32(local, true)).toBe(0x04034b50);
			const data = buf.slice(local + 30 + nameLen, local + 30 + nameLen + size);
			expect(crc32(data)).toBe(v.getUint32(p + 16, true));
			out[name] = new TextDecoder().decode(data);
			p += 46 + nameLen;
		}
		expect(out).toEqual({ "पत्र_redacted.txt": "hello", "pii.csv": "a,b\n1,2\n" });
	});
});
