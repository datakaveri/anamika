export function formatFileSize(bytes: number): string {
	// Scales with magnitude. Fixed KB was fine when this only showed config files,
	// but direct upload deals in hundreds of MB — a 100 MB limit rendered as
	// "102400.00 KB", and the progress bar reported throughput the same way.
	if (!Number.isFinite(bytes) || bytes < 0) return "—";
	if (bytes < 1024) return `${Math.round(bytes)} B`;
	const units = ["KB", "MB", "GB", "TB"];
	let value = bytes / 1024;
	let unit = 0;
	while (value >= 1024 && unit < units.length - 1) {
		value /= 1024;
		unit++;
	}
	// Round limits read cleanly (100 MB, not 100.00 MB); keep decimals otherwise
	// so small differences stay visible.
	const decimals = value >= 100 || Number.isInteger(value) ? 0 : value >= 10 ? 1 : 2;
	return `${value.toFixed(decimals)} ${units[unit]}`;
}

export function downloadFile(content: string, filename: string, mimeType: string = 'application/json'): void {
	const blob = new Blob([content], { type: mimeType });
	const url = URL.createObjectURL(blob);
	const link = document.createElement('a');
	link.href = url;
	link.download = filename;
	document.body.appendChild(link);
	link.click();
	document.body.removeChild(link);
	URL.revokeObjectURL(url);
}

export function getErrorMessage(error: unknown): string {
	return error instanceof Error ? error.message : 'Unknown error';
}

export function validateArrayBufferNotEmpty(buffer: ArrayBuffer | null | undefined, name: string): void {
	if (!buffer || buffer.byteLength === 0) {
		throw new Error(`${name} ArrayBuffer is empty or invalid`);
	}
}

export function validateArrayBufferNotAllNulls(buffer: ArrayBuffer, name: string): void {
	const view = new Uint8Array(buffer);
	const nonZeroCount = view.filter(b => b !== 0).length;
	if (nonZeroCount === 0 && buffer.byteLength > 0) {
		throw new Error(`${name} ArrayBuffer contains only null bytes (${buffer.byteLength} bytes) - file may not have been loaded correctly`);
	}
}

export function validateFileBuffer(buffer: ArrayBuffer | null | undefined, fileName: string, fileType: string): void {
	validateArrayBufferNotEmpty(buffer, `${fileType} file "${fileName}"`);
	validateArrayBufferNotAllNulls(buffer!, `${fileType} file "${fileName}"`);
}

export function validateUrl(url: string): boolean {
	if (!url.trim()) return false;
	try {
		new URL(url);
		return true;
	} catch {
		return false;
	}
}

