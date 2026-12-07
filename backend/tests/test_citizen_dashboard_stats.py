from datetime import datetime, timezone
from types import SimpleNamespace
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock

from sqlalchemy import create_engine, text

from app.api.v1.reports import get_my_report_stats
from app.models.enums import ReportStatus


class CitizenDashboardStatsTest(IsolatedAsyncioTestCase):
    async def test_all_statuses_and_months_are_owner_scoped(self):
        engine = create_engine("sqlite://")
        self.addCleanup(engine.dispose)
        with engine.begin() as conn:
            conn.execute(text("CREATE TABLE reports (owner_id INTEGER, status TEXT, ai_severity TEXT, created_at DATETIME)"))
            now = datetime.now(timezone.utc)
            for status in ReportStatus:
                for owner in (1, 1, 2):
                    conn.execute(text("INSERT INTO reports VALUES (:owner, :status, NULL, :date)"),
                                 dict(owner=owner, status=status.name, date=now))
            db = SimpleNamespace(execute=AsyncMock(side_effect=conn.execute))
            stats = await get_my_report_stats.__wrapped__(None, db, SimpleNamespace(id=1))
        self.assertEqual(stats["total"], 2 * len(ReportStatus))
        self.assertTrue(all(stats[s.value] == 2 for s in ReportStatus))
        self.assertEqual([m["count"] for m in stats["months"]], [0] * 5 + [stats["total"]])
