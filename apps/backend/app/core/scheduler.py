import logging
import os
import tempfile
from collections.abc import Callable
from typing import IO, Any

try:
    import fcntl
except ImportError:  # Windows local dev/test environment
    fcntl = None  # type: ignore[assignment]

logger = logging.getLogger("karamstay.scheduler")
_scheduler_lock_fh: IO[str] | None = None

try:
    from apscheduler.schedulers.background import BackgroundScheduler
    scheduler: Any = BackgroundScheduler(timezone="UTC")
except ImportError:
    class DummyScheduler:
        running = False
        def add_job(self, *args, **kwargs): pass
        def start(self): self.running = True
        def shutdown(self, *args, **kwargs): self.running = False
        def get_jobs(self): return []
    scheduler = DummyScheduler()


def register_daily_job(*, job_id: str, hour: int, minute: int, func: Callable[[], None]) -> None:
    scheduler.add_job(
        func,
        trigger="cron",
        hour=hour,
        minute=minute,
        id=job_id,
        replace_existing=True,
        misfire_grace_time=3600,
    )


def _acquire_leader_lock() -> bool:
    """Ensure only one Gunicorn worker runs APScheduler cron jobs inside a container."""
    global _scheduler_lock_fh
    if fcntl is None:
        return True
    if _scheduler_lock_fh is not None:
        return True

    lock_path = os.path.join(tempfile.gettempdir(), "karamstay_scheduler.lock")
    fh = open(lock_path, "a+")  # noqa: SIM115 - kept open for process lifetime to hold flock
    try:
        fcntl.flock(fh.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        fh.close()
        return False

    _scheduler_lock_fh = fh
    return True


def start_scheduler() -> None:
    if not _acquire_leader_lock():
        logger.info("Scheduler lock held by another worker; skipping duplicate startup (pid=%s)", os.getpid())
        return
    if not scheduler.running:
        scheduler.start()
        logger.info("Scheduler started (pid=%s) with jobs: %s", os.getpid(), [job.id for job in scheduler.get_jobs()])


def stop_scheduler() -> None:
    global _scheduler_lock_fh
    if scheduler.running:
        scheduler.shutdown(wait=False)
    if _scheduler_lock_fh is not None:
        try:
            if fcntl is not None:
                fcntl.flock(_scheduler_lock_fh.fileno(), fcntl.LOCK_UN)
        finally:
            _scheduler_lock_fh.close()
            _scheduler_lock_fh = None
