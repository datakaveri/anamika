// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const convertStringsToNumbers: any = (obj: object) => {
	if (typeof obj === "string") {
		const num = Number(obj);
		return isNaN(num) ? obj : num;
	}

	if (Array.isArray(obj)) {
		return obj.map(convertStringsToNumbers);
	}

	if (typeof obj === "object" && obj !== null) {
		return Object.fromEntries(
			Object.entries(obj).map(([key, value]) => [
				key,
				convertStringsToNumbers(value),
			])
		);
	}

	return obj;
};
