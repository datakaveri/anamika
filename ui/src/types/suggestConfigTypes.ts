export interface SuggestConfigRequest {
	dataset_url?: string;
	dataset_path?: string;
	dataset_id?: string;
	dataset_reference?: { url?: string; id?: string; path?: string };
}

export interface SuggestConfigResponse {
	quasi_identifiers?:
		| string[]
		| {
				categorical?: Array<{ column?: string }>;
				numerical?: Array<{ column?: string; type?: string; size?: number }>;
		  };
	generalize?: string[];
	suppress?: string[];
	supress?: string[];
	hash?: string[];
	hashing_with_salt?: string[];
	encrypt?:
		| string[]
		| Array<
				| string
				| {
						[column: string]: {
							format_preserving?: boolean;
						};
				  }
		  >;
	format_preserving_encrypt?: string[];
	masking?:
		| string[]
		| Array<
				| string
				| {
						column?: string;
						masking_char?: string;
						apply_order?: string[];
						characters_to_mask?: number[];
						regex_patterns?: Array<{
							type?: "before" | "after" | "in_between";
							delimiter?: string;
							start?: string;
							end?: string;
							masking_char?: string;
							length?: number;
						}>;
				  }
		  >;
	tokenization?:
		| string[]
		| Array<
				| string
				| {
						column?: string;
						prefix?: string;
						digits?: number;
				  }
		  >;
	charcloak?: string[];
	free_text_anonymization?: string[];
	notes?: string[] | string;
	review_needed?: string[];
}
