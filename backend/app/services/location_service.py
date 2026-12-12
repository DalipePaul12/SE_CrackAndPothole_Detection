"""Authoritative jurisdiction checks for report coordinates."""
from __future__ import annotations

import json

from fastapi import HTTPException
from app.models.admin_settings import AdminSettings
from pathlib import Path

from shapely.geometry import Point, shape

_BOUNDARY_PATH = Path(__file__).resolve().parent.parent / "data" / "malabon_boundary.geojson"

with _BOUNDARY_PATH.open("r", encoding="utf-8") as boundary_file:
    _boundary_payload = json.load(boundary_file)

_MALABON_BOUNDARY = shape(_boundary_payload["features"][0]["geometry"])


def is_inside_malabon(latitude: float, longitude: float) -> bool:
    """Return True when (latitude, longitude) falls inside Malabon's boundary."""
    return _MALABON_BOUNDARY.covers(Point(longitude, latitude))


# NCR city polygons from faeldon/philippines-json-maps (see ncr_cities.LICENSE).
with _BOUNDARY_PATH.with_name("ncr_cities.json").open(encoding="utf-8") as source:
    CITY_BOUNDARIES = {name: shape(geometry) for name, geometry in json.load(source).items()}
CITY_BOUNDARIES["Malabon"] = _MALABON_BOUNDARY


def enforce_report_city(settings, latitude, longitude):
    if settings and settings.restrict_location:
        city = settings.report_city
        if not CITY_BOUNDARIES[city].covers(Point(longitude, latitude)):
            raise HTTPException(422, detail={
                "stage": "location", "status": "fail", "reason": "out_of_bounds",
                "message": f"Reports are currently limited to {city}. This location is outside its boundary.",
            })


async def check_upload_city(db, user, report):
    if user.role.value == "citizen":
        enforce_report_city(await db.get(AdminSettings, 1), report.latitude, report.longitude)
