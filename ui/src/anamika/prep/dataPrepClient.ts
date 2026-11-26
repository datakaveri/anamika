import PrepWorker from "./dataPrepWorker.ts?worker";
import type { PrepResponse } from "./dataPrepWorker";
import type { PrepInput, PrepPlan } from "./bundlePrep";
import type { PickedFile } from "./prepareInputs";
import type { PrepRequest } from "./dataPrepWorker";
import type { WizardInputSpec } from "./wizardInput";

/** Plan a bundle in a worker. Resolves with the prepared input (blob handles, not bytes) and its plan. */
export function planInWorker(
	files: PickedFile[],
	opts: { folder?: boolean; onProgress?: (parts: number) => void } = {}
) {
	return run({ type: "plan", files, folder: opts.folder }, opts.onProgress);
}

/** The same for what the wizard picked (already classified by the Data step). */
export function planWizardInWorker(spec: WizardInputSpec, onProgress?: (parts: number) => void) {
	return run({ type: "plan-wizard", spec }, onProgress);
}

function run(req: PrepRequest, onProgress?: (parts: number) => void): Promise<{ input: PrepInput; plan: PrepPlan }> {
	const worker = new PrepWorker();
	return new Promise((resolve, reject) => {
		worker.onmessage = (e: MessageEvent<PrepResponse>) => {
			const m = e.data;
			if (m.type === "progress") onProgress?.(m.parts);
			else {
				worker.terminate();
				if (m.type === "planned") resolve({ input: m.input, plan: m.plan });
				else reject(new Error(m.error));
			}
		};
		worker.onerror = (ev) => {
			worker.terminate();
			reject(new Error(`Data preparation failed to start: ${ev.message || "worker error"}`));
		};
		worker.postMessage(req);
	});
}
