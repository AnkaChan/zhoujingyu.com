# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["meshlib==3.1.2.192", "numpy==2.5.5", "pyyaml==6.0.3"]
# ///
"""Build 00396 from the Layers demo archive and the matching Python example case.

uv run scripts/pack_dlayers.py 00396/layers_demo_data.zip CASE EXAMPLE_YAML OUTPUT
The tee and jacket are simplified separately on their clothed first frame.
Each retained vertex also carries its original material rest coordinates.
The prepared case supplies the repaired, animated body collider.
"""
import argparse
import gzip
import json
import pickle
from pathlib import Path
from zipfile import ZipFile

import numpy as np
import yaml
from meshlib import mrmeshnumpy, mrmeshpy


class NumpyReader(pickle.Unpickler):
    def find_class(self, module, name):
        return {
            ("numpy.core.multiarray", "_reconstruct"): np._core.multiarray._reconstruct,
            ("numpy", "dtype"): np.dtype,
            ("numpy", "ndarray"): np.ndarray,
        }[module, name]


def body_tree(points, faces):
    # Preorder tree with contiguous triangle ranges. A leaf contains at most eight faces.
    tree, order = [], []
    centers = points[faces].mean(axis=1)

    def visit(ids):
        index = len(tree)
        tree.append(None)
        first = len(order)
        if len(ids) <= 8:
            order.extend(ids)
            tree[index] = (len(tree), first * 16 + len(ids))
        else:
            axis = np.ptp(centers[ids], axis=0).argmax()
            ids = ids[np.argsort(centers[ids, axis], kind="stable")]
            mid = len(ids) // 2
            visit(ids[:mid])
            visit(ids[mid:])
            tree[index] = (len(tree), 0)

    visit(np.arange(len(faces)))
    return faces[order], np.asarray(tree, dtype="<u4")


def resample_garment(positions, faces, target):
    """Return original vertex IDs and compact triangles, keeping every opening intact."""
    mesh = mrmeshnumpy.meshFromFacesVerts(faces, positions)
    boundary = mesh.topology.findBdVerts()
    settings = mrmeshpy.DecimateSettings()
    settings.maxDeletedVertices = max(0, len(positions) - target)
    settings.bdVerts = boundary
    settings.touchBdVerts = False
    settings.optimizeVertexPos = False
    # Keep the material elements well distributed even on nearly flat panels.
    settings.stabilizer = 0.25
    settings.maxEdgeLen = 0.055  # metres
    settings.maxTriangleAspectRatio = 4
    settings.packMesh = False  # face corners still refer to the input vertex IDs
    mrmeshpy.decimateMesh(mesh, settings)

    valid = np.flatnonzero(mrmeshnumpy.getNumpyBitSet(mesh.topology.getValidFaces()))
    triangles = mrmeshnumpy.getNumpyFaces(mesh.topology)[valid]
    source, local = np.unique(triangles, return_inverse=True)
    np.testing.assert_array_equal(mrmeshnumpy.getNumpyVerts(mesh)[source], positions[source])
    return source, local.reshape(-1, 3)


def pack(archive, case, config, output):
    plan = yaml.safe_load(config.read_text())
    if Path(plan["sequence"]).name != "dlayers_00396":
        raise ValueError("Expected the Python example configuration for dlayers_00396")
    with np.load(case / "garment/geometry.npz") as geometry:
        rest = geometry["rest"].copy()
        components = geometry["component_id"]
        body_faces = geometry["body_triangles"]
        faces = geometry["triangles"]
        names = geometry["component_names"]
    with np.load(case / "initial/cloth.npz") as initial:
        positions = initial["cloth_positions"]
        if np.any(initial["cloth_velocities"]):
            raise ValueError("The 00396 first frame should start at rest")

    with ZipFile(archive) as data:
        meta = json.loads(data.read("data/demo/data/00396/meta.json"))
        count = 0
        for component, garment in enumerate(meta["garment"]):
            name = garment["name"]
            with data.open(f"data/demo/data/00396/{name}.pkl") as stream:
                raw = NumpyReader(stream).load()
            xyz = raw["vertices"][0][:, [0, 2, 1]] * garment["scale"]
            xyz[:, 2] *= -1
            mask = components == component
            assert names[component] == name
            np.testing.assert_allclose(xyz, positions[mask], atol=1e-6)
            np.testing.assert_array_equal(raw["faces"] + count, faces[components[faces[:, 0]] == component])
            count += len(xyz)
            del raw
    split = np.count_nonzero(components == 0)
    np.testing.assert_array_equal(components, np.arange(len(components)) >= split)
    for component, scale in plan.get("garment_rest_scales", {}).items():
        mask = components == component
        center = rest[mask].mean(axis=0)
        rest[mask] = center + (rest[mask] - center) * scale

    kept, triangles = [], []
    offset = 0
    for component, target in enumerate((2000, 2400)):
        ids = np.flatnonzero(components == component)
        part = faces[components[faces[:, 0]] == component]
        np.testing.assert_equal(components[part], component)
        source, local = resample_garment(positions[ids], part - ids[0], target)
        kept.append(ids[source])
        triangles.append(local + offset)
        offset += len(source)
    split = len(kept[0])
    source = np.concatenate(kept)
    rest, positions, faces = rest[source], positions[source], np.concatenate(triangles)

    body = np.load(case / "body_sequence/vertices.npy", mmap_mode="r")
    times = np.load(case / "body_sequence/timestamps.npy")
    fps = meta["human"]["fps"]
    np.testing.assert_allclose(times, np.arange(len(body)) / fps)
    assert len(body) == meta["human"]["seq_end"] - meta["human"]["seq_start"]
    # A single translation keeps the solver in world coordinates and places the floor below the feet.
    origin = body[0].mean(axis=0)
    origin[1] = body[:, :, 1].min()
    positions = positions - origin
    lower = body.min(axis=(0, 1)) - origin
    scale = np.ptp(body.reshape(-1, 3), axis=0) / 65535
    quantized = np.rint((body - origin - lower) / scale).astype("<u2")
    # Byte-shuffled frame deltas compress walking motion without discarding frames.
    delta = np.diff(quantized, axis=0, prepend=np.zeros_like(quantized[:1]))
    bounds = np.concatenate((lower, scale)).astype("<f4")
    indices, tree = body_tree(body[0], body_faces)
    physics, material = plan["physics"], plan["material"]
    params = np.array([material["density"], material["tri_ke"], material["tri_ka"],
                       material["edge_ke"], material["friction_coefficient"],
                       physics["body_contact_radius"], physics["body_contact_stiffness"],
                       physics["cloth_contact_radius"], physics["cloth_contact_stiffness"],
                       physics["cloth_friction_coefficient"]], dtype="<f4")
    header = np.array([int.from_bytes(b"NDLY", "little"), 1, len(rest), len(faces), split,
                       body.shape[1], len(body_faces), len(tree), len(body), fps], dtype="<u4")
    with output.open("wb") as file, gzip.GzipFile(filename="", fileobj=file, mode="wb", mtime=0) as out:
        for array in (header, params, bounds, rest.astype("<f4"), positions.astype("<f4"),
                      faces.astype("<u4"), indices.astype("<u4"), tree,
                      delta.astype("u1"), (delta >> 8).astype("u1")):
            out.write(array.tobytes())
    print(f"{len(rest):,} cloth vertices, {len(faces):,} faces, {len(body)} body frames, "
          f"{output.stat().st_size:,} bytes; body quantization error <= {np.linalg.norm(scale)/2:.3g} m")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("archive", "case", "config", "output"):
        parser.add_argument(arg, type=Path)
    pack(**vars(parser.parse_args()))
