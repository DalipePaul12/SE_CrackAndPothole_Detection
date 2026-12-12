from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.services.location_service import enforce_report_city


MANILA = (14.5896, 120.9816)
MALABON = (14.66, 120.96)


@pytest.mark.parametrize("city,inside,outside", [
    ("Manila", MANILA, MALABON),
    ("Malabon", MALABON, MANILA),
])
def test_city_policy(city, inside, outside):
    settings = SimpleNamespace(report_city=city, restrict_location=True)
    enforce_report_city(settings, *inside)
    with pytest.raises(HTTPException) as error:
        enforce_report_city(settings, *outside)
    assert error.value.status_code == 422
    assert city in error.value.detail["message"]
    settings.restrict_location = False
    enforce_report_city(settings, *outside)
