import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { FormValuesContext } from "@/components/pages";
import { AppDispatch, RootState } from "@/store/store";
import { decrement, incrementByAmount } from "@/store/counter/counterSlice";
import { getFormValues } from "@/store/pipeline/pipelineSlice";
import { clearOutput } from "@/store/output/outputSlice";
import {
	getLocalDatasetFileName, getLocalDatasetFolder, getLocalDatasetFormat, getLocalDatasetName, getLocalDatasetSheets,
} from "@/store/localDataset/localDatasetSlice";
import { localFileRef } from "@/store/localDataset/localFileRef";
import { entriesOfBundle } from "@/utils/folderBundle";
import { makeAoClient } from "../ao/makeAoClient";
import { planWizardInWorker } from "../prep/dataPrepClient";
import { uploadBundle, type BundleUpload } from "../transfer/uploadClient";
import { saveJobSecrets } from "../jobFlow";
import type { UploadRecord } from "../transfer/uploadProgress";
import ResumeUploads from "../ResumeUploads";
import AnamikaRunPanel from "./AnamikaRunPanel";
import { setActiveRun } from "./activeRun";
import { dataTypeFor, protectedColumns, wizardApplication, wizardConfig, wizardNeedsNer, type WizardState } from "./wizardJob";
import type { WizardFormat } from "../prep/wizardInput";
import { folderTableHeaders } from "../prep/tableHeaders";

/**
 * Replaces the middleware attestation + upload steps when the wizard's
 * application is on the AO path. Reads the wizard's state, hands it to the
 * panel, and on success moves to the Output step (two steps on from here in
 * both the standard and the DP flow).
 */
const AnamikaRunStep = () => {
	const dispatch = useDispatch<AppDispatch>();
	const ao = useMemo(makeAoClient, []);
	const values = useContext(FormValuesContext) as any;
	const formValues = useSelector(getFormValues);
	const format = useSelector(getLocalDatasetFormat) as WizardFormat | undefined;
	const datasetName = useSelector(getLocalDatasetName);
	const datasetFileName = useSelector(getLocalDatasetFileName);
	const folder = useSelector(getLocalDatasetFolder);
	const sheets = useSelector(getLocalDatasetSheets);
	const upload = useRef<BundleUpload | null>(null);
	// incrementByAmount SETS the step (it does not add): the Output step is two on from this one,
	// 9 in the standard flow and 10 in the DP flow.
	const step = useSelector((st: RootState) => st.counter.value);

	const state: WizardState = { values, formValues, format, datasetName, datasetFileName };
	const app = wizardApplication(state);
	const { config, configError } = useMemo(() => {
		try { return { config: wizardConfig(app, state), configError: null as string | null }; }
		catch (e) { return { config: null, configError: e instanceof Error ? e.message : String(e) }; }
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [app, values, formValues, datasetName, datasetFileName]);

	// A folder of CSV/Excel files is several tables, but the store holds no headers for it:
	// read them so per-column keys can name their table.
	const [folderTables, setFolderTables] = useState<{ name: string; header: string[] }[]>([]);
	useEffect(() => {
		const entries = folder && (format === "csv" || format === "excel") ? entriesOfBundle(localFileRef.bundle) : [];
		if (!entries.length) return setFolderTables([]);
		let live = true;
		folderTableHeaders(entries).then((t) => live && setFolderTables(t)).catch(() => live && setFolderTables([]));
		return () => { live = false; };
	}, [folder, format]);
	const columns = useMemo(
		() => protectedColumns(config, folderTables.length ? folderTables : sheets?.map((s) => ({ name: s.name, header: Object.keys(s.rows?.[0] ?? {}) })) ?? []),
		[config, sheets, folderTables]
	);
	// The middleware's rule, on the config the VM will read: kanon free text, and
	// DICOM's shared NER (free_text_anonymization tags, pixel_text). The DICOM app
	// turns NER on from manifest.ner.required, which this sets.
	const needsNer = useMemo(() => wizardNeedsNer({ formValues: config }), [config]);

	const name = localFileRef.file?.name ?? datasetFileName ?? "your data";
	const dataSummary = folder
		? `folder "${folder.name}", ${folder.fileCount} files`
		: sheets && sheets.length > 1 ? `${name}, ${sheets.length} sheets (one table each)` : name;

	const finish = async (sub: Parameters<typeof saveJobSecrets>[0], rec?: UploadRecord, marks?: Record<string, string>) => {
		await saveJobSecrets(sub);
		// A resumed upload may belong to another run than the one the wizard now holds.
		setActiveRun({ jobId: sub.jobId, app: rec?.application ?? app, folder: rec ? rec.folder : !!folder, marks });
		dispatch(clearOutput());
		dispatch(incrementByAmount(step + 2));
	};

	return (
		<>
			<AnamikaRunPanel
				ao={ao} app={app} config={config} configError={configError} dataType={dataTypeFor(app, format)}
				dataSummary={dataSummary} columns={columns} needsNer={needsNer} label={name} folder={!!folder} prep={{ app, format: format ?? "csv" }}
				prepare={(onProgress) => planWizardInWorker({
					app, format: format ?? "csv", file: localFileRef.file ?? undefined,
					folder: !!folder, folderEntries: folder ? entriesOfBundle(localFileRef.bundle) : undefined,
				}, onProgress)}
				upload={(setPct) => (a) => {
					upload.current = uploadBundle(a, (d, t) => setPct(Math.round((100 * d) / t)), a.onObject);
					return upload.current.promise;
				}}
				onCancelUpload={() => upload.current?.cancel()}
				onDone={(sub, marks) => finish(sub, undefined, marks)}
				onPrevious={() => dispatch(decrement())}
			/>
			<ResumeUploads ao={ao} onResumed={finish} />
		</>
	);
};

export default AnamikaRunStep;
