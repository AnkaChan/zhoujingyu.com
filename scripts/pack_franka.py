# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1"]
# ///
"""Pack the cloth_franka directory produced by examples/prepare_robot_data.py.

Usage: uv run scripts/pack_franka.py CASE OUTPUT
"""

import argparse
from pathlib import Path

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial.transform import Rotation


def append_tree(nodes, triangles, part):
    """Depth-first BVH. lower.w skips the subtree; a leaf spans exactly one node."""
    node = np.zeros((5, 4), dtype="<f4")
    nodes.append(node)
    points = triangles.reshape(-1, 3)
    node[0, :3], node[1, :3] = points.min(0), points.max(0)
    node[1, 3] = part
    if len(triangles) == 1:
        node[2:, :3] = triangles[0]
    else:
        centers = triangles.mean(1)
        axis = np.ptp(centers, axis=0).argmax()
        order = np.argsort(centers[:, axis], kind="stable")
        mid = len(order) // 2
        append_tree(nodes, triangles[order[:mid]], part)
        append_tree(nodes, triangles[order[mid:]], part)
    node[0, 3] = len(nodes)


def pack(case, output):
    with np.load(case / "garment/geometry.npz") as garment:
        rest = garment["rest"].astype("<f4")
        faces = garment["triangles"].astype("<u4")
        body_faces = garment["body_triangles"].copy()
    sequence = np.load(case / "body_sequence/vertices.npy", mmap_mode="r")
    times = np.load(case / "body_sequence/timestamps.npy")
    fps = round(1 / (times[1] - times[0]))
    if not np.allclose(times, np.arange(len(sequence)) / fps, rtol=0, atol=1e-6):
        raise ValueError("Expected uniformly sampled body poses")
    n = sequence.shape[1]
    edges = coo_matrix(
        (np.ones(body_faces.size), (body_faces.ravel(), body_faces[:, [1, 2, 0]].ravel())),
        shape=(n, n),
    )
    count, part_ids = connected_components(edges, directed=False)
    if count != 19:
        raise ValueError("Expected the 17 Franka components, table and floor")
    render_parts = []
    render_vertex_count = 0
    poses = np.empty((len(sequence), count, 7), dtype="<f4")
    nodes = []
    groups = [[], [], []]  # pale arm shells, dark joints and gripper, tabletop
    max_error = 0.0
    # Table and floor first give the closest-point query an early pruning bound.
    for part in [17, 18, *range(17)]:
        ids = np.flatnonzero(part_ids == part)
        reference = sequence[0, ids].astype(float)
        local = reference - reference.mean(0)
        # Limit peak memory even for long captures. Reconstruct every source vertex.
        for first in range(0, len(sequence), 128):
            sample = sequence[first:first + 128, ids, :].astype(float)
            centers = sample.mean(1)
            left, _, right = np.linalg.svd(local.T @ (sample - centers[:, None, :]))
            left[:, :, -1] *= np.linalg.det(left @ right)[:, None]
            rotation = left @ right
            chunk = poses[first:first + len(sample), part]
            chunk[:, :4] = Rotation.from_matrix(rotation.transpose(0, 2, 1)).as_quat()
            chunk[:, 4:] = centers
            packed_rotation = Rotation.from_quat(chunk[:, :4]).as_matrix().transpose(0, 2, 1)
            delta = local.astype("f4") @ packed_rotation + chunk[:, None, 4:] - sample
            max_error = max(max_error, np.linalg.norm(delta, axis=2).max())
        tris = body_faces[part_ids[body_faces[:, 0]] == part]
        tris = np.searchsorted(ids, tris)
        points = local[tris]
        signed_volume = np.einsum(
            "ij,ij->i", points[:, 0], np.cross(points[:, 1], points[:, 2])
        ).sum()
        if signed_volume < 0:
            tris = tris[:, [0, 2, 1]]
            points = local[tris]
        append_tree(nodes, points, part)
        if part == 18:  # The scene renderer already draws the ground.
            continue
        normals = np.cross(points[:, 1] - points[:, 0], points[:, 2] - points[:, 0])
        if part >= 9:
            # Duplicate corners on the tabletop and gripper pads for flat box faces.
            positions = points.reshape(-1, 3)
            normals = np.repeat(normals, 3, axis=0)
            indices = np.arange(len(positions))
        else:
            positions = local
            face_normals = normals
            normals = np.zeros_like(local)
            for corner in range(3):
                np.add.at(normals, tris[:, corner], face_normals)
            indices = tris.ravel()
        normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-12)
        render_parts.append(np.column_stack((positions, normals, np.full(len(positions), part))))
        group = 2 if part == 17 else int(part in (0, 2, 4, 6) or part >= 9)
        groups[group].extend(render_vertex_count + indices)
        render_vertex_count += len(positions)
    if max_error > 2e-6:
        raise ValueError(f"Non-rigid body motion: maximum error {max_error:g} m")
    attrs = np.concatenate(render_parts).astype("<f4")
    sizes = list(map(len, groups))
    header = [
        int.from_bytes(b"NDFR", "little"), 1, len(rest), len(faces), len(attrs),
        count, len(sequence), fps, len(nodes), *sizes,
    ]
    with output.open("wb") as f:
        for data in (np.array(header, "<u4"), rest, faces, attrs,
                     np.array(np.concatenate(groups), "<u4"), np.array(nodes, "<f4"), poses):
            f.write(data.tobytes())
    print(f"{len(sequence)} frames, {count} bodies, {output.stat().st_size:,} bytes, "
          f"maximum reconstructed vertex error {max_error:.2g} m")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("case", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    pack(args.case, args.output)
