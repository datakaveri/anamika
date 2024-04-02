from flask import Flask, request, jsonify
from flask_cors import CORS

from anonymizationPipelineHealth import run_pipeline

app = Flask(__name__)
CORS(app, 
    origins="*",
    allow_headers="*"
)

# TODO: Write a GET API to retrieve the dataset

@app.route('/run_pipeline', methods=['POST'])
def get():

    if request.is_json:
        json_data = request.get_json()
        return run_pipeline(json_data), 200

    else:
        return jsonify({"error": "Request must be in JSON format"}), 400


app.run(debug=True)