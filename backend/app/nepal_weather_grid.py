"""Generalized Nepal display mask and national-scale weather sampling grid.

The display outline is a small-scale Natural Earth representation, not an official
administrative boundary. Do not use it for claims about disputed boundaries.
"""
from __future__ import annotations
from functools import lru_cache
from shapely.geometry import Point, box, mapping
from .admin import nepal_shape

@lru_cache(maxsize=1)
def national_sampling() -> tuple[tuple[dict, ...], dict]:
    shape = nepal_shape()
    sites = []
    # ~70 weather sampling points inside repository province union, not pretending provider
    # outputs form a native continuous national raster.
    row = 0
    latitude = 26.50
    while latitude <= 30.48:
        col = 0
        longitude = 80.25
        while longitude <= 88.22:
            if shape.covers(Point(longitude, latitude)):
                sites.append({
                    "id": f"npl-{row:02d}-{col:02d}",
                    "latitude": round(latitude, 4),
                    "longitude": round(longitude, 4)
                })
            longitude += 0.5
            col += 1
        latitude += 0.4
        row += 1

    cells = []
    # Nepal-mask polygons at ~22 km display resolution; values are IDW
    # approximations from weather samples, NOT numerical weather model grid.
    step = 0.22
    lat = 26.3
    while lat < 30.65:
        lon = 80.0
        while lon < 88.45:
            clipped = shape.intersection(box(lon, lat, lon+step, lat+step))
            if not clipped.is_empty and clipped.area > 0.000001:
                cells.append({
                    "type": "Feature",
                    "geometry": mapping(clipped),
                    "properties": {
                        "longitude": round(lon+step/2, 5),
                        "latitude": round(lat+step/2, 5)
                    }
                })
            lon += step
        lat += step
    return tuple(sites), {"type":"FeatureCollection", "features": cells}
