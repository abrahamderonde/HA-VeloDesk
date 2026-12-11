from sqlalchemy import Column, Integer, Float, String, DateTime, Boolean, Text, JSON, text
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession
from sqlalchemy.orm import sessionmaker
from datetime import datetime
import os

import shutil
from pathlib import Path

DATABASE_URL = f"sqlite+aiosqlite:////{os.getenv('DATA_PATH', '/data/strava_training')}/training.db"

MIGRATION_FILE: Path = Path("/config/velodesk_migration/training.db")


def export_database_copy() -> None:
    source: Path = Path(os.getenv("DATA_PATH", "/data/strava_training")) / "training.db"
    if not source.exists():
        return
    MIGRATION_FILE.parent.mkdir(parents=True, exist_ok=True)
    src = sqlite3.connect(source)
    dst = sqlite3.connect(MIGRATION_FILE)
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()

def import_legacy_database() -> None:
    if not MIGRATION_FILE.exists():
        return
    target: Path = Path(os.getenv("DATA_PATH", "/data/velodesk")) / "training.db"
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(MIGRATION_FILE, target)
    MIGRATION_FILE.rename(MIGRATION_FILE.with_suffix(".db.imported"))

engine = create_async_engine(DATABASE_URL, echo=False)
AsyncSessionLocal = sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

Base = declarative_base()


async def get_db():
    async with AsyncSessionLocal() as session:
        yield session


async def init_db():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        # Migrate existing tables — add columns if they don't exist yet
        migrations = [
            "ALTER TABLE ftp_estimates ADD COLUMN estimation_method TEXT DEFAULT 'multi_point'",
            "ALTER TABLE training_goals ADD COLUMN weekly_hours REAL",
            "ALTER TABLE training_goals ADD COLUMN global_plan JSON",
            "ALTER TABLE training_goals ADD COLUMN global_plan_generated_at DATETIME",
            "ALTER TABLE training_goals ADD COLUMN last_week_settings JSON",
            "ALTER TABLE training_goals ADD COLUMN last_cp_notified FLOAT",
            "ALTER TABLE activities ADD COLUMN commute BOOLEAN DEFAULT 0",
            "ALTER TABLE activities ADD COLUMN trainer BOOLEAN DEFAULT 0",
            "ALTER TABLE activities ADD COLUMN synthetic BOOLEAN DEFAULT 0",
            "ALTER TABLE activities ADD COLUMN rpe FLOAT DEFAULT NULL",
            "ALTER TABLE activities ADD COLUMN tss_source TEXT DEFAULT NULL",
            "ALTER TABLE planned_workouts ADD COLUMN completed BOOLEAN DEFAULT NULL",
            "ALTER TABLE planned_workouts ADD COLUMN actual_tss FLOAT DEFAULT NULL",
            "ALTER TABLE planned_workouts ADD COLUMN actual_duration_minutes INTEGER DEFAULT NULL",
            "ALTER TABLE planned_workouts ADD COLUMN actual_activity_id INTEGER DEFAULT NULL",
            "ALTER TABLE planned_workouts ADD COLUMN garmin_schedule_id INTEGER DEFAULT NULL",
            "ALTER TABLE power_curve ADD COLUMN work_kj INTEGER DEFAULT 0",
            "ALTER TABLE activities ADD COLUMN cadence_stream JSON",
            "ALTER TABLE activities ADD COLUMN altitude_stream JSON",
            "ALTER TABLE activities ADD COLUMN distance_stream JSON",
            "ALTER TABLE activities ADD COLUMN moving_stream JSON",
        ]
        for sql in migrations:
            try:
                await conn.execute(text(sql))
            except Exception:
                pass  # column already exists — ignore


class Activity(Base):
    __tablename__ = "activities"

    id = Column(Integer, primary_key=True)
    strava_id = Column(Integer, index=True, nullable=True)  # NULL for synthetic activities
    name = Column(String)
    sport_type = Column(String)  # Ride, VirtualRide, Run, etc.
    start_date = Column(DateTime, index=True)
    elapsed_time = Column(Integer)       # seconds
    moving_time = Column(Integer)        # seconds
    distance = Column(Float)             # meters
    total_elevation_gain = Column(Float) # meters
    average_speed = Column(Float)        # m/s
    max_speed = Column(Float)
    average_watts = Column(Float, nullable=True)
    max_watts = Column(Float, nullable=True)
    weighted_avg_watts = Column(Float, nullable=True)  # normalized power
    average_heartrate = Column(Float, nullable=True)
    max_heartrate = Column(Float, nullable=True)
    kilojoules = Column(Float, nullable=True)
    has_power = Column(Boolean, default=False)
    tss = Column(Float, nullable=True)   # training stress score
    np = Column(Float, nullable=True)    # normalized power
    if_ = Column(Float, nullable=True)   # intensity factor
    description = Column(Text, nullable=True)
    gear_id = Column(String, nullable=True)
    # Raw power stream stored as JSON array for power curve calculation
    commute = Column(Boolean, default=False)
    trainer = Column(Boolean, default=False)
    rpe = Column(Float, nullable=True)          # Borg CR10 1-10, user-entered
    tss_source = Column(String, nullable=True)  # "power" | "hr" | "rpe" | "estimate"
    synthetic = Column(Boolean, default=False)  # True = generated, not from Strava
    power_stream = Column(JSON, nullable=True)
    hr_stream = Column(JSON, nullable=True)
    cadence_stream = Column(JSON(none_as_null=True), nullable=True)
    altitude_stream = Column(JSON(none_as_null=True), nullable=True)
    distance_stream = Column(JSON(none_as_null=True), nullable=True)
    moving_stream = Column(JSON(none_as_null=True), nullable=True)
    latlng_stream = Column(JSON, nullable=True)   # [[lat,lon], ...]
    # GPS track as list of [lat, lon] pairs for municipality detection
    latlng_stream = Column(JSON, nullable=True)
    municipalities_processed = Column(Boolean, default=False)
    # GPS stream: list of [lat, lon] pairs
    latlng_stream = Column(JSON, nullable=True)
    # CBS gemeente codes this activity passed through
    gemeente_codes = Column(JSON, nullable=True)


class PowerCurve(Base):
    """Cached best mean maximal power values per duration (seconds)"""
    __tablename__ = "power_curve"

    id = Column(Integer, primary_key=True)
    duration_seconds = Column(Integer, index=True)
    best_power = Column(Float)           # watts
    activity_id = Column(Integer)
    activity_date = Column(DateTime)
    updated_at = Column(DateTime)
    work_kj = Column(Integer, default=0, index=True)


class FTPEstimate(Base):
    __tablename__ = "ftp_estimates"

    id = Column(Integer, primary_key=True)
    estimated_at = Column(DateTime)
    cp = Column(Float)     # critical power (watts) = FTP
    w_prime = Column(Float)  # anaerobic work capacity (joules)
    p_max = Column(Float)   # maximal sprint power (watts)
    r_squared = Column(Float)  # model fit quality
    data_window_days = Column(Integer, default=60)
    estimation_method = Column(String, default="multi_point")  # "single_effort" | "multi_point"


class TrainingMetrics(Base):
    """Daily PMC values"""
    __tablename__ = "training_metrics"

    id = Column(Integer, primary_key=True)
    date = Column(DateTime, unique=True, index=True)
    ctl = Column(Float)   # chronic training load (fitness)
    atl = Column(Float)   # acute training load (fatigue)
    tsb = Column(Float)   # training stress balance (form)
    daily_tss = Column(Float)


class PlannedWorkout(Base):
    __tablename__ = "planned_workouts"

    id = Column(Integer, primary_key=True)
    date = Column(DateTime, index=True)
    title = Column(String)
    description = Column(Text)
    workout_type = Column(String)  # endurance, threshold, vo2max, recovery, etc.
    target_tss = Column(Float, nullable=True)
    target_duration_minutes = Column(Integer, nullable=True)
    target_if = Column(Float, nullable=True)  # intensity factor
    intervals = Column(JSON, nullable=True)
    garmin_workout_id = Column(String, nullable=True)
    exported_to_garmin = Column(Boolean, default=False)
    goal_id = Column(Integer, nullable=True)
    completed = Column(Boolean, nullable=True)
    actual_tss = Column(Float, nullable=True)
    actual_duration_minutes = Column(Integer, nullable=True)
    actual_activity_id = Column(Integer, nullable=True)
    garmin_schedule_id = Column(Integer, nullable=True)  # ID from schedule_workout() for unscheduling


class TrainingGoal(Base):
    __tablename__ = "training_goals"

    id = Column(Integer, primary_key=True)
    created_at = Column(DateTime)
    event_name = Column(String)
    event_date = Column(DateTime)
    event_distance_km = Column(Float, nullable=True)
    event_elevation_m = Column(Float, nullable=True)
    goal_description = Column(Text)
    current_ftp = Column(Float)
    current_ctl = Column(Float)
    active = Column(Boolean, default=True)
    ai_plan_summary = Column(Text, nullable=True)
    weekly_hours = Column(Float, nullable=True)       # target hours per week
    global_plan = Column(JSON, nullable=True)         # [{week, phase, hours, tss, description}]
    global_plan_generated_at = Column(DateTime, nullable=True)
    last_week_settings = Column(JSON, nullable=True)  # remembered day settings from last planning
    last_cp_notified = Column(Float, nullable=True)   # last CP value user was notified about


class StravaToken(Base):
    __tablename__ = "strava_tokens"

    id = Column(Integer, primary_key=True)
    access_token = Column(String)
    refresh_token = Column(String)
    expires_at = Column(Integer)  # unix timestamp
    athlete_id = Column(Integer)
    athlete_name = Column(String)


class GemeenteBoundary(Base):
    """CBS gemeente boundary polygons (downloaded once from PDOK)."""
    __tablename__ = "gemeente_boundaries"

    id = Column(Integer, primary_key=True)
    gemeente_code = Column(String, unique=True, index=True)
    gemeente_name = Column(String, index=True)
    geojson = Column(Text)


class VisitedGemeente(Base):
    """One row per activity-gemeente combination."""
    __tablename__ = "visited_gemeenten"

    id = Column(Integer, primary_key=True)
    gemeente_code = Column(String, index=True)
    gemeente_name = Column(String)
    activity_id = Column(Integer, index=True)
    first_visit_date = Column(DateTime, index=True)


class EddingtonMilestone(Base):
    """Tracks the gap size (rides needed) at the moment a new next_e target was first
    observed, so the progress bar has a stable denominator (e.g. '1/3 rides') rather
    than recalculating against the full next_e value every time."""
    __tablename__ = "eddington_milestones"

    id = Column(Integer, primary_key=True)
    next_e = Column(Integer, unique=True, index=True)  # the E value being worked toward
    initial_gap = Column(Integer)                      # rides_needed when first observed
    recorded_at = Column(DateTime, default=datetime.utcnow)


class FTPHistory(Base):
    """Date-stamped FTP entries. FTP changes over time, so TSS recalculation for a
    given activity should use whichever FTP was in effect on that activity's date,
    not the athlete's current FTP."""
    __tablename__ = "ftp_history"

    id = Column(Integer, primary_key=True)
    date = Column(DateTime, index=True, unique=True)   # date this FTP became effective
    ftp = Column(Float, nullable=False)
    source = Column(String, default="manual")          # "manual" | "cp_accepted"
    notes = Column(String, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class WeightHistory(Base):
    """Date-stamped bodyweight entries, used for W/kg calculations over time."""
    __tablename__ = "weight_history"

    id = Column(Integer, primary_key=True)
    date = Column(DateTime, index=True, unique=True)
    weight_kg = Column(Float, nullable=False)
    source = Column(String, default="manual")
    created_at = Column(DateTime, default=datetime.utcnow)


class AppSetting(Base):
    __tablename__ = "app_settings"

    key = Column(String, primary_key=True)
    value = Column(String, nullable=False)


class FTPReview(Base):
    __tablename__ = "ftp_reviews"

    id = Column(Integer, primary_key=True)
    activity_id = Column(Integer, index=True)
    workout_id = Column(Integer, nullable=True)
    ride_date = Column(DateTime)
    title = Column(String, nullable=True)
    blocks = Column(JSON)
    rpe = Column(Integer, nullable=True)
    excuse = Column(Boolean, default=False)
    delta = Column(Integer, nullable=True)
    reasons = Column(JSON, nullable=True)
    status = Column(String, default="asked")   # asked | proposed | accepted | ignored | no_change
    created_at = Column(DateTime, index=True)


class WorkoutLibrary(Base):
    __tablename__ = "workout_library"

    id = Column(Integer, primary_key=True)
    garmin_workout_id = Column(String, unique=True, index=True, nullable=False)
    name = Column(String)
    source = Column(String, default="overig")          # "join" | "trainiq" | "overig"
    source_manual = Column(Boolean, default=False)
    workout_type = Column(String, nullable=True)        # endurance/tempo/threshold/vo2max/recovery/race/unclassified
    workout_type_manual = Column(Boolean, default=False)
    rating = Column(Integer, nullable=True)             # 1-5
    sport_type = Column(String, default="cycling")
    estimated_duration_s = Column(Integer, nullable=True)
    intervals = Column(JSON, nullable=True)
    raw_garmin_json = Column(JSON, nullable=True)
    imported_at = Column(DateTime, default=datetime.utcnow)
    last_synced_at = Column(DateTime, nullable=True)
    times_used = Column(Integer, default=0)

class WorkoutLibraryIgnored(Base):
    __tablename__ = "workout_library_ignored"

    id = Column(Integer, primary_key=True)
    garmin_workout_id = Column(String, unique=True, index=True, nullable=False)
    kept_entry_id = Column(Integer, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

# Keep old names as aliases for any legacy references
MunicipalityBoundary = GemeenteBoundary
VisitedMunicipality = VisitedGemeente