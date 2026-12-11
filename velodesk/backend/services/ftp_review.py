from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional, Sequence

import numpy as np
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models.database import (
    Activity, AppSetting, FTPHistory, FTPReview, PlannedWorkout, TrainingMetrics,
)

STEP_KEY: str = "ftp_review_step"
DEFAULT_STEP: int = 3
MAX_STEP: int = 20
MIN_TARGET_PCT: float = 0.88
MAX_TARGET_PCT: float = 1.05
MIN_BLOCK_S: int = 480
MIN_TOTAL_S: int = 1200
MAX_RIDE_AGE_DAYS: int = 3
COOLDOWN_DAYS: int = 14
MET_RATIO: float = 0.98
MISSED_RATIO: float = 0.95
RPE_EASY: int = 7
RPE_TOO_HARD: int = 9
MAX_DRIFT_PCT: float = 5.0
MIN_TSB_FOR_DOWN: float = -20.0
HR_SETTLE_S: int = 120
OPEN_STATUSES: Sequence[str] = ("asked", "proposed")


async def get_step(db: AsyncSession) -> int:
    row: Optional[AppSetting] = await db.get(AppSetting, STEP_KEY)
    return int(row.value) if row else DEFAULT_STEP


async def set_step(db: AsyncSession, step: int) -> int:
    row: Optional[AppSetting] = await db.get(AppSetting, STEP_KEY)
    if row:
        row.value = str(step)
    else:
        db.add(AppSetting(key=STEP_KEY, value=str(step)))
    await db.commit()
    return step


def _target_pct(step: Dict[str, Any], ftp: float, prefix: str = "") -> Dict[str, float]:
    low: Optional[float] = step.get(f"{prefix}ftp_pct_low")
    high: Optional[float] = step.get(f"{prefix}ftp_pct_high")
    power_prefix: str = "rest_" if prefix else ""
    if not low and step.get(f"{power_prefix}power_low") and ftp > 0:
        low = float(step[f"{power_prefix}power_low"]) / ftp
    if not high and step.get(f"{power_prefix}power_high") and ftp > 0:
        high = float(step[f"{power_prefix}power_high"]) / ftp
    low = float(low or 0)
    high = float(high or low)
    return {"low": low, "mid": (low + high) / 2}


def planned_blocks(intervals: Optional[List[Dict[str, Any]]], ftp: float) -> List[Dict[str, float]]:
    segments: List[Dict[str, float]] = []
    for iv in intervals or []:
        repeats: int = int(iv.get("repeats") or 1)
        rest_s: int = int(iv.get("rest_seconds") or 0)
        for _ in range(repeats):
            for step in iv.get("steps") or [iv]:
                segments.append({"seconds": int(step.get("duration_seconds") or 0), **_target_pct(step, ftp)})
            if rest_s > 0:
                segments.append({"seconds": rest_s, **_target_pct(iv, ftp, "rest_")})

    blocks: List[Dict[str, float]] = []
    current: List[Dict[str, float]] = []
    for seg in segments + [{"seconds": 0, "low": 0.0, "mid": 0.0}]:
        if MIN_TARGET_PCT <= round(seg["mid"], 2) <= MAX_TARGET_PCT:
            current.append(seg)
            continue
        seconds: float = sum(s["seconds"] for s in current)
        if seconds >= MIN_BLOCK_S:
            blocks.append({
                "seconds": int(seconds),
                "target_low": round(sum(s["low"] * s["seconds"] for s in current) / seconds * ftp),
                "target_mid": round(sum(s["mid"] * s["seconds"] for s in current) / seconds * ftp),
            })
        current = []

    if sum(b["seconds"] for b in blocks) < MIN_TOTAL_S:
        return []
    return blocks


def _block_drift(power: np.ndarray, hr: np.ndarray) -> Optional[float]:
    power, hr = power[HR_SETTLE_S:], hr[HR_SETTLE_S:]
    half: int = len(power) // 2
    if half < 60:
        return None
    first_hr, second_hr = hr[:half][hr[:half] > 0], hr[half:][hr[half:] > 0]
    if len(first_hr) < half / 2 or len(second_hr) < half / 2:
        return None
    first_ef: float = float(power[:half].mean() / first_hr.mean())
    if first_ef <= 0:
        return None
    return (1 - float(power[half:].mean() / second_hr.mean()) / first_ef) * 100.0


def match_blocks(
    blocks: List[Dict[str, float]],
    power_stream: Sequence[Optional[float]],
    hr_stream: Optional[Sequence[Optional[float]]],
) -> List[Dict[str, Any]]:
    power: np.ndarray = np.array([float(v or 0) for v in power_stream])
    hr: Optional[np.ndarray] = None
    if hr_stream and len(hr_stream) == len(power):
        hr = np.array([float(v or 0) for v in hr_stream])

    used: np.ndarray = np.zeros(len(power), dtype=bool)
    cumulative: np.ndarray = np.concatenate(([0.0], np.cumsum(power)))
    results: List[Dict[str, Any]] = [{**b, "actual": 0, "drift_pct": None} for b in blocks]

    for index in sorted(range(len(blocks)), key=lambda i: -blocks[i]["seconds"]):
        seconds: int = int(blocks[index]["seconds"])
        if seconds > len(power):
            continue
        means: np.ndarray = (cumulative[seconds:] - cumulative[:-seconds]) / seconds
        used_count: np.ndarray = np.concatenate(([0], np.cumsum(used)))
        free: np.ndarray = (used_count[seconds:] - used_count[:-seconds]) == 0
        if not free.any():
            continue
        start: int = int(np.argmax(np.where(free, means, -1.0)))
        end: int = start + seconds
        used[start:end] = True
        results[index]["actual"] = round(float(means[start]))
        if hr is not None:
            drift: Optional[float] = _block_drift(power[start:end], hr[start:end])
            results[index]["drift_pct"] = round(drift, 1) if drift is not None else None
    return results


def propose(
    blocks: List[Dict[str, Any]], rpe: int, excuse: bool, tsb: Optional[float], step: int
) -> Dict[str, Any]:
    missed: int = sum(1 for b in blocks if b["actual"] < b["target_low"] * MISSED_RATIO)
    all_met: bool = all(b["actual"] >= b["target_low"] * MET_RATIO for b in blocks)
    drifts: List[Dict[str, Any]] = [b for b in blocks if b.get("drift_pct") is not None]
    drift: Optional[float] = (
        sum(b["drift_pct"] * b["seconds"] for b in drifts) / sum(b["seconds"] for b in drifts)
        if drifts else None
    )

    reasons: List[str] = [
        f"{len(blocks) - missed} of {len(blocks)} blocks completed"
        f"{', all at or above target' if all_met else ''}",
        f"RPE {rpe}",
        f"Heart rate drift {drift:.1f}%" if drift is not None else "No heart rate data",
    ]
    delta: int = 0
    if missed or rpe >= RPE_TOO_HARD:
        if excuse:
            reasons.append("Not lowered: heat, poor sleep or illness")
        elif tsb is not None and tsb <= MIN_TSB_FOR_DOWN:
            reasons.append(f"Not lowered: you were fatigued (TSB {tsb:.0f})")
        else:
            delta = -step
    elif all_met and rpe <= RPE_EASY and (drift is None or drift < MAX_DRIFT_PCT):
        delta = step
    return {"delta": delta, "reasons": reasons}


async def get_tsb_before(db: AsyncSession, day: datetime) -> Optional[float]:
    result = await db.execute(
        select(TrainingMetrics.tsb)
        .where(TrainingMetrics.date < day.replace(hour=0, minute=0, second=0, microsecond=0))
        .order_by(TrainingMetrics.date.desc())
        .limit(1)
    )
    return result.scalar_one_or_none()


async def find_review(
    db: AsyncSession, fallback_ftp: float, now: Optional[datetime] = None
) -> Optional[FTPReview]:
    now = now or datetime.now()
    today: datetime = now.replace(hour=0, minute=0, second=0, microsecond=0)
    oldest: datetime = today - timedelta(days=MAX_RIDE_AGE_DAYS)

    latest: Optional[FTPReview] = (await db.execute(
        select(FTPReview).order_by(FTPReview.created_at.desc()).limit(1)
    )).scalar_one_or_none()
    if latest and latest.created_at > now - timedelta(days=COOLDOWN_DAYS):
        if latest.status in OPEN_STATUSES and latest.ride_date >= oldest:
            return latest
        return None

    last_change: Optional[datetime] = (await db.execute(
        select(FTPHistory.date).where(FTPHistory.date <= now).order_by(FTPHistory.date.desc()).limit(1)
    )).scalar_one_or_none()

    rides = (await db.execute(
        select(Activity)
        .where(Activity.start_date >= oldest)
        .where(Activity.synthetic == False)
        .where(Activity.has_power == True)
        .order_by(Activity.start_date.desc())
    )).scalars().all()

    for ride in rides:
        if ride.commute or not ride.power_stream or (last_change and last_change > ride.start_date):
            continue
        day: datetime = ride.start_date.replace(hour=0, minute=0, second=0, microsecond=0)
        workouts = (await db.execute(
            select(PlannedWorkout)
            .where(PlannedWorkout.date >= day)
            .where(PlannedWorkout.date < day + timedelta(days=1))
            .where(PlannedWorkout.workout_type != "commute")
        )).scalars().all()
        for workout in workouts:
            if workout.completed is False or workout.actual_activity_id not in (None, ride.id):
                continue
            ftp: Optional[float] = (await db.execute(
                select(FTPHistory.ftp).where(FTPHistory.date <= ride.start_date)
                .order_by(FTPHistory.date.desc()).limit(1)
            )).scalar_one_or_none()
            blocks = planned_blocks(workout.intervals, ftp or fallback_ftp)
            if not blocks:
                continue
            review = FTPReview(
                activity_id=ride.id,
                workout_id=workout.id,
                ride_date=ride.start_date,
                title=workout.title,
                blocks=match_blocks(blocks, ride.power_stream, ride.hr_stream),
                status="asked",
                created_at=now,
            )
            db.add(review)
            await db.commit()
            await db.refresh(review)
            return review
    return None
