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

from .catalog import BASE, CLASS_COLORS

RASTER = BASE / "susceptibility_class_2026_30m.tif"
MERCATOR_MAX = 20037508.342789244
TILE_SIZE = 256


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
