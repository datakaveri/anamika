export function formatFileSize(bytes: number): string {
	return `${(bytes / 1024).toFixed(2)} KB`;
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

