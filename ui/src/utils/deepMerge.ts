// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function deepMerge(target:any, source:any) {
	for (const key in source) {
		if (source[key] instanceof Object && key in target) {
			Object.assign(source[key], deepMerge(target[key], source[key]));
		}
	}
	return { ...target, ...source };
}
