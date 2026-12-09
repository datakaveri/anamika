export const formatTimestamp = (timestamp: number | null): string => {
	if (!timestamp) return 'N/A';
	return new Date(timestamp * 1000).toLocaleString();
};