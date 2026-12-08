import { Typography, Box, FormLabel, Switch, FormControlLabel } from "@mui/material";
import { useContext, useEffect } from "react";
import { FormValuesContext, FormControlContext } from "@/components/pages/index";
import { useSelector } from "react-redux";
import { getDatasetColumnTypes } from "@/store/datasetColumnTypes/datasetColumnTypesSlice";
import NumberInput from "@/components/ReusableComponents/NumberInput/numberInput";
import FixedBinsEditor, { Bin } from "./FixedBinsEditor";

const ChunkingParameters = () => {
	const values = useContext(FormValuesContext);
	const form = useContext(FormControlContext);
	const columnTypes = useSelector(getDatasetColumnTypes);

	const selectedQuasiIdentifiers =
		values[values.data_type]?.quasi_identifiers || [];
	const dataType = values?.data_type;
	const numericTypes = new Set(["int", "float", "integer", "double", "number"]);
	const numericalQuasiIdentifiers = selectedQuasiIdentifiers.filter(
		(option: string) =>
			numericTypes.has((columnTypes?.[option] || "").toLowerCase()),
	);

	useEffect(() => {
		if (!dataType || !Array.isArray(numericalQuasiIdentifiers)) return;
		numericalQuasiIdentifiers.forEach((option: string) => {
			const currentSize = values?.[dataType]?.size?.[option];
			if (
				currentSize === undefined ||
				currentSize === null ||
				currentSize === ""
			) {
				form.change(
					`${dataType}.size.${option}`,
					option === "PIN Code" ? 10 : 2,
				);
			}
		});
	}, [dataType, form, numericalQuasiIdentifiers, values]);

	const handleSizeChange = (option: string) => {
		return (_event: any, value: any) => {
			form.change(`${values.data_type}.size.${option}`, value);
		};
	};

	const getFixedBins = (column: string): Bin[] =>
		values?.[dataType]?.fixed_bins?.[column] || [];

	const hasFixedBins = (column: string): boolean =>
		getFixedBins(column).length > 0;

	const handleFixedBinsToggle = (column: string, enabled: boolean) => {
		if (enabled) {
			// Seed with one default bin so the editor shows immediately
			form.change(`${dataType}.fixed_bins.${column}`, [
				{ from: 0, to: 10 },
			]);
		} else {
			form.change(`${dataType}.fixed_bins.${column}`, []);
		}
	};

	const handleBinsChange = (column: string, bins: Bin[]) => {
		form.change(`${dataType}.fixed_bins.${column}`, bins);
	};

	return (
		<>
			{numericalQuasiIdentifiers.map((option: string, index: number) => {
				const sizeValue = values[values.data_type]?.size?.[option];
				const fixedEnabled = hasFixedBins(option);

				return (
					<Box key={index} className="skald-chunking-row" sx={{ flexDirection: "column", alignItems: "flex-start" }}>
						<Box sx={{ display: "flex", alignItems: "center", gap: 2, width: "100%" }}>
							<Typography variant="h6" className="skald-chunking-column-name">
								{option}
							</Typography>

							<FormControlLabel
								control={
									<Switch
										size="small"
										checked={fixedEnabled}
										onChange={(e) =>
											handleFixedBinsToggle(option, e.target.checked)
										}
									/>
								}
								label={
									<Typography variant="caption">Fixed Bins</Typography>
								}
								sx={{ ml: 1 }}
							/>

							{!fixedEnabled && (
								<Box className="skald-chunking-size-group">
									<FormLabel className="skald-chunking-size-label">
										Size
									</FormLabel>
									<Box className="skald-chunking-size-input-wrapper">
										<NumberInput
											componentName={`${values.data_type}.size.${option}`}
											value={sizeValue}
											min={1}
											onChange={handleSizeChange(option)}
										/>
									</Box>
								</Box>
							)}
						</Box>

						{fixedEnabled && (
							<Box sx={{ mt: 0.5, width: "100%" }}>
								<FixedBinsEditor
									column={option}
									bins={getFixedBins(option)}
									onChange={(bins) => handleBinsChange(option, bins)}
								/>
							</Box>
						)}
					</Box>
				);
			})}
		</>
	);
};

export default ChunkingParameters;
