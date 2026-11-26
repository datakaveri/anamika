/**
 * Lets the existing output views read an AO job's result.
 *
 * Those views fetch the result through the middleware from an output URL and a
 * key in IndexedDB. For an AO job the result is fetched with a read-only SAS and
 * opened with the job's own keys, which one loader (AnamikaOutput) holds. It
 * provides it here, and the views ask for it when present, so the previews (per
 * format, nested and FHIR) are the same code in both paths and do nothing new
 * when no provider is above them.
 */
import { createContext, useContext } from "react";

export interface AoOutputSource {
	jobId: string;
	/** Decrypts once and caches: preview and Save share one transfer. Progress is parts, not bytes. */
	load: (onProgress?: (done: number, total: number) => void) => Promise<{ blob: Blob; filename: string; bytes: number }>;
	stats?: { k?: number; rows_out?: number; rows_suppressed?: number; bytes?: number };
}

/** The views only test their output URL for presence; this stands in for it. */
export const AO_OUTPUT_URL = "anamika://output";

export const AoOutputContext = createContext<AoOutputSource | null>(null);
export const useAoOutput = () => useContext(AoOutputContext);
