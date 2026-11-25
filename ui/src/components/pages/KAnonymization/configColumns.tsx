import { createContext, useContext } from "react";
import { useSelector } from "react-redux";
import { getDatasetColumns } from "@/store/datasetColumns/datasetColumnsSlice";

/**
 * The columns the technique panels offer, when they are not the dataset's own.
 *
 * Nested JSON is configured by path (`[].citizen_details.phone`), not by the
 * top-level keys the Data step stored as the dataset's columns. Overriding here
 * rather than rewriting that store keeps every other step — the preview, the
 * history pages — reading the columns they always did.
 */
export const ConfigColumnsContext = createContext<string[] | null>(null);

export const useConfigColumns = (): string[] => {
	const override = useContext(ConfigColumnsContext);
	const datasetColumns = useSelector(getDatasetColumns);
	return override ?? datasetColumns;
};
