import asyncio
import io
import json
from types import SimpleNamespace
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient
from pydantic import ValidationError
from slowapi.errors import RateLimitExceeded

from app.api.v1 import directions
from app.middleware.rate_limiter import limiter, rate_limit_exceeded_handler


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


def request_route():
    report = SimpleNamespace(latitude=14.66, longitude=120.96)
    origin = directions.RouteOrigin(latitude=14.65, longitude=120.96)
    return asyncio.run(directions.route_for_report(report, origin))


@pytest.mark.parametrize("key", ["", "  \n"])
def test_missing_configuration_skips_provider(monkeypatch, key):
    monkeypatch.setattr(directions.settings, "GEOAPIFY_ROUTING_KEY", key)
    monkeypatch.setattr(directions, "fetch_route", lambda *_: pytest.fail("Unexpected routing request"))
    with pytest.raises(HTTPException) as error:
        request_route()
    assert error.value.status_code == 503
    assert error.value.detail["code"] == "directions_configuration"


@pytest.mark.parametrize("upstream,status", [(401, 503), (403, 503), (429, 429), (404, 404), (500, 502)])
def test_provider_failure_is_sanitized(monkeypatch, caplog, upstream, status):
    def reject(url, timeout):
        raise HTTPError(url, upstream, "private-token", {}, None)

    monkeypatch.setattr(directions, "urlopen", reject)
    monkeypatch.setattr(directions.settings, "GEOAPIFY_ROUTING_KEY", "private-token")
    with pytest.raises(HTTPException) as error:
        request_route()
    assert error.value.status_code == status
    if status == 503:
        assert error.value.detail["code"] == "directions_configuration"
    for sensitive in ("private-token", "14.65", "120.96"):
        assert sensitive not in str(error.value.detail) + caplog.text


def test_trimmed_key_stays_on_server(monkeypatch):
    def respond(origin, destination, key):
        assert key == "fixture"
        return {"mode": origin.mode}

    monkeypatch.setattr(directions.settings, "GEOAPIFY_ROUTING_KEY", " fixture\n")
    monkeypatch.setattr(directions, "fetch_route", respond)
    response = request_route()
    assert response.headers["cache-control"] == "no-store"
    assert json.loads(response.body) == {"mode": "drive"}


def test_local_routing_limit_returns_retry_after():
    app = FastAPI()
    app.add_exception_handler(RateLimitExceeded, rate_limit_exceeded_handler)

    @app.post("/test-route")
    @limiter.limit("1/minute")
    async def limited_route(request: Request):
        return {"ok": True}

    with TestClient(app) as client:
        assert client.post("/test-route").status_code == 200
        response = client.post("/test-route")
    assert response.status_code == 429
    assert 1 <= int(response.headers["Retry-After"]) <= 60
    assert response.json()["retry_after"] == response.headers["Retry-After"]
