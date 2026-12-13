"""Exercise account edits against an isolated database, including a fresh profile read."""
from unittest import TestCase
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.api.v1 import contractor, users
from app.models.enums import UserRole
from app.db.base import Base
from app.models.user import User
from app.services import auth_service


class ProfilePersistenceTest(TestCase):
    role = UserRole.citizen

    def setUp(self):
        engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine)
        with Session(engine) as db:
            db.add(User(id=1, role=self.role, email="old@example.com", full_name="Old Name",
                        hashed_password=auth_service.hash_password("example-password")))
            db.commit()

        async def database():
            with Session(engine) as session:
                db = MagicMock(wraps=session)
                for name in ("execute", "scalar", "commit", "refresh", "rollback"):
                    setattr(db, name, AsyncMock(wraps=getattr(session, name)))
                yield db

        async def authenticated(db=Depends(users.get_db)):
            from sqlalchemy import select
            return await db.scalar(select(User).where(User.id == 1))

        app = FastAPI()
        app.include_router(users.router)
        app.include_router(contractor.router)
        app.dependency_overrides.update({users.get_db: database, users.get_current_user: authenticated})
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def test_saved_profile_survives_new_request(self):
        fields = dict(full_name="New Name", city="Malabon", barangay="Catmon",
                      profile_picture_url="data:image/png;base64,iVBORw0KGgo=")
        response = self.client.patch("/users/me", json=fields)
        self.assertEqual(response.status_code, 200, response.text)
        saved = self.client.get("/users/me").json()
        self.assertEqual({key: saved[key] for key in fields}, fields)

    def test_email_changes_only_after_verification(self):
        payload = dict(email="new@example.com", current_password="example-password")
        with patch.object(users, "send_otp_email", new_callable=AsyncMock) as mail:
            sent = self.client.post("/users/me/email", json=payload)
            self.assertEqual(sent.status_code, 200, sent.text)
            address, code, _ = mail.await_args.args
        self.assertEqual(address, payload["email"])
        self.assertEqual(self.client.get("/users/me").json()["email"], "old@example.com")
        result = self.client.post("/users/me/email", json={**payload, "code": code})
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual(self.client.get("/users/me").json()["email"], address)


class ContractorProfilePersistenceTest(ProfilePersistenceTest):
    role = UserRole.contractor

    def test_contact_and_availability_survive_reload(self):
        fields = dict(contact_number="09171234567", street="Main Street")
        response = self.client.patch("/users/me", json=fields)
        self.assertEqual(response.status_code, 200, response.text)
        for available in (False, True):
            response = self.client.patch("/contractor/availability", json={"is_available": available})
            self.assertEqual(response.status_code, 200, response.text)
            profile = self.client.get("/users/me").json()
            self.assertEqual({key: profile[key] for key in fields}, fields)
            self.assertEqual(profile["is_available"], available)
