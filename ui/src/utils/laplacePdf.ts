/**
 * Laplace probability density function: (1/(2*b)) * exp(-|x - mu| / b)
 */
export function laplacePdf(x: number, mu: number, b: number): number {
	const bSafe = Math.max(1e-12, b);
	return Math.exp(-Math.abs(x - mu) / bSafe) / (2 * bSafe);
}

/**
 * Compute live noisy mean for Laplace visualization.
 * b0 = sensitivity/epsilon0, z0 = (dpMean - trueMean)/b0, liveNoisy = trueMean + z0*b
 * b = sensitivity/epsilon (current epsilon from Redux)
 */
export function computeLiveNoisy(
	trueMean: number,
	dpMean: number,
	sensitivity: number,
	epsilon0: number,
	epsilon: number
): number {
	const b0 = Math.max(1e-12, sensitivity / Math.max(1e-6, epsilon0));
	const z0 = (dpMean - trueMean) / b0;
	const b = Math.max(1e-12, sensitivity / Math.max(1e-6, epsilon));
	return trueMean + z0 * b;
}
