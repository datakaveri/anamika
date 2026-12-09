/**
 * Which AO job the wizard's Output step is showing. Session-scoped (a new tab
 * starts from the standalone page's job list instead), and cleared when a
 * standard-path run is submitted so the Output step cannot show a stale AO job.
 */
import type { ApplicationId } from "../bundle/manifest";

const KEY = "spider.anamikaRun";

export interface ActiveRun {
	jobId: string; app: ApplicationId; folder: boolean;
	/** When this browser saw the job reach CREATED / KEY_STORED / PLANNING while submitting it (ISO times), for the Output step's timeline. */
	marks?: Record<string, string>;
}

export const setActiveRun = (r: ActiveRun) => { try { sessionStorage.setItem(KEY, JSON.stringify(r)); } catch { /* private mode: the page then shows the standard output */ } };
export const clearActiveRun = () => { try { sessionStorage.removeItem(KEY); } catch { /* nothing to clear */ } };
export function getActiveRun(): ActiveRun | null {
	try {
		const r = JSON.parse(sessionStorage.getItem(KEY) || "null");
		return r && typeof r.jobId === "string" && typeof r.app === "string" ? r : null;
	} catch { return null; }
}
