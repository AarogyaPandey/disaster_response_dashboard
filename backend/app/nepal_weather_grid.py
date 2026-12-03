"""Generalized Nepal display mask and national-scale weather sampling grid.

The display outline is a small-scale Natural Earth representation, not an official
administrative boundary. Do not use it for claims about disputed boundaries.
"""
from __future__ import annotations
from functools import lru_cache
from shapely.geometry import Polygon, Point, box, mapping

NEPAL_OUTLINE = (
    (88.120441,27.876542),(88.043133,27.445819),(88.174804,26.810405),
    (88.060238,26.414615),(87.227472,26.397898),(86.024393,26.630985),
    (85.251779,26.726198),(84.675018,27.234901),(83.304249,27.364506),
    (81.999987,27.925479),(81.057203,28.416095),(80.088425,28.79447),
    (80.476721,29.729865),(81.111256,30.183481),(81.525804,30.422717),
    (82.327513,30.115268),(83.337115,29.463732),(83.898993,29.320226),
    (84.234580,28.839894),(85.011638,28.642774),(85.823320,28.203576),
    (86.954517,27.974262),(88.120441,27.876542)
)

@lru_cache(maxsize=1)
def national_sampling() -> tuple[tuple[dict, ...], dict]:
    shape = Polygon(NEPAL_OUTLINE)
    sites = []
    # ~70 weather sampling points across Nepal rather than pretending provider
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
