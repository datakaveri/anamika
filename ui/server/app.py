from flask import Flask, request, jsonify
app = Flask(__name__)

@app.route('/testing', methods = ['POST'])

def testing():

    if request.is_json:
        json_data = request.get_json()

        return jsonify(json_data), 200
    
    else:
        return jsonify({"error": "Request must be in JSON format"}), 400

app.run(debug=True)