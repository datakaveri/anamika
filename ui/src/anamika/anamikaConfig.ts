/**
 * The per-application switch between today's middleware path and the AO path.
 *
 * Default is today's path for every application. The AO path exists in a build
 * only when VITE_ANAMIKA_AO_URL is set, and an application uses it only when it
 * is also listed in VITE_ANAMIKA_APPS, so setting the URL alone changes nothing
 * for existing users. The functions take the values as parameters (defaulting
 * to the build-time env) so the default-off behaviour is testable.
 */
import { ANAMIKA_AO_URL, ANAMIKA_APPS } from "@/environments/environments";
import type { ApplicationId } from "./bundle/manifest";

export const ALL_APPLICATIONS: { id: ApplicationId; label: string }[] = [
	{ id: "kanon", label: "K-anonymisation (SKALD)" },
	{ id: "dp", label: "Differential privacy" },
	{ id: "skald_dicom", label: "DICOM" },
	{ id: "skald_image", label: "Images" },
	{ id: "fhir_bundle", label: "FHIR" },
	{ id: "nested_json", label: "Nested JSON" },
	{ id: "ocr", label: "Document OCR" },
];

/** True when the AO path is present in this build at all (routes, menu entries). */
export const anamikaAvailable = (url: string = ANAMIKA_AO_URL) => url.length > 0;

/** Applications that run on the AO path in this build. Empty unless both env vars are set. */
/**
 * Differential privacy is deferred on the AO path: its budget accounting and
 * outputs are not ready there, so `dp` is never routed through it, even when it
 * is listed in VITE_ANAMIKA_APPS. It always uses today's middleware path.
 */
const DEFERRED_APPS: ApplicationId[] = ["dp"];

export const anamikaApps = (url: string = ANAMIKA_AO_URL, apps: string[] = ANAMIKA_APPS): ApplicationId[] =>
	anamikaAvailable(url) ? ALL_APPLICATIONS.filter((a) => apps.includes(a.id) && !DEFERRED_APPS.includes(a.id)).map((a) => a.id) : [];

export const usesAnamika = (app: string, url?: string, apps?: string[]) =>
	(anamikaApps(url, apps) as string[]).includes(app);

/**
 * Reversal (detokenize) is offered only when "detokenize" is listed in VITE_ANAMIKA_APPS. It is not an
 * application the wizard routes, so it is not in ALL_APPLICATIONS; it is off until it works on the AO path.
 */
export const reversalAvailable = (url: string = ANAMIKA_AO_URL, apps: string[] = ANAMIKA_APPS) =>
	anamikaAvailable(url) && apps.includes("detokenize");

/** OCR runs on the normal GPU pool for now; the UI must not call it confidential. */
export const isConfidentialApp = (app: string) => app !== "ocr";
export const NOT_CONFIDENTIAL_NOTICE =
	"Document OCR is not confidential compute: it runs on a standard GPU pool, outside the confidential virtual machines. Your data is still encrypted in transit and at rest, but it is readable by the service while it is processed.";
