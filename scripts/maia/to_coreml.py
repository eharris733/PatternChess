#!/usr/bin/env python3
"""Builds Core ML models of the Maia nets for the iOS bots.

The ONNX nets (public/maia/maia-<elo>.onnx, scripts/maia/convert.sh) are
rebuilt op by op with coremltools' MIL builder: the input conv, the six
squeeze-excitation residual blocks and the convolutional policy head with its
1858-move gather (the value head is left out). Output: ios/PatternChess/Bots/
Weights/maia-<elo>.mlpackage (gitignored), plus a check that Core ML and ONNX
Runtime agree on random inputs.

Needs Python 3.12 with: pip install coremltools onnx onnxruntime numpy
Run: python3.12 scripts/maia/to_coreml.py
"""
import os
import sys

import numpy as np
import onnx
from onnx import numpy_helper
import coremltools as ct
from coremltools.converters.mil import Builder as mb
from coremltools.converters.mil.mil import types

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
NETS = [1100, 1200, 1300, 1400, 1500, 1600, 1700, 1900]
BLOCKS = 6


def weights(path):
    m = onnx.load(path)
    return {i.name: numpy_helper.to_array(i) for i in m.graph.initializer}


def build(w):
    @mb.program(input_specs=[mb.TensorSpec(shape=(1, 112, 8, 8), dtype=types.fp32)], opset_version=ct.target.iOS17)
    def prog(planes):
        def conv(x, name):
            return mb.conv(x=x, weight=w[f"{name}/w/kernel"], bias=w[f"{name}/w/bias"], pad_type="same")

        x = mb.relu(x=conv(planes, "/inputconv"))
        for b in range(BLOCKS):
            p = f"/block{b}"
            c1 = mb.relu(x=conv(x, f"{p}/conv1"))
            c2 = conv(c1, f"{p}/conv2")
            se = f"{p}/conv2/se"
            pooled = mb.reduce_mean(x=c2, axes=[2, 3], keep_dims=False)  # [1, 64]
            h = mb.relu(x=mb.add(x=mb.matmul(x=pooled, y=w[f"{se}/matmul1/w"]), y=w[f"{se}/add1/w"]))
            g = mb.add(x=mb.matmul(x=h, y=w[f"{se}/matmul2/w"]), y=w[f"{se}/add2/w"])  # [1, 128]
            g = mb.reshape(x=g, shape=[1, 128, 1, 1])
            scale, shift = mb.split(x=g, num_splits=2, axis=1)
            y = mb.add(x=mb.mul(x=mb.sigmoid(x=scale), y=c2), y=shift)
            x = mb.relu(x=mb.add(x=y, y=x))
        pol = mb.relu(x=conv(x, "/policy/conv1"))
        pol = conv(pol, "/policy/conv2")  # [1, 80, 8, 8]
        flat = mb.reshape(x=pol, shape=[1, 80 * 64])
        mapping = w["/const/mapping_table"].astype(np.int32)
        return mb.gather(x=flat, indices=mapping, axis=1, validate_indices=False, name="policy")

    return prog


def check(mlmodel, onnx_path):
    import onnxruntime as ort

    sess = ort.InferenceSession(onnx_path)
    rng = np.random.default_rng(7)
    worst = 0.0
    for _ in range(5):
        x = (rng.random((1, 112, 8, 8)) < 0.15).astype(np.float32)
        x[0, 109] = rng.integers(0, 60)
        x[0, 111] = 1
        want = sess.run(["/output/policy"], {"/input/planes": x})[0]
        got = mlmodel.predict({"planes": x})["policy"]
        worst = max(worst, float(np.abs(want - got).max()))
    return worst


def main():
    out_dir = os.path.join(ROOT, "ios", "PatternChess", "Bots", "Weights")
    os.makedirs(out_dir, exist_ok=True)
    for elo in NETS:
        onnx_path = os.path.join(ROOT, "public", "maia", f"maia-{elo}.onnx")
        prog = build(weights(onnx_path))
        model = ct.convert(
            prog,
            convert_to="mlprogram",
            minimum_deployment_target=ct.target.iOS17,
            compute_precision=ct.precision.FLOAT32,
        )
        model.short_description = f"Maia {elo} policy (CSSLab, GPL-3.0); input: lc0 112 planes; output: 1858 logits."
        dest = os.path.join(out_dir, f"maia-{elo}.mlpackage")
        model.save(dest)
        diff = check(model, onnx_path)
        print(f"maia-{elo}: saved, max |coreml - onnx| = {diff:.2e}")
        if diff > 1e-2:
            sys.exit(f"maia-{elo}: Core ML disagrees with ONNX")


if __name__ == "__main__":
    main()
