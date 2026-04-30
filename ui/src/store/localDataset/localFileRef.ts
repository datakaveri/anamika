// Module-level ref to hold the uploaded File object across components.
// File is non-serializable so it cannot live in Redux.
export const localFileRef: { file: File | null } = { file: null };
