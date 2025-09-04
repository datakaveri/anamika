/**
 * Get deduplicated options by removing already selected options
 * @param baseOptions - Array of base options
 * @param selectedOptions - Array of already selected options
 * @returns Array of deduplicated options
 */
export const getDeduplicatedOptions = (
	baseOptions: string[],
	selectedOptions: string[],
): string[] => {
	const dedupedSet = new Set<string>();

	// Add each option that is not already selected
	baseOptions.forEach((option) => {
		if (!selectedOptions.includes(option)) {
			dedupedSet.add(option);
		}
	});

	return Array.from(dedupedSet);
};
