/**
 * Data prep in a Web Worker: parsing, splitting and hashing a large table must
 * not freeze the page, and plaintext stays off the main-thread heap (the same
 * reason the existing upload worker exists).
 *
 * This worker plans; sealing and uploading live in the transfer worker, which
 * needs the job id and the upload link that only exist after the plan has been
 * used to create the job.
 */
import { planBundle, type PrepInput, type PrepPlan } from "./bundlePrep";
import { prepareInputs, type PickedFile } from "./prepareInputs";

export type PrepRequest = { type: "plan"; files: PickedFile[]; folder?: boolean };
export type PrepResponse =
	| { type: "progress"; parts: number }
	| { type: "planned"; input: PrepInput; plan: PrepPlan }
	| { type: "error"; error: string };

self.onmessage = async (e: MessageEvent<PrepRequest>) => {
	if (e.data.type !== "plan") return;
	try {
		const input = await prepareInputs(e.data.files, { folder: e.data.folder });
		const plan = await planBundle(input, (parts) =>
			(self as unknown as Worker).postMessage({ type: "progress", parts } satisfies PrepResponse)
		);
		(self as unknown as Worker).postMessage({ type: "planned", input, plan } satisfies PrepResponse);
	} catch (err) {
		(self as unknown as Worker).postMessage({
			type: "error",
			error: err instanceof Error ? err.message : String(err),
		} satisfies PrepResponse);
	}
};
