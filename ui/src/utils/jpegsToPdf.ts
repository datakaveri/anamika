/**
 * Put JPEG pages into one PDF, in the browser, with no library.
 *
 * Each JPEG is embedded as-is (DCTDecode), one image per page, so nothing is
 * re-encoded and no text layer is added: the redacted PDF holds only the masked
 * pixels. Page size is A4 on the long side (842 pt) with the image's aspect.
 */

/** Width and height from the JPEG's SOF marker. */
export function jpegSize(b: Uint8Array): { width: number; height: number } {
	if (b[0] !== 0xff || b[1] !== 0xd8) throw new Error("not a JPEG");
	let i = 2;
	while (i + 9 < b.length) {
		if (b[i] !== 0xff) {
			i++;
			continue;
		}
		const marker = b[i + 1];
		const len = (b[i + 2] << 8) | b[i + 3];
		// SOF0..SOF15 except DHT (C4), JPG (C8) and DAC (CC)
		if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
			return { height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] };
		}
		i += 2 + len;
	}
	throw new Error("JPEG size not found");
}

export function jpegsToPdf(pages: Uint8Array[], longSidePt = 842): Blob {
	const enc = new TextEncoder();
	const chunks: Uint8Array[] = [];
	const offsets: number[] = [];
	let pos = 0;
	const push = (c: Uint8Array | string) => {
		const u = typeof c === "string" ? enc.encode(c) : c;
		chunks.push(u);
		pos += u.length;
	};
	const obj = (n: number, body: (string | Uint8Array)[]) => {
		offsets[n] = pos;
		push(`${n} 0 obj\n`);
		body.forEach(push);
		push("\nendobj\n");
	};

	push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
	// 1 catalog, 2 pages, then per page: page, content, image
	const kids = pages.map((_, k) => `${3 + 3 * k} 0 R`).join(" ");
	obj(1, ["<< /Type /Catalog /Pages 2 0 R >>"]);
	obj(2, [`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`]);
	pages.forEach((jpg, k) => {
		const { width, height } = jpegSize(jpg);
		const s = longSidePt / Math.max(width, height);
		const w = +(width * s).toFixed(2);
		const h = +(height * s).toFixed(2);
		const [p, c, im] = [3 + 3 * k, 4 + 3 * k, 5 + 3 * k];
		const draw = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
		obj(p, [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${im} 0 R >> >> /Contents ${c} 0 R >>`]);
		obj(c, [`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`]);
		obj(im, [
			`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`,
			jpg,
			"\nendstream",
		]);
	});
	const n = 3 + 3 * pages.length;
	const xref = pos;
	push(`xref\n0 ${n}\n0000000000 65535 f \n`);
	for (let k = 1; k < n; k++) push(`${String(offsets[k]).padStart(10, "0")} 00000 n \n`);
	push(`trailer\n<< /Size ${n} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
	return new Blob(chunks, { type: "application/pdf" });
}
