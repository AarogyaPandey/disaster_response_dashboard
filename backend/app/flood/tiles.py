"""On-demand transparent Web Mercator raster tiles from the 2026 XGBoost class raster.

The source stays in its original EPSG:32645 georeferenced 30 m grid.
Only the 256 x 256 destination tile is reprojected (nearest-neighbor for
categorical classes); no global tile pyramid is held in RAM.
"""
from __future__ import annotations

from functools import lru_cache
from io import BytesIO
from math import pi

import numpy as np
from PIL import Image
import rasterio
from rasterio.enums import Resampling
from rasterio.transform import from_bounds
from rasterio.warp import reproject, transform_bounds

from .catalog import BASE, CLASS_COLORS, PREDICTOR_DEFINITIONS

RASTER = BASE / "susceptibility_class_2026_30m.tif"
MERCATOR_MAX = 20037508.342789244
TILE_SIZE = 256
PREDICTOR_DIR = BASE / "predictors"


@lru_cache(maxsize=1)
def model_bounds() -> list[float]:
    with rasterio.open(RASTER) as src:
        if src.crs is None or src.count != 1:
            raise ValueError("Susceptibility GeoTIFF requires one georeferenced band")
        return [round(float(v), 6) for v in transform_bounds(
            src.crs, "EPSG:4326", *src.bounds, densify_pts=21)]


def tile_bounds(z: int, x: int, y: int) -> tuple[float, float, float, float]:
    if not 0 <= z <= 19 or not (0 <= x < 2**z and 0 <= y < 2**z):
        raise ValueError("Invalid XYZ tile coordinates")
    side = 2 * MERCATOR_MAX / (2**z)
    west = -MERCATOR_MAX + x*side
    east = west + side
    north = MERCATOR_MAX - y*side
    south = north - side
    return west, south, east, north


def colorize(classes: np.ndarray, opacity: int = 218) -> np.ndarray:
    """0, out-of-domain and unknown classes are transparent."""
    rgba = np.zeros((*classes.shape, 4), dtype=np.uint8)
    for class_id, definition in CLASS_COLORS.items():
        mask = classes == class_id
        rgb = tuple(bytes.fromhex(definition["color"].lstrip("#")))
        rgba[mask] = (*rgb, opacity)
    return rgba


@lru_cache(maxsize=32)
def predictor_scale(name: str) -> tuple[float, float]:
    definition = PREDICTOR_DEFINITIONS[name]
    with rasterio.open(PREDICTOR_DIR / definition["file"]) as src:
        if src.crs is None or src.count != 1:
            raise ValueError(f"Invalid predictor GeoTIFF: {name}")
        if definition.get("categories"):
            return (0.0, 0.0)
        sampled = src.read(
            1,
            masked=True,
            out_shape=(min(src.height, 500), min(src.width, 500)),
            resampling=Resampling.nearest,
        )
    values = sampled.compressed()
    values = values[np.isfinite(values)]
    if not values.size:
        raise ValueError(f"Predictor has no valid data: {name}")
    lower, upper = np.percentile(values, [2, 98])
    if lower >= upper:
        raise ValueError(f"Predictor has no display range: {name}")
    return float(lower), float(upper)


def predictor_catalog() -> list[dict]:
    result = []
    for name, definition in PREDICTOR_DEFINITIONS.items():
        path = PREDICTOR_DIR / definition["file"]
        if not path.is_file():
            raise OSError(f"Predictor raster unavailable: {name}")
        if definition.get("categories"):
            lower = upper = None
        else:
            lower, upper = predictor_scale(name)
        result.append(
            {
                "id": name,
                "label": definition["label"],
                "units": definition["units"],
                "description": definition["description"],
                "min": lower,
                "max": upper,
                "palette": definition.get("palette", []),
                "categories": definition.get("categories", []),
            }
        )
    return result


def _interpolate_palette(values: np.ndarray, colors: list[str], lower: float, upper: float) -> np.ndarray:
    rgba = np.zeros((*values.shape, 4), dtype=np.uint8)
    valid = np.isfinite(values)
    if not valid.any():
        return rgba
    stops = np.linspace(lower, upper, len(colors))
    clipped = np.clip(values[valid], lower, upper)
    for channel in range(3):
        component = np.array(
            [int(color[1 + channel * 2 : 3 + channel * 2], 16) for color in colors],
            dtype=np.float64,
        )
        rgba[..., channel][valid] = np.interp(clipped, stops, component).astype(
            np.uint8
        )
    rgba[..., 3][valid] = 220
    return rgba


@lru_cache(maxsize=512)
def render_tile(z: int, x: int, y: int) -> bytes:
    bounds = tile_bounds(z,x,y)
    sample = np.zeros((TILE_SIZE,TILE_SIZE), dtype=np.uint8)
    with rasterio.open(RASTER) as src:
        if src.crs is None or src.count != 1:
            raise ValueError("Invalid model GeoTIFF")
        raster_web_bounds = transform_bounds(src.crs, "EPSG:3857", *src.bounds, densify_pts=21)
        if (raster_web_bounds[2] <= bounds[0] or raster_web_bounds[0] >= bounds[2] or
                raster_web_bounds[3] <= bounds[1] or raster_web_bounds[1] >= bounds[3]):
            # Outside research domain: send transparent PNG rather than a false zero-value layer.
            output = colorize(sample)
        else:
            reproject(
                source=rasterio.band(src,1),
                destination=sample,
                src_transform=src.transform,
                src_crs=src.crs,
                src_nodata=src.nodata,
                dst_transform=from_bounds(*bounds,TILE_SIZE,TILE_SIZE),
                dst_crs="EPSG:3857",
                dst_nodata=0,
                resampling=Resampling.nearest
            )
            output = colorize(sample)
    buffer = BytesIO()
    Image.fromarray(output, "RGBA").save(buffer, format="PNG", optimize=True)
    return buffer.getvalue()


@lru_cache(maxsize=512)
def render_predictor_tile(name: str, z: int, x: int, y: int) -> bytes:
    definition = PREDICTOR_DEFINITIONS[name]
    bounds = tile_bounds(z, x, y)
    source_path = PREDICTOR_DIR / definition["file"]
    with rasterio.open(source_path) as src:
        if src.crs is None or src.count != 1:
            raise ValueError(f"Invalid predictor GeoTIFF: {name}")
        raster_web_bounds = transform_bounds(
            src.crs, "EPSG:3857", *src.bounds, densify_pts=21
        )
        outside = (
            raster_web_bounds[2] <= bounds[0]
            or raster_web_bounds[0] >= bounds[2]
            or raster_web_bounds[3] <= bounds[1]
            or raster_web_bounds[1] >= bounds[3]
        )
        if definition.get("categories"):
            sample = np.zeros((TILE_SIZE, TILE_SIZE), dtype=np.uint8)
            if not outside:
                reproject(
                    source=rasterio.band(src, 1),
                    destination=sample,
                    src_transform=src.transform,
                    src_crs=src.crs,
                    src_nodata=src.nodata,
                    dst_transform=from_bounds(*bounds, TILE_SIZE, TILE_SIZE),
                    dst_crs="EPSG:3857",
                    dst_nodata=0,
                    resampling=Resampling.nearest,
                )
            output = np.zeros((*sample.shape, 4), dtype=np.uint8)
            for category in definition["categories"]:
                rgb = tuple(bytes.fromhex(category["color"].lstrip("#")))
                output[sample == category["value"]] = (*rgb, 220)
        else:
            sample = np.full((TILE_SIZE, TILE_SIZE), np.nan, dtype=np.float32)
            if not outside:
                reproject(
                    source=rasterio.band(src, 1),
                    destination=sample,
                    src_transform=src.transform,
                    src_crs=src.crs,
                    src_nodata=src.nodata,
                    dst_transform=from_bounds(*bounds, TILE_SIZE, TILE_SIZE),
                    dst_crs="EPSG:3857",
                    dst_nodata=np.nan,
                    resampling=Resampling.bilinear,
                )
            lower, upper = predictor_scale(name)
            output = _interpolate_palette(
                sample, definition["palette"], lower, upper
            )
    buffer = BytesIO()
    Image.fromarray(output, "RGBA").save(buffer, format="PNG", optimize=True)
    return buffer.getvalue()
