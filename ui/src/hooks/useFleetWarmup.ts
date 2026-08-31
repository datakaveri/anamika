import { useEffect, useRef } from "react";
import { useSelector, useDispatch } from "react-redux";
import type { AppDispatch, RootState } from "@/store/store";
import { warmFleetApi } from "@/store/jobs/thunks/jobsApi";
import { fetchFleetKeys, setWarmState } from "@/store/fleet/fleetSlice";
import { getLocalDatasetIsLoaded } from "@/store/localDataset/localDatasetSlice";

/**
 * Re-ping interval. Must stay below the middleware's reservation TTL, which
 * defaults to SCHED_IDLE_DEALLOCATE_SECONDS (600s) — otherwise a user who spends
 * more than ten minutes on config watches the enclave they were given get
 * deallocated out from under them.
 */
const HEARTBEAT_MS = 4 * 60 * 1000;

/**
 * Keep one enclave warm while the user is preparing a job.
 *
 * Lives at the router level rather than on the config page because the user
 * moves through several steps between selecting data and submitting; a hook
 * mounted on one of those steps would unmount and let the reservation lapse.
 *
 * A heartbeat rather than one long reservation, so an abandoned session stops
 * costing money at the next TTL boundary instead of holding a confidential VM
 * for its full lease.
 */
export const useFleetWarmup = () => {
	const dispatch = useDispatch<AppDispatch>();
	const datasetLoaded = useSelector(getLocalDatasetIsLoaded);
	const fleetStatus = useSelector((state: RootState) => state.fleet.status);
	const currentJobId = useSelector((state: RootState) => state.jobs.currentJobId);
	const sawWarmRef = useRef(false);

	// Only while there is a dataset and no job yet. Once the job exists the
	// scheduler manages power from queue depth and this would just be noise.
	const shouldWarm = datasetLoaded && !currentJobId;

	useEffect(() => {
		if (!shouldWarm) {
			sawWarmRef.current = false;
			return;
		}

		let cancelled = false;

		const ping = async () => {
			const result = await warmFleetApi(1);
			if (cancelled) return;

			// Null means the endpoint is absent or errored. Record that, so the
			// attestation page says "submitting will start one" instead of asking
			// the user to wait for a boot that was never requested.
			if (!result) {
				dispatch(setWarmState("unsupported"));
				return;
			}

			const started = (result.warming?.length ?? 0) + (result.already_running?.length ?? 0);
			dispatch(setWarmState(started > 0 ? "requested" : "unsupported"));

			// Re-attest once an enclave actually comes up, so the submit page sees a
			// warm fleet and can wrap at submit instead of taking the cold path.
			if (started > 0 && !sawWarmRef.current && fleetStatus !== "loading") {
				sawWarmRef.current = true;
				dispatch(fetchFleetKeys());
			}
		};

		void ping();
		const id = window.setInterval(ping, HEARTBEAT_MS);
		return () => {
			cancelled = true;
			window.clearInterval(id);
		};
	}, [dispatch, shouldWarm, fleetStatus]);
};
