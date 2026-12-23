"""Entry point WSGI untuk menjalankan prediksi di layanan hosting."""

import os

from flask import Flask, Response, jsonify, request

from app import ASSETS, MODEL_FILES, WEB_DIR, configuration, load_model, model_status, predict

MAX_REQUEST_SIZE = 16_384
app = Flask(__name__, static_folder=None)
application = app
application.config["MAX_CONTENT_LENGTH"] = MAX_REQUEST_SIZE
models = {kind: load_model(kind) for kind in MODEL_FILES}
for kind, model in models.items():
    if model is None:
        raise RuntimeError(f"Bobot model wajib tersedia untuk hosting: {MODEL_FILES[kind]}")
public_config = configuration(allow_upload=False)


@application.after_request
def set_response_headers(response):
    response.headers["X-Content-Type-Options"] = "nosniff"
    if request.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@application.get("/")
@application.get("/<path:name>")
def read_asset(name=""):
    asset = ASSETS.get("/" + name)
    if asset is None:
        return jsonify(error="Halaman tidak tersedia."), 404
    filename, content_type = asset
    return Response((WEB_DIR / filename).read_bytes(), content_type=content_type)


@application.get("/healthz")
def health():
    return jsonify(status="ok")


@application.get("/api/config")
def get_configuration():
    return jsonify(public_config)


@application.get("/api/model/<kind>")
def read_model_status(kind):
    if kind not in models:
        return jsonify(error="Model tidak tersedia."), 404
    return jsonify(model_status(models[kind]))


@application.post("/api/predict/<kind>")
def predict_input(kind):
    if kind not in models:
        return jsonify(error="Model tidak tersedia."), 404
    if not request.is_json:
        return jsonify(error="Isi permintaan harus berupa JSON."), 415
    try:
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify(error="Data harus berupa objek JSON."), 400
        return jsonify(predict(kind, models[kind], payload.get("values")))
    except RecursionError:
        return jsonify(error="Struktur JSON terlalu dalam."), 400
    except OverflowError:
        return jsonify(error="Angka terlalu besar untuk dihitung. Periksa nilai input."), 400
    except ValueError as error:
        return jsonify(error=str(error)), 400


@application.errorhandler(413)
def handle_large_request(_error):
    return jsonify(error="Isi permintaan terlalu besar."), 413


if __name__ == "__main__":
    from waitress import serve

    port = int(os.environ.get("PORT", "8000"))
    serve(application, host="0.0.0.0", port=port, max_request_body_size=MAX_REQUEST_SIZE)
