import json
from flask import Flask, request, jsonify
from flask_cors import CORS
import gzip

from anonymizationPipelineHealth import run_pipeline

app = Flask(__name__)
CORS(app, 
    origins="*",
    allow_headers="*"
)

# TODO: Write a GET API to retrieve the dataset
@app.route("/get_dataset", methods=['GET'])
def get_dataset():
    with open('./data/sampleHealthData_positivity.json') as f:
        json_data = json.load(f)
    return json_data, 200

@app.route('/run_pipeline', methods=['POST'])
def run():

    if request.is_json:
        json_data = request.get_json()
        print(json_data)
        return run_pipeline(json_data), 200

    else:
        return jsonify({"error": "Request must be in JSON format"}), 400


app.run(debug=True)