from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional, Set

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models.database import Activity, PlannedWorkout

RIDE_TYPES: Set[str] = {"Ride", "VirtualRide"}
MIN_DURATION_RATIO: float = 0.5
MAX_DURATION_RATIO: float = 1.6


async def _real_rides_on(db: AsyncSession, moment: datetime) -> List[Activity]:
    day: datetime = moment.replace(hour=0, minute=0, second=0, microsecond=0)
    result = await db.execute(
        select(Activity)
        .where(Activity.synthetic == False)
        .where(Activity.start_date >= day)
        .where(Activity.start_date < day + timedelta(days=1))
    )
    return list(result.scalars().all())


async def find_real_ride(db: AsyncSession, workout: PlannedWorkout) -> Optional[Activity]:
    linked = await db.execute(
        select(PlannedWorkout.actual_activity_id)
        .where(PlannedWorkout.id != workout.id)
        .where(PlannedWorkout.actual_activity_id.isnot(None))
    )
    taken: Set[int] = set(linked.scalars().all())
    planned_s: int = int(workout.actual_duration_minutes or workout.target_duration_minutes or 0) * 60
    candidates: List[Activity] = [
        a for a in await _real_rides_on(db, workout.date)
        if a.sport_type in RIDE_TYPES and not a.commute and a.id not in taken
        and (not planned_s or MIN_DURATION_RATIO <= (a.moving_time or 0) / planned_s <= MAX_DURATION_RATIO)
    ]
    if not candidates:
        return None
    return min(candidates, key=lambda a: abs((a.moving_time or 0) - planned_s))


async def reconcile_synthetic(db: AsyncSession, days: int = 14, apply: bool = True) -> List[Dict[str, Any]]:
    cutoff: datetime = datetime.now() - timedelta(days=days)
    result = await db.execute(
        select(PlannedWorkout, Activity)
        .join(Activity, Activity.id == PlannedWorkout.actual_activity_id)
        .where(Activity.synthetic == True)
        .where(PlannedWorkout.date >= cutoff)
        .order_by(PlannedWorkout.date)
    )
    changes: List[Dict[str, Any]] = []
    claimed: Set[int] = set()
    for workout, synthetic in result.all():
        linked_id: Optional[int] = None
        if workout.workout_type == "commute":
            rides = [a for a in await _real_rides_on(db, workout.date) if a.commute]
        else:
            ride = await find_real_ride(db, workout)
            rides = [ride] if ride and ride.id not in claimed else []
            if rides:
                linked_id = rides[0].id
                claimed.add(linked_id)
        tss: float = round(sum(a.tss or 0 for a in rides), 1)
        if tss <= 0:
            continue
        changes.append({
            "date": workout.date.date().isoformat(),
            "workout": workout.title,
            "removed_synthetic_tss": synthetic.tss,
            "real_rides": [a.name for a in rides],
            "real_tss": tss,
        })
        if apply:
            workout.actual_activity_id = linked_id
            workout.actual_tss = tss
            if linked_id:
                workout.actual_duration_minutes = round((rides[0].moving_time or 0) / 60)
            await db.delete(synthetic)
    if apply and changes:
        await db.commit()
    return changes
