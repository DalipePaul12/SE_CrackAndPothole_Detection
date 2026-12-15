import io
import json
from urllib.parse import parse_qs, urlsplit

import pytest
from pydantic import ValidationError

from app.api.v1 import directions


@pytest.mark.parametrize("options, expected", [({}, "drive"), ({"mode": "walk"}, "walk")])
def test_routing_mode_and_steps(monkeypatch, options, expected):
    origin = directions.RouteOrigin(latitude=14.65, longitude=120.96, **options)

    def respond(url, timeout):
        params = parse_qs(urlsplit(url).query)
        assert params["mode"] == [expected]
        assert params["waypoints"] == ["14.65,120.96|14.66,120.96"]
        feature = {
            "geometry": {"type": "LineString", "coordinates": [[120.96, 14.65], [120.96, 14.66]]},
            "properties": {
                "distance": 1112, "time": 900,
                "legs": [{"steps": [{"from_index": 0, "instruction": {"text": "Head north"}}]}],
            },
        }
        return io.StringIO(json.dumps({"features": [feature]}))

    monkeypatch.setattr(directions, "urlopen", respond)
    route = directions.fetch_route(origin, (14.66, 120.96), "fixture")
    assert route["mode"] == expected
    assert route["duration"] == 900
    assert route["steps"] == [{"index": 0, "text": "Head north"}]


def test_rejects_unsupported_routing_mode():
    with pytest.raises(ValidationError):
        directions.RouteOrigin(latitude=14.65, longitude=120.96, mode="transit")
