"""
Read-only MCP server exposed by the add-on at /mcp (streamable HTTP).
Tools call the existing /trainiq endpoints in-process, so no logic is duplicated.
"""
import json
from typing import Any, Dict, List, Optional

import httpx
from fastapi import FastAPI
from mcp.server.fastmcp import FastMCP
from mcp.server.transport_security import TransportSecuritySettings
from starlette.types import ASGIApp, Receive, Scope, Send

MAX_LIST_ITEMS: int = 120

mcp: FastMCP = FastMCP(
    "VeloDesk",
    instructions=(
        "Read-only access to the VeloDesk cycling training platform: fitness/fatigue (PMC), "
        "FTP and power curve, activities, planned workouts, goals, Eddington number, "
        "visited Dutch municipalities and the Garmin workout library. "
        "Distances are in metres, durations in seconds unless a field name says otherwise."
    ),
    streamable_http_path="/",
    stateless_http=True,
    json_response=True,
    transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False),
)

_app: Optional[FastAPI] = None


def _shrink(value: Any) -> Any:
    if isinstance(value, list):
        items: List[Any] = value
        if len(items) > MAX_LIST_ITEMS:
            step: float = len(items) / MAX_LIST_ITEMS
            items = [items[int(i * step)] for i in range(MAX_LIST_ITEMS)]
        return [_shrink(v) for v in items]
    if isinstance(value, dict):
        return {k: _shrink(v) for k, v in value.items()}
    return value


async def _get(path: str, params: Optional[Dict[str, Any]] = None, shrink: bool = False) -> str:
    if _app is None:
        raise RuntimeError("MCP server is not attached to the application")
    clean: Dict[str, Any] = {k: v for k, v in (params or {}).items() if v is not None}
    transport: httpx.ASGITransport = httpx.ASGITransport(app=_app)
    async with httpx.AsyncClient(transport=transport, base_url="http://velodesk.internal", timeout=60.0) as client:
        response: httpx.Response = await client.get(path, params=clean)
    if response.status_code >= 400:
        detail: str = response.text[:300]
        raise ValueError(f"{path} returned {response.status_code}: {detail}")
    data: Any = response.json()
    payload: Any = _shrink(data) if shrink else data
    return json.dumps(payload, ensure_ascii=False, default=str)


@mcp.tool()
async def get_pmc(days: int = 120) -> str:
    """Performance Management Chart: daily CTL (fitness), ATL (fatigue), TSB (form) and TSS for the last N days."""
    return await _get("/trainiq/analytics/pmc", {"days": max(1, min(days, 1500))})


@mcp.tool()
async def get_pmc_forecast(days: int = 14) -> str:
    """Projected CTL/ATL/TSB for the next N days based on planned workouts."""
    return await _get("/trainiq/analytics/pmc-future", {"days": max(1, min(days, 90))})


@mcp.tool()
async def get_ftp() -> str:
    """Current FTP/CP estimate (CP, W', Pmax, method) plus the configured FTP."""
    return await _get("/trainiq/analytics/ftp")


@mcp.tool()
async def get_ftp_history() -> str:
    """All recorded FTP changes, most recent first."""
    return await _get("/trainiq/ftp-history")


@mcp.tool()
async def get_power_zones() -> str:
    """Power training zones derived from the current FTP."""
    return await _get("/trainiq/analytics/zones")


@mcp.tool()
async def get_power_curve(work_kj: int = 0) -> str:
    """Best power per duration (last 60 days) and the modelled ideal curve. work_kj > 0 gives the fatigued (durability) curve."""
    return await _get("/trainiq/analytics/power-curve", {"work_kj": work_kj})


@mcp.tool()
async def get_weight_history() -> str:
    """Body weight entries, most recent first."""
    return await _get("/trainiq/weight-history")


@mcp.tool()
async def get_activities(
    page: int = 1,
    per_page: int = 20,
    sport_type: Optional[str] = None,
    exclude_commutes: bool = False,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    name: Optional[str] = None,
    min_distance_km: Optional[float] = None,
    max_distance_km: Optional[float] = None,
    min_duration_min: Optional[float] = None,
    min_tss: Optional[float] = None,
    max_tss: Optional[float] = None,
    min_elevation_m: Optional[float] = None,
    trainer: Optional[bool] = None,
    sort: str = "newest",
) -> str:
    """Search activities with TSS, NP, IF and quick stats (distance in metres, times in seconds).
    Filters: date_from/date_to (YYYY-MM-DD, inclusive), name (contains, case-insensitive), distance in km, duration in minutes, TSS range, elevation in metres, trainer (true = indoor only, false = outdoor only), sport_type (Ride, VirtualRide).
    sort: newest, oldest, distance, duration, tss or elevation (e.g. sort=distance for the longest rides). Paged, max 50 per page."""
    return await _get(
        "/trainiq/activities",
        {
            "page": max(1, page),
            "per_page": max(1, min(per_page, 50)),
            "sport_type": sport_type,
            "exclude_commutes": exclude_commutes,
            "date_from": date_from,
            "date_to": date_to,
            "name": name,
            "min_distance_km": min_distance_km,
            "max_distance_km": max_distance_km,
            "min_duration_min": min_duration_min,
            "min_tss": min_tss,
            "max_tss": max_tss,
            "min_elevation_m": min_elevation_m,
            "trainer": trainer,
            "sort": sort,
        },
    )


@mcp.tool()
async def get_activity_streams(
    activity_id: int,
    start_s: int = 0,
    end_s: Optional[int] = None,
    max_points: int = 120,
) -> str:
    """Time series for one activity id (from get_activities), averaged into buckets: power_w, heartrate_bpm, cadence_rpm, altitude_m and distance_m per time_s.
    Default covers the whole ride at about max_points points (10-600). To zoom in on an interval, pass start_s/end_s in seconds from the start of the ride (the bucket size then shrinks).
    Fails if the activity has no stored streams (indoor without sensors, manual, or not yet backfilled)."""
    return await _get(
        f"/trainiq/activities/{int(activity_id)}/streams",
        {"start_s": max(0, start_s), "end_s": end_s, "max_points": max(10, min(max_points, 600))},
    )


@mcp.tool()
async def get_activity_analysis(activity_id: int) -> str:
    """Detailed ride analysis (pacing, intervals, durability, W' balance) for one activity id from get_activities."""
    return await _get(f"/trainiq/activities/{int(activity_id)}/analysis", shrink=True)


@mcp.tool()
async def get_distance_by_year(exclude_commutes: bool = False, exclude_indoor: bool = False) -> str:
    """Weekly cumulative distance per year, for multi-year comparison."""
    return await _get(
        "/trainiq/analytics/distance-by-year",
        {"exclude_commutes": exclude_commutes, "exclude_indoor": exclude_indoor},
    )


@mcp.tool()
async def get_planned_workouts(from_date: Optional[str] = None, to_date: Optional[str] = None) -> str:
    """Planned workouts with intervals in watts. Dates are ISO format, e.g. 2026-12-01."""
    return await _get("/trainiq/planning/workouts", {"from_date": from_date, "to_date": to_date})


@mcp.tool()
async def get_ftp_test_due() -> str:
    """Whether an FTP test is due and days since the last one."""
    return await _get("/trainiq/planning/ftp-test-due")


@mcp.tool()
async def get_goals() -> str:
    """Training goals (events, target dates, FTP goal)."""
    return await _get("/trainiq/goals")


@mcp.tool()
async def get_eddington() -> str:
    """Eddington number, progress towards the next value and the days that count."""
    return await _get("/trainiq/eddington", shrink=True)


@mcp.tool()
async def get_visited_gemeenten() -> str:
    """Visited Dutch municipalities with first-visit date, plus completion stats."""
    return await _get("/trainiq/gemeenten/visited")


@mcp.tool()
async def get_workout_library(
    source: Optional[str] = None,
    workout_type: Optional[str] = None,
    q: Optional[str] = None,
) -> str:
    """Garmin workout library. Filter by source (join, trainiq, other), workout_type (recovery, endurance, tempo, threshold, vo2max, race) or name search q."""
    return await _get(
        "/trainiq/workout-library",
        {"source": source, "workout_type": workout_type, "q": q},
        shrink=True,
    )


class McpPathMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app: ASGIApp = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and scope["path"] == "/mcp":
            scope = {**scope, "path": "/mcp/", "raw_path": b"/mcp/"}
        await self.app(scope, receive, send)


def attach_mcp(app: FastAPI) -> None:
    global _app
    _app = app
    app.add_middleware(McpPathMiddleware)
    app.mount("/mcp", mcp.streamable_http_app())
