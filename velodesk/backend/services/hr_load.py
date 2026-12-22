from bisect import bisect_right
from datetime import datetime
from typing import List, Optional, Tuple

import numpy as np
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models.database import Activity, FTPHistory

LONG_RIDE_S: int = 3 * 3600
MIN_RIDE_S: int = 45 * 60
MAX_RIDE_S: int = 14 * 3600
MIN_FIT_RIDES: int = 8
REST_HR: float = 50.0
DEFAULT_THRESHOLD_HR: float = 178.0

_threshold_hr: float = DEFAULT_THRESHOLD_HR


def set_threshold_hr(value: Optional[float]) -> None:
    global _threshold_hr
    _threshold_hr = float(value) if value and float(value) > REST_HR else DEFAULT_THRESHOLD_HR


async def fit_hr_if(db: AsyncSession, long_ride: bool) -> Optional[Tuple[float, float]]:
    low, high = (LONG_RIDE_S, MAX_RIDE_S) if long_ride else (MIN_RIDE_S, LONG_RIDE_S)
    history = (await db.execute(select(FTPHistory.date, FTPHistory.ftp).order_by(FTPHistory.date))).all()
    if not history:
        return None
    dates: List[datetime] = [row.date for row in history]
    rides = (await db.execute(
        select(Activity.start_date, Activity.average_heartrate, Activity.np)
        .where(Activity.elapsed_time >= low)
        .where(Activity.elapsed_time < high)
        .where(Activity.average_heartrate > REST_HR)
        .where(Activity.average_watts > 50)
        .where(Activity.np > 0)
        .where(Activity.sport_type != "EBikeRide")
        .where(Activity.synthetic.isnot(True))
        .where(or_(Activity.tss_source.is_(None), Activity.tss_source == "power"))
    )).all()
    if len(rides) < MIN_FIT_RIDES:
        return None
    hr: List[float] = [float(r.average_heartrate) for r in rides]
    intensity: List[float] = [
        float(r.np) / float(history[max(bisect_right(dates, r.start_date) - 1, 0)].ftp) for r in rides
    ]
    if len(set(hr)) < 2:
        return None
    slope, intercept = np.polyfit(hr, intensity, 1)
    return (float(intercept), float(slope)) if slope > 0 else None


async def estimate_hr_load(db: AsyncSession, duration_s: int, avg_hr: float) -> Tuple[float, float]:
    fit = await fit_hr_if(db, duration_s >= LONG_RIDE_S)
    if fit:
        intensity = fit[0] + fit[1] * avg_hr
    else:
        intensity = (avg_hr - REST_HR) / (_threshold_hr - REST_HR)
    intensity = max(0.3, min(intensity, 1.15))
    tss = duration_s / 3600 * intensity ** 2 * 100
    return round(min(tss, 500.0), 1), round(intensity, 3)
