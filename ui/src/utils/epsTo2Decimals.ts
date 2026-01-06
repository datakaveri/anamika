export function formatEpsilon(epsilonValue: number): string {
	if (epsilonValue < 0.1) return epsilonValue.toFixed(2);
	return epsilonValue.toFixed(1);
}
