"""Aplikasi prediksi MLP lokal. Hanya menggunakan pustaka bawaan Python."""
import argparse
import errno
import json
import math
import os
import socket
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from struct import pack, unpack
from sys import float_info
from tempfile import NamedTemporaryFile
from threading import Timer
from typing import cast
from urllib.parse import urlsplit
import webbrowser

ROOT = Path(__file__).resolve().parent
MODEL_DIR = ROOT / "models"
WEB_DIR = ROOT / "web"
NOTEBOOK_DIR = ROOT / "notebooks"
SPECS = json.loads((MODEL_DIR / "spec.json").read_text(encoding="utf-8"))
ARCHITECTURES = {"cdc": (21, 16, 16, 2), "bean": (16, 32, 32, 7)}
LABELS = {
    "cdc": ["0", "1"],
    "bean": ["BARBUNYA", "BOMBAY", "CALI", "DERMASON", "HOROZ", "SEKER", "SIRA"],
}
MODEL_FILES = {"cdc": "model_cdc.json", "bean": "model_dry_bean.json"}
EXPORT_FILES = {"cdc": "ekspor_cdc_diabetes.py", "bean": "ekspor_dry_bean.py"}
ASSETS = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/style.css": ("style.css", "text/css; charset=utf-8"),
    "/interface.js": ("interface.js", "text/javascript; charset=utf-8"),
    "/scene.js": ("scene.js", "text/javascript; charset=utf-8"),
    "/assets/fraunces.ttf": ("assets/fraunces.ttf", "font/ttf"),
    "/assets/instrument-sans.ttf": ("assets/instrument-sans.ttf", "font/ttf"),
    "/assets/cdc-heart.webp": ("assets/cdc-heart.webp", "image/webp"),
    "/assets/dry-bean.webp": ("assets/dry-bean.webp", "image/webp"),
}
MAX_SIZE = 1_000_000


def finite(value):
    if type(value) is int:
        return -float_info.max <= value <= float_info.max
    return type(value) is float and math.isfinite(value)


def vector(values, size):
    return isinstance(values, list) and len(values) == size and all(map(finite, values))


def validate_model(kind, data):
    if not isinstance(data, dict) or data.get("format") != "ann-project-ui-v1" or data.get("kind") != kind:
        raise ValueError("File JSON tidak cocok dengan model yang dipilih. Gunakan kode ekspor notebook final.")
    architecture = ARCHITECTURES[kind]
    input_count = architecture[0]
    if data.get("features") != SPECS[kind]["features"]:
        raise ValueError("Nama atau urutan fitur berbeda dari notebook final.")
    if data.get("labels") != LABELS[kind]:
        raise ValueError("Urutan kelas berbeda dari notebook final.")
    if not vector(data.get("mean"), input_count) or not vector(data.get("scale"), input_count):
        raise ValueError("Parameter StandardScaler belum lengkap.")
    if any(value <= 0 for value in data["scale"]):
        raise ValueError("Semua pembagi StandardScaler harus lebih besar dari nol.")
    if kind == "cdc":
        threshold = data.get("threshold")
        if not isinstance(threshold, (int, float)) or not finite(threshold) or not 0 <= threshold <= 1:
            raise ValueError("Ambang CDC harus berada di antara 0 dan 1.")
    example = data.get("example")
    if not isinstance(example, dict) or not vector(example.get("values"), input_count) or example.get("label") not in LABELS[kind]:
        raise ValueError("Contoh data uji di JSON belum lengkap.")
    layers = data.get("layers")
    if not isinstance(layers, list) or len(layers) != 3:
        raise ValueError("Model harus mempunyai tiga layer Linear.")
    for i, layer in enumerate(layers):
        sources, units = architecture[i : i + 2]
        if not isinstance(layer, dict) or not vector(layer.get("bias"), units):
            raise ValueError(f"Bias layer {i + 1} tidak sesuai.")
        weights = layer.get("weight")
        if not isinstance(weights, list) or len(weights) != units or not all(vector(row, sources) for row in weights):
            raise ValueError(f"Ukuran bobot layer {i + 1} tidak sesuai.")


def float32(value):
    return unpack("f", pack("f", value))[0]


def validate_input(kind, raw):
    spec = SPECS[kind]
    features = spec["features"]
    if not isinstance(raw, list) or len(raw) != len(features):
        raise ValueError(f"Isi semua {len(features)} fitur sebelum memprediksi.")
    for name, value in zip(features, raw):
        rule = spec["inputs"][name]
        label = rule["label"]
        if not finite(value):
            raise ValueError(f"{label} harus berupa angka yang valid.")
        minimum = rule["min"]
        if "options" in rule:
            maximum = minimum + len(rule["options"]) - 1
            if value != int(value) or not minimum <= value <= maximum:
                raise ValueError(f"Pilih opsi {label.lower()} yang tersedia.")
        else:
            maximum = rule.get("max")
            if value < minimum or (maximum is not None and value > maximum):
                range_text = f"{minimum} sampai {maximum}" if maximum is not None else f"minimal {minimum}"
                raise ValueError(f"Nilai {label.lower()} harus {range_text}.")
            if rule.get("integer") and value != int(value):
                raise ValueError(f"{label} harus berupa bilangan bulat.")


def predict(kind, model, raw):
    validate_input(kind, raw)
    values = [
        float32((value - mean) / scale)
        for value, mean, scale in zip(raw, model["mean"], model["scale"])
    ]
    for index, layer in enumerate(model["layers"]):
        values = [
            float32(math.fsum(weight * value for weight, value in zip(row, values)) + bias)
            for row, bias in zip(layer["weight"], layer["bias"])
        ]
        if index == 0:
            values = [max(0.0, value) for value in values]
        elif index == 1:
            values = [float32(math.tanh(value)) for value in values]
    if not all(map(finite, values)):
        raise ValueError("Nilai fitur menghasilkan skor di luar rentang hitungan.")
    largest = max(values)
    exponentials = [math.exp(value - largest) for value in values]
    total = math.fsum(exponentials)
    probabilities = [value / total for value in exponentials]
    index = int(probabilities[1] >= model["threshold"]) if kind == "cdc" else values.index(largest)
    return {
        "logits": values,
        "probabilities": probabilities,
        "classes": model["labels"],
        "predicted": index,
        "threshold": model["threshold"] if kind == "cdc" else None,
        "actual": model["example"]["label"] if raw == model["example"]["values"] else None,
    }


def model_status(model):
    return {
        "loaded": model is not None,
        "example": model["example"] if model is not None else None,
        "demo": bool(model and model.get("description", "") ==
                     "Bobot sintetis untuk uji aplikasi. Kelas keluaran tetap untuk semua input."),
    }


def load_model(kind, model_dir=MODEL_DIR):
    path = model_dir / MODEL_FILES[kind]
    try:
        payload = path.read_bytes()
    except FileNotFoundError:
        return None
    if len(payload) > MAX_SIZE:
        raise ValueError("File bobot model terlalu besar.")
    model = json.loads(payload)
    validate_model(kind, model)
    return model


def configuration(allow_upload=True):
    return {
        kind: {
            **spec,
            "architecture": ARCHITECTURES[kind],
            "filename": MODEL_FILES[kind],
            "exporter": (NOTEBOOK_DIR / EXPORT_FILES[kind]).read_text(encoding="utf-8"),
            "allowUpload": allow_upload,
        }
        for kind, spec in SPECS.items()
    }


class LocalApp(ThreadingHTTPServer):
    allow_reuse_address = os.name != "nt"

    def __init__(self, port, model_dir):
        super().__init__(("127.0.0.1", port), Handler)
        self.model_dir = model_dir
        self.origin = f"http://127.0.0.1:{self.server_port}"

    def server_bind(self):
        if os.name == "nt":
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()

    def read_model(self, kind):
        return load_model(kind, self.model_dir)

    def save_model(self, kind, model):
        validate_model(kind, model)
        self.model_dir.mkdir(parents=True, exist_ok=True)
        path = self.model_dir / MODEL_FILES[kind]
        temp_path = None
        try:
            with NamedTemporaryFile(mode="w", encoding="utf-8", dir=self.model_dir, delete=False) as stream:
                temp_path = Path(stream.name)
                json.dump(model, stream, ensure_ascii=False, allow_nan=False)
            temp_path.replace(path)
        finally:
            if temp_path is not None:
                temp_path.unlink(missing_ok=True)


class Handler(BaseHTTPRequestHandler):
    @property
    def app(self) -> LocalApp:
        return cast(LocalApp, self.server)

    def send_payload(self, status, content, content_type):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(content)

    def send_json(self, status, data):
        self.send_payload(status, json.dumps(data, ensure_ascii=False, allow_nan=False).encode(), "application/json; charset=utf-8")

    def read_json(self):
        if self.headers.get_content_type() != "application/json":
            raise ValueError("Isi permintaan harus berupa JSON.")
        size = int(self.headers.get("Content-Length", "0"))
        if not 0 < size <= MAX_SIZE:
            raise ValueError("Isi JSON kosong atau terlalu besar.")
        data = json.loads(self.rfile.read(size))
        if not isinstance(data, dict):
            raise ValueError("Data harus berupa objek JSON.")
        return data

    def check_host(self):
        if self.headers.get("Host") != urlsplit(self.app.origin).netloc:
            self.send_json(403, {"error": "Gunakan alamat lokal yang ditampilkan aplikasi."})
            return False
        return True

    def do_GET(self):
        if not self.check_host():
            return
        path = urlsplit(self.path).path
        if path in ASSETS:
            name, content_type = ASSETS[path]
            try:
                content = (WEB_DIR / name).read_bytes()
            except FileNotFoundError:
                self.send_json(404, {"error": "Berkas tampilan tidak ditemukan."})
                return
            self.send_payload(200, content, content_type)
            return
        if path == "/api/config":
            self.send_json(200, configuration())
            return
        paths = path.split("/")
        if len(paths) == 4 and paths[1:3] == ["api", "model"] and paths[3] in MODEL_FILES:
            kind = paths[3]
            try:
                model = self.app.read_model(kind)
                self.send_json(200, model_status(model))
            except (ValueError, OSError, OverflowError, RecursionError):
                self.send_json(422, {"error": "Model tersimpan tidak dapat dibaca. Unggah ulang JSON hasil ekspor."})
            return
        self.send_json(404, {"error": "Halaman tidak tersedia."})

    def do_POST(self):
        if not self.check_host():
            return
        if self.headers.get("Origin") not in (None, self.app.origin):
            self.send_json(403, {"error": "Permintaan harus berasal dari aplikasi lokal."})
            return
        paths = urlsplit(self.path).path.split("/")
        if len(paths) != 4 or paths[1] != "api" or paths[2] not in ("model", "predict") or paths[3] not in MODEL_FILES:
            self.send_json(404, {"error": "Halaman tidak tersedia."})
            return
        action, kind = paths[2:]
        try:
            data = self.read_json()
            if action == "model":
                self.app.save_model(kind, data)
                self.send_json(200, model_status(data))
                return
            model = self.app.read_model(kind)
            if model is None:
                self.send_json(409, {"error": "Muat file bobot model sebelum memprediksi."})
                return
            self.send_json(200, predict(kind, model, data.get("values")))
        except (json.JSONDecodeError, RecursionError):
            self.send_json(400, {"error": "File atau isi permintaan bukan JSON yang dapat dibaca."})
        except OverflowError:
            self.send_json(400, {"error": "Angka terlalu besar untuk dihitung. Periksa nilai input."})
        except ValueError as error:
            self.send_json(400, {"error": str(error)})
        except OSError:
            self.send_json(500, {"error": "Folder model lokal tidak bisa dibaca atau ditulis."})


def main():
    parser = argparse.ArgumentParser(description="Jalankan aplikasi ANN di browser lokal.")
    parser.add_argument("--port", type=int, help="Tetapkan port. Secara bawaan aplikasi mencoba 8765.")
    parser.add_argument("--open", action="store_true", help="Buka browser setelah server berjalan.")
    args = parser.parse_args()
    port = 8765 if args.port is None else args.port
    try:
        try:
            app = LocalApp(port, MODEL_DIR)
        except OSError as error:
            occupied = error.errno == errno.EADDRINUSE or getattr(error, "winerror", None) in (10013, 10048)
            if args.port is not None or not occupied:
                raise
            app = LocalApp(0, MODEL_DIR)
        with app:
            print(f"Aplikasi ANN siap di {app.origin}", flush=True)
            print("Biarkan jendela ini terbuka. Tekan Ctrl+C untuk berhenti.", flush=True)
            if args.open:
                timer = Timer(0.3, webbrowser.open, [app.origin])
                timer.daemon = True
                timer.start()
            app.serve_forever()
    except KeyboardInterrupt:
        print("\nAplikasi ditutup.")
    except OSError as error:
        parser.exit(1, f"Aplikasi tidak bisa berjalan di port {port}: {error}\n")


if __name__ == "__main__":
    main()
