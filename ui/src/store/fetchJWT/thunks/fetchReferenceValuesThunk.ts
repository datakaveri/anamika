import axios from "axios";

export interface ReferenceValuesResponse {
  attributes: any;
  id: string;
  tags: any;
  value: string;
}

export interface ParsedReferenceValues {
  launch_measurement: string;
  pcrs: Record<string, string>;
  pcr15: string;
}

export const getReferenceValues = async (): Promise<ParsedReferenceValues> => {

  const res = await axios.get<ReferenceValuesResponse>(
    "https://flowgate.iudx.org.in/enclave/referencevalues"
  );

  if (!res.data?.value) {
    throw new Error("Reference values not found in response");
  }

  // value is a JSON string → parse it
  const parsed: ParsedReferenceValues = JSON.parse(res.data.value);

  return parsed;
};