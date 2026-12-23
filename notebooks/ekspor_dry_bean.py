"""Ekspor model Dry Bean dari sesi notebook ke format aplikasi."""
from importlib import import_module
import json
from pathlib import Path


def main(namespace):
    required = (
        "best_model_bean_mlp", "scaler_bean", "X_test", "y_test_int",
        "encoder_bean",
    )
    missing = [name for name in required if name not in namespace]
    if missing:
        print("Jalankan sel pelatihan Dry Bean sebelum mengekspor bobot.")
        print("Variabel yang belum tersedia:", ", ".join(missing))
        return

    model, scaler, features, labels, encoder = (namespace[name] for name in required)
    weights = model.state_dict()
    export = {
        "format": "ann-project-ui-v1",
        "kind": "bean",
        "features": features.columns.tolist(),
        "labels": encoder.classes_.tolist(),
        "mean": scaler.mean_.tolist(),
        "scale": scaler.scale_.tolist(),
        "threshold": None,
        "example": {
            "values": [float(value) for value in features.iloc[0]],
            "label": str(encoder.inverse_transform([labels[0]])[0]),
        },
        "layers": [
            {
                "weight": weights[f"network.{index}.weight"].detach().cpu().tolist(),
                "bias": weights[f"network.{index}.bias"].detach().cpu().tolist(),
            }
            for index in (0, 2, 4)
        ],
    }
    destination = Path("model_dry_bean.json")
    destination.write_text(
        json.dumps(export, ensure_ascii=False, allow_nan=False),
        encoding="utf-8",
    )
    print(f"Siap dimuat ke aplikasi: {destination.resolve()}")
    try:
        files = import_module("google.colab.files")
    except ModuleNotFoundError as error:
        if error.name not in {"google", "google.colab", "google.colab.files"}:
            raise
    else:
        files.download(str(destination))


if __name__ == "__main__":
    # Tempelkan skrip ini ke sel terakhir setelah notebook selesai dilatih.
    main(globals())
