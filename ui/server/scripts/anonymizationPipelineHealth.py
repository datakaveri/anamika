# script for function call handling 
import pandas as pd
import anonymizationPipelineHealthModules as mods

def run_pipeline(config):
    # necessary file reads
    data = mods.read_data("../data/sampleHealthData_positivity.json")

    # checking the order of operations required
    operations = mods.oop_handler(config)
    print(operations)

    response = {}
    if "suppress" in operations: 
        print("Performing Attribute Suppression")
        data = mods.suppress(data, config)
    if "pseudonymize" in operations:
        print("Performing Attribute Pseudonymization: Pseudonymized Attribute stored in Hashed Value Column")
        data = mods.pseudonymize(data, config)
    if "k_anonymize" in operations:
        print("K-Anonymizing Data")
        data, users_per_bin = mods.k_anonymize(data, config)
        data["Age Bin"] = data["Age Bin"].astype(str)

        string_indexes = [str(index) for index in users_per_bin.index]
        modified_series = pd.Series(users_per_bin.values, index=string_indexes)

        response["users_per_bin"] = modified_series.to_dict()
    if "dp" in operations:
        print("Enacting Differential Privacy")
        data = mods.differential_privacy_histogram(data, config)

    if "dp" in operations:
        response['type'] = "dp"
        response['data'] = mods.output_handler(data)
        return response
    else:
        print(data)
        response['type'] = "other"
        response['data'] = data.to_dict(orient='records')
        return response
