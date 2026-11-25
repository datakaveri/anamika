/**
 * Put files into one .zip, in the browser, with no library.
 *
 * Entries are stored, not compressed: what goes in here is redacted PDFs (JPEG
 * pages), Word files (already deflated) and small text/CSV, so deflate would buy
 * almost nothing. Names are UTF-8 (flag bit 11) so Hindi file names survive.
 * No ZIP64: the archive must stay under 4 GiB, far above what the OCR page makes.
 */

export interface ZipEntry {
	name: string;
	data: Uint8Array;
}

const CRC_TABLE = (() => {
	const t = new Uint32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		t[n] = c >>> 0;
	}
	return t;
})();

export function crc32(data: Uint8Array): number {
	let c = 0xffffffff;
	for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

/** "a.pdf", "a.pdf" -> "a.pdf", "a (2).pdf": two inputs can share a stem (a.pdf, a.png). */
export function uniqueNames(names: string[]): string[] {
	const seen = new Set<string>();
	return names.map((name) => {
		let out = name;
		const dot = name.lastIndexOf(".");
		const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
		for (let i = 2; seen.has(out.toLowerCase()); i++) out = `${base} (${i})${ext}`;
		seen.add(out.toLowerCase());
		return out;
	});
}

function dosDateTime(d: Date): { time: number; date: number } {
	return {
		time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
		date: (Math.max(d.getFullYear() - 1980, 0) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
	};
}

export function zipStore(entries: ZipEntry[], when = new Date()): Blob {
	const enc = new TextEncoder();
	const { time, date } = dosDateTime(when);
	const names = uniqueNames(entries.map((e) => e.name));
	const parts: BlobPart[] = [];
	const central: Uint8Array[] = [];
	let offset = 0;

	entries.forEach((e, i) => {
		const name = enc.encode(names[i]);
		const crc = crc32(e.data);
		const size = e.data.length;

		const local = new Uint8Array(30 + name.length);
		const lv = new DataView(local.buffer);
		lv.setUint32(0, 0x04034b50, true);
		lv.setUint16(4, 20, true); // version needed
		lv.setUint16(6, 0x0800, true); // UTF-8 names
		lv.setUint16(8, 0, true); // stored
		lv.setUint16(10, time, true);
		lv.setUint16(12, date, true);
		lv.setUint32(14, crc, true);
		lv.setUint32(18, size, true);
		lv.setUint32(22, size, true);
		lv.setUint16(26, name.length, true);
		lv.setUint16(28, 0, true);
		local.set(name, 30);

		const cd = new Uint8Array(46 + name.length);
		const cv = new DataView(cd.buffer);
		cv.setUint32(0, 0x02014b50, true);
		cv.setUint16(4, 20, true); // version made by
		cv.setUint16(6, 20, true); // version needed
		cv.setUint16(8, 0x0800, true);
		cv.setUint16(10, 0, true);
		cv.setUint16(12, time, true);
		cv.setUint16(14, date, true);
		cv.setUint32(16, crc, true);
		cv.setUint32(20, size, true);
		cv.setUint32(24, size, true);
		cv.setUint16(28, name.length, true);
		// extra, comment, disk start, internal and external attributes: all 0
		cv.setUint32(42, offset, true);
		cd.set(name, 46);

		parts.push(local, e.data);
		central.push(cd);
		offset += local.length + size;
		if (offset > 0xffffffff) throw new Error("Download is too large for one zip (over 4 GB)");
	});

	const cdSize = central.reduce((n, c) => n + c.length, 0);
	const end = new Uint8Array(22);
	const ev = new DataView(end.buffer);
	ev.setUint32(0, 0x06054b50, true);
	ev.setUint16(8, entries.length, true);
	ev.setUint16(10, entries.length, true);
	ev.setUint32(12, cdSize, true);
	ev.setUint32(16, offset, true);

	return new Blob([...parts, ...central, end], { type: "application/zip" });
}
