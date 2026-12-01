"""Build the desktop exterior from the author's extracted Sketchfab glTF (Python + NumPy).

    python art/import_tiangong.py art/source/tianGong/scene.gltf

The author's glTF has one primitive per leaf. Bake its node transforms, retain
every indexed triangle, and group by owner and material for desktop rendering.
"""
import argparse
from collections import defaultdict
from dataclasses import dataclass
from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import struct

import numpy as np


ROOT = Path(__file__).resolve().parents[1]
SOURCE_HASH = "6f383456d978bb750557d034034a97509d677f63645280574d890e92938db9dd"
BINARY_HASH = "9aa64cdee50e2399bdf774cac028bebb0c70cbfab2180836cdc4020a28b9fcbf"
SOURCE_URL = "https://sketchfab.com/3d-models/tiangong-aca22b1dd6d242c1ae7b88de2f483b77"
# The original +Z runs aft to forward. Its -Y points toward the nadir ship.
Y_UP = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]])
HALF = 2.0 ** -0.5
ROTATIONS = {
    "Forward": [-HALF, 0, 0, HALF], "Aft": [HALF, 0, 0, HALF],
    "WentianSide": [0, -HALF, 0, HALF], "MengtianSide": [0, HALF, 0, HALF],
    "Nadir": [0, 0, 0, 1],
}
CRAFT_FILES = {
    "Shenzhou14": "tiangong-shenzhou-nadir.glb",
    "Shenzhou15": "tiangong-shenzhou-forward.glb", "Tianzhou5": "tiangong-tianzhou.glb",
}


@dataclass
class Leaf:
    node: int
    material: int
    positions: np.ndarray
    normals: np.ndarray
    triangles: np.ndarray
    uv: np.ndarray | None


class Original:
    def __init__(self, path):
        description = path.read_bytes()
        if sha256(description).hexdigest() != SOURCE_HASH:
            raise ValueError("Expected the original April 2024 tianGong glTF export")
        self.folder = path.parent
        self.doc = json.loads(description)
        self.binary = (path.parent / self.doc["buffers"][0]["uri"]).read_bytes()
        if sha256(self.binary).hexdigest() != BINARY_HASH:
            raise ValueError("Original geometry checksum mismatch; re-extract scene.bin")
        self.leaves = {}
        for node in self.doc["scenes"][0]["nodes"]:
            self.walk(node, np.eye(4))

    def read(self, index):
        acc = self.doc["accessors"][index]
        view = self.doc["bufferViews"][acc["bufferView"]]
        dtype = np.dtype({5125: "<u4", 5126: "<f4"}[acc["componentType"]])
        width = {"VEC3": 3, "VEC2": 2, "SCALAR": 1}[acc["type"]]
        return np.ndarray(
            (acc["count"], width), dtype, self.binary,
            offset=view.get("byteOffset", 0) + acc.get("byteOffset", 0),
            strides=(view.get("byteStride", width * dtype.itemsize), dtype.itemsize),
        )

    def walk(self, index, parent):
        node = self.doc["nodes"][index]
        if "matrix" in node:
            local = np.array(node["matrix"]).reshape(4, 4).T
        else:
            x, y, z, w = node.get("rotation", [0, 0, 0, 1])
            rotation = np.array([
                [1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
                [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
                [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)],
            ])
            local = np.eye(4)
            local[:3, :3] = rotation @ np.diag(node.get("scale", [1, 1, 1]))
            local[:3, 3] = node.get("translation", [0, 0, 0])
        world = parent @ local
        if "mesh" in node:
            prim, = self.doc["meshes"][node["mesh"]]["primitives"]
            attrs = prim["attributes"]
            positions = self.read(attrs["POSITION"]) @ world[:3, :3].T + world[:3, 3]
            normals = self.read(attrs["NORMAL"]) @ np.linalg.inv(world[:3, :3])
            triangles = self.read(prim["indices"]).reshape(-1, 3)
            if np.linalg.det(world[:3, :3]) < 0:
                triangles = triangles[:, [0, 2, 1]]
            material = self.doc["materials"][prim["material"]].get("pbrMetallicRoughness", {})
            uv = self.read(attrs["TEXCOORD_0"]) if "baseColorTexture" in material else None
            self.leaves[index] = Leaf(index, prim["material"], positions, normals, triangles, uv)
        for child in node.get("children", []):
            self.walk(child, world)


def owner(node):
    if node <= 244 or node == 598:
        return "Mengtian"
    if node <= 507:
        return "Wentian"
    if node <= 596:
        return "Tianzhou5"
    if node <= 738:
        return "Shenzhou14"
    if node <= 878:
        return "Shenzhou15"
    return "Tianhe"


def is_wing(leaf):
    part = owner(leaf.node)
    if part in ("Wentian", "Mengtian"):
        # All laboratory blanket strips, conductors and masts span the
        # transverse line through the mount. Hull hardware stays within it.
        return leaf.positions[:, 2].min() < -0.1 or leaf.positions[:, 2].max() > 1.0
    if part == "Tianhe":
        return 1198 <= leaf.node <= 1212 or 1224 <= leaf.node <= 1240
    if part == "Tianzhou5":
        return leaf.material in (25, 26, 27)
    return leaf.material in (35, 36, 37)


# The contact annuli occupy thin planar bands on material-separated source
# leaves. Guide petals project past these planes and are kept on the shell.
RINGS = {
    "Aft": (932, 2, -2.151), "Forward": (933, 2, .707),
    "WentianSide": (932, 0, -.299), "MengtianSide": (932, 0, .305),
    "Nadir": (932, 1, -.3045), "WentianDock": (487, 0, -.300),
    "MengtianDock": (244, 0, .298), "Shenzhou14Dock": (736, 1, -.302),
    "Shenzhou15Dock": (876, 2, .711), "Tianzhou5Dock": (513, 2, -2.150),
}


def measure_rings(original):
    centers, masks = {}, defaultdict(dict)
    for name, (index, axis, coordinate) in RINGS.items():
        leaf = original.leaves[index]
        tri = leaf.positions[leaf.triangles]
        normal = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
        area = np.linalg.norm(normal, axis=1)
        mask = ((np.abs(tri[:, :, axis].mean(axis=1) - coordinate) < .0014)
                & (np.abs(normal[:, axis]) > .97 * area) & (area > 1e-10))
        points = tri[mask].reshape(-1, 3)
        if len(points) < 250:
            raise ValueError(f"Missing original contact annulus {name}")
        centers[name] = (points.min(axis=0) + points.max(axis=0)) / 2
        masks[index][name] = mask
    return centers, masks


# Longitudinal axis, full hull length (including docking guides), largest
# cylinder diameter, and an original unoccluded cylinder used to measure it.
BODIES = {
    "Tianhe": (2, 16.60, 4.20, 935), "Wentian": (0, 17.90, 4.20, 379),
    "Mengtian": (0, 17.88, 4.20, 179), "Shenzhou14": (1, 9.00, 2.80, 600),
    "Shenzhou15": (2, 9.00, 2.80, 740), "Tianzhou5": (2, 10.60, 3.35, 531),
}


class Calibration:
    def __init__(self, original, name, centers):
        part = [leaf for leaf in original.leaves.values() if owner(leaf.node) == name]
        body = [leaf.positions for leaf in part if not is_wing(leaf)]
        self.low = np.min([points.min(axis=0) for points in body], axis=0)
        high = np.max([points.max(axis=0) for points in body], axis=0)
        axis, length, diameter, reference = BODIES[name]
        envelope = np.ptp(original.leaves[reference].positions, axis=0)
        transverse = np.delete(envelope, axis).max()
        self.body_scale = np.full(3, diameter / transverse)
        self.body_scale[axis] = length / (high[axis] - self.low[axis])
        if name == "Tianhe":
            self.origin = centers["Aft"].copy()
            self.origin[2] = self.low[2]
        else:
            self.origin = centers[name + "Dock"]

        # Preserve each wing as a rigidly oriented, uniformly scaled copy.
        # Locate the inboard mast ends from the original vertices on each
        # side of the gap, then register those ends on the calibrated hull.
        wing = np.concatenate([leaf.positions for leaf in part if is_wing(leaf)])
        self.span_axis = span = 2 if name in ("Wentian", "Mengtian") else 0
        ends = [wing[:, span].min(), wing[:, span].max()]
        self.split = sum(ends) / 2
        self.hinges = []
        for side in (0, 1):
            half = wing[(wing[:, span] > self.split) == bool(side)]
            edge = half[:, span].min() if side else half[:, span].max()
            tip = half[np.abs(half[:, span] - edge) <= .002]
            self.hinges.append((tip.min(axis=0) + tip.max(axis=0)) / 2)
        # Full-extension engineering references: spacechina.com/n2014789/n2414549/c3587891/content.html
        # and xinhuanet.com/tech/20221101/f97b72f5a171467ca0fed7519ad4067e/c.html.
        # The laboratory wings reach about 27 m each when deployed. The
        # spacecraft figures are full tip-to-tip spans (include the hull).
        # No separate published size is used for Tianhe's wings.
        wing_length = {"Wentian": 27., "Mengtian": 27.}.get(name)
        full_span = {"Shenzhou14": 16.91, "Shenzhou15": 16.91, "Tianzhou5": 14.9}.get(name)
        if full_span is not None:
            joint_gap = (self.hinges[1][span] - self.hinges[0][span]) * self.body_scale[span]
            wing_length = (full_span - joint_gap) / 2
        self.wing_scale = [
            wing_length / abs(end-hinge[span]) if wing_length else diameter / transverse
            for end, hinge in zip(ends, self.hinges)
        ]

    def body_points(self, points):
        return ((points - self.origin) * self.body_scale) @ Y_UP.T

    def apply(self, leaf):
        if is_wing(leaf):
            sides = leaf.positions[:, self.span_axis] > self.split
            if np.any(np.ptp(sides.astype(int)[leaf.triangles], axis=1)):
                raise ValueError("Wing geometry unexpectedly bridges its two independent roots")
            positions = np.empty_like(leaf.positions)
            for side, (hinge, scale) in enumerate(zip(self.hinges, self.wing_scale)):
                mask = sides == bool(side)
                positions[mask] = ((leaf.positions[mask] - hinge) * scale @ Y_UP.T
                                   + self.body_points(hinge))
            normals = leaf.normals.copy()
        else:
            positions = self.body_points(leaf.positions)
            normals = leaf.normals / self.body_scale
        normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-12)
        return positions.astype("<f4"), (normals @ Y_UP.T).astype("<f4")


class Glb:
    def __init__(self, original):
        self.original = original
        self.binary = bytearray()
        self.material_ids = {}
        self.doc = {
            "asset": {"version": "2.0", "generator": "Tiangong desktop importer",
                      "copyright": "tianGong by w29572227 (CC BY 4.0)",
                      "extras": {"source": SOURCE_URL, "license": "CC BY 4.0",
                                 "licenseURL": "https://creativecommons.org/licenses/by/4.0/",
                                 "changes": "Batched by material and vehicle, dimensioned hulls and solar arrays, registered original docking rings."}},
            "scene": 0, "scenes": [{"nodes": []}], "nodes": [], "meshes": [],
            "materials": [], "bufferViews": [], "accessors": [],
        }
        self.triangles = 0

    def node(self, name, parent=None, **properties):
        index = len(self.doc["nodes"])
        self.doc["nodes"].append({"name": name, **properties})
        if parent is None:
            self.doc["scenes"][0]["nodes"].append(index)
        else:
            self.doc["nodes"][parent].setdefault("children", []).append(index)
        return index

    def view(self, payload):
        self.binary.extend(bytes(-len(self.binary) % 4))
        view = {"buffer": 0, "byteOffset": len(self.binary), "byteLength": len(payload)}
        self.binary.extend(payload)
        self.doc["bufferViews"].append(view)
        return len(self.doc["bufferViews"]) - 1

    def accessor(self, array, kind, component, bounds=False):
        desc = {"bufferView": self.view(array.tobytes()), "count": len(array),
                "type": kind, "componentType": component}
        if bounds:
            desc.update(min=array.min(axis=0).tolist(), max=array.max(axis=0).tolist())
        self.doc["accessors"].append(desc)
        return len(self.doc["accessors"]) - 1

    def material(self, index):
        if index not in self.material_ids:
            material = self.original.doc["materials"][index]
            self.material_ids[index] = len(self.doc["materials"])
            self.doc["materials"].append(material)
            if "baseColorTexture" in material.get("pbrMetallicRoughness", {}) and "images" not in self.doc:
                image, = self.original.doc["images"]
                payload = (self.original.folder / image["uri"]).read_bytes()
                self.doc["images"] = [{"name": "Original flag and agency markings",
                                       "bufferView": self.view(payload), "mimeType": "image/png"}]
                for key in ("textures", "samplers"):
                    self.doc[key] = self.original.doc[key]
        return self.material_ids[index]

    def part(self, label, parent, batches):
        primitives = []
        for material, chunks in sorted(batches.items()):
            for chunk in chunks:
                positions = np.concatenate(chunk.positions)
                attributes = {"POSITION": self.accessor(positions, "VEC3", 5126, True),
                              "NORMAL": self.accessor(np.concatenate(chunk.normals), "VEC3", 5126)}
                if chunk.uv:
                    attributes["TEXCOORD_0"] = self.accessor(np.concatenate(chunk.uv), "VEC2", 5126)
                inds = np.concatenate(chunk.indices).reshape(-1)
                self.triangles += len(inds) // 3
                primitives.append({"attributes": attributes, "indices": self.accessor(inds, "SCALAR", 5123),
                                   "material": self.material(material), "mode": 4})
        # Use a distinct group for semantic lookup and a set of draw primitives
        # below it. Three.js maps single/multiple-primitive meshes differently.
        group = self.node(label, parent)
        mesh = len(self.doc["meshes"])
        self.doc["meshes"].append({"name": label + "_geometry", "primitives": primitives})
        self.node(label + "_surface", group, mesh=mesh)

    def save(self, path):
        self.binary.extend(bytes(-len(self.binary) % 4))
        self.doc["buffers"] = [{"byteLength": len(self.binary)}]
        desc = json.dumps(self.doc, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode()
        desc += b" " * (-len(desc) % 4)
        total = len(self.binary) + len(desc) + 28
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("wb") as out:
            out.write(struct.pack("<4sIII4s", b"glTF", 2, total, len(desc), b"JSON"))
            out.write(desc)
            out.write(struct.pack("<I4s", len(self.binary), b"BIN\0"))
            out.write(self.binary)
        print(f"{path.name}: {self.triangles:,} triangles; {total:,} bytes")


class Batch:
    def __init__(self):
        self.count = 0
        self.positions, self.normals, self.uv, self.indices = [], [], [], []

    def add(self, positions, normals, uv, indices):
        self.positions.append(positions)
        self.normals.append(normals)
        if uv is not None:
            self.uv.append(uv)
        self.indices.append((indices + self.count).astype("<u2"))
        self.count += len(positions)


def collect(original, name, calibration, rim_masks):
    groups = defaultdict(lambda: defaultdict(list))
    for index, leaf in original.leaves.items():
        if owner(index) != name:
            continue
        positions, normals = calibration.apply(leaf)
        ids = leaf.triangles
        remaining = np.ones(len(ids), dtype=bool)
        sections = []
        for ring_name, mask in rim_masks.get(index, {}).items():
            label = "Rim_Dock" if name in CRAFT_FILES else "Rim_" + ring_name
            sections.append((label, mask))
            remaining &= ~mask
        if is_wing(leaf):
            label = "Part_arrays" if name in CRAFT_FILES else "Part_" + name.lower() + "_arrays"
        elif name in CRAFT_FILES:
            label = "Part_body"
        elif name == "Tianhe":
            # A single original primitive spans both cylinders, the docking
            # sphere and its neck. Split on triangle ownership at the neck.
            hub = leaf.positions[ids][:, :, 2].mean(axis=1) > .085
            sections.append(("Part_hub", hub & remaining))
            remaining &= ~hub
            label = "Part_tianhe"
        else:
            label = "Part_" + name.lower()
        sections.append((label, remaining))
        for label, mask in sections:
            if not np.any(mask):
                continue
            if np.all(mask):
                subset = np.arange(len(positions))
                triangles = ids
            else:
                subset, inverse = np.unique(ids[mask].ravel(), return_inverse=True)
                triangles = inverse.reshape(-1, 3)
            if len(subset) > 65535:
                raise ValueError("Source primitive exceeds the original 16-bit vertex budget")
            chunks = groups[label][leaf.material]
            if not chunks or chunks[-1].count + len(subset) > 65535:
                chunks.append(Batch())
            uv = leaf.uv[subset] if leaf.uv is not None else None
            chunks[-1].add(positions[subset], normals[subset], uv, triangles)
    return groups


def write_assets(path, output, presets_file):
    original = Original(path)
    centers, rim_masks = measure_rings(original)
    sizes = {name: Calibration(original, name, centers) for name in BODIES}
    station = Glb(original)
    root = station.node("Station")
    ports = {p: sizes["Tianhe"].body_points(centers[p]).tolist() for p in ROTATIONS}

    for name in BODIES:
        if name in CRAFT_FILES:
            writer = Glb(original)
            group = writer.node(name + "_exterior")
        else:
            writer = station
            translation = ports[name + "Side"] if name != "Tianhe" else [0, 0, 0]
            group = station.node(name, root, translation=translation)
        for label, batches in collect(original, name, sizes[name], rim_masks).items():
            writer.part(label, group, batches)
        if name == "Tianhe":
            for label, position in ports.items():
                station.node("Port_" + label, group, translation=position, rotation=ROTATIONS[label])
        if name in CRAFT_FILES:
            writer.save(output / "visitors" / CRAFT_FILES[name])
    station.save(output / "tiangong-t.glb")

    # Persist the same calibration for standalone consumers of the three
    # dated teaching presets, including the pre-transposition forward pose.
    presets = json.loads(presets_file.read_text(encoding="utf-8"))
    for layout, modules in presets.items():
        for name in ("Wentian", "Mengtian"):
            modules[name]["translation"] = ports["Forward" if layout == "inline" and name == "Wentian" else name + "Side"]
    (output / "presets.json").write_text(json.dumps(presets, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def build(path, output):
    output.mkdir(parents=True, exist_ok=True)
    presets = ROOT / "web" / "public" / "tiangong" / "presets.json"
    # Finish and validate generation before replacing the current assets.
    # Keep staging on the same volume so individual replacements are atomic.
    with TemporaryDirectory(dir=output.parent) as temp:
        stage = Path(temp)
        write_assets(path, stage, presets)
        for item in stage.rglob("*"):
            if item.is_file():
                destination = output / item.relative_to(stage)
                destination.parent.mkdir(parents=True, exist_ok=True)
                item.replace(destination)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("gltf", type=Path)
    parser.add_argument("--output", type=Path, default=ROOT / "web" / "public" / "tiangong")
    args = parser.parse_args()
    build(args.gltf, args.output)
