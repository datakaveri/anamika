
export const getDPDefaults = (dataType: string, values: any) => {
	if (dataType === "spatioTemporal") {
		return {
			spatioTemporal: {
				spatial_generalize: {
					spatial_attribute: "location.coordinates",
					filter_attribute: "license_plate",
					filter_attribute_by: ["HAT", "Date"],
					h3_resolution:
						values[dataType]?.spatial_generalize?.h3_resolution || 7,
				},
				temporal_generalize: {
					temporal_attribute: "observationDateTime",
					start_time:
						values[dataType]?.temporal_generalize?.start_time || 5,
					end_time:
						values[dataType]?.temporal_generalize?.end_time || 20,
				},
				differential_privacy: {
					dp_aggregate_attribute: ["HAT", "Date", "license_plate"],
					global_max_value: 65,
					global_min_value: 0,
					dp_epsilon_step: 0.1,
				},
			},
		};
	}

	if (dataType === "medical") {
		return {
			medical: {
				differential_privacy: {
					dp_max_value_output_attribute: 50,
				},
			},
		};
	}

	return {};
};

export const getARXDefaults = (
	dataType: string,
	values: any,
	insensitiveColumnOptions: string[],
) => {
	return {
		[dataType]: {
			insensitive_columns: insensitiveColumnOptions,
			allow_record_suppression:
				values[dataType]?.allow_record_suppression || false,
		},
	};
};

export const getSKALDDefaults = (_dataType: string, _values: any) => {
	return {
		
	};
};

