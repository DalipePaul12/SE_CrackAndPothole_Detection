import hashlib
import secrets
import string
from datetime import datetime, timedelta, timezone
from typing import Optional
from uuid import UUID, uuid4

import bcrypt
from starlette.concurrency import run_in_threadpool
from jose import jwt
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import get_password_hash, verify_password as _passlib_verify
from app.models.admin_settings import AdminSettings
from app.models.otp import OTP
from app.models.refresh_token import RefreshToken
from app.models.revoked_token import RevokedToken
from app.models.user import User
from app.models.enums import OTPPurpose

_OTP_BCRYPT_ROUNDS = 10
OTP_RESEND_COOLDOWN_SECONDS = 60


class TokenReuseError(Exception):
    pass


def _ensure_utc(dt: datetime) -> datetime:
    if dt is None:
        return dt
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def hash_password(plain: str) -> str:
    return get_password_hash(plain)


def verify_password(plain: str, hashed: str) -> bool:
    return _passlib_verify(plain, hashed)


def create_access_token(
    user_public_id: UUID,
    role: str,
    expire_minutes: int | None = None,
) -> str:
    """
    Create a signed JWT access token.

    ``expire_minutes`` — when supplied (read from admin_settings.session_timeout)
    this overrides the static ACCESS_TOKEN_EXPIRE_MINUTES env-var so the
    DB-configured session timeout is honoured.  Pass None to fall back to the
    env/config default.
    """
    minutes = expire_minutes if expire_minutes is not None else settings.ACCESS_TOKEN_EXPIRE_MINUTES
    expire = datetime.now(timezone.utc) + timedelta(minutes=minutes)
    payload = {
        "sub": str(user_public_id),
        "role": role,
        "exp": expire,
        "type": "access",
        "jti": str(uuid4()),  # unique token ID — required for revocation to work
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def decode_access_token(token: str) -> dict:
    return jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])


def _hash_token(raw: str) -> str:
    return hashlib.sha256(raw.encode()).hexdigest()


async def revoke_access_token(db: AsyncSession, jti: str, expires_at: datetime) -> None:
    existing = await db.execute(
        select(RevokedToken).where(RevokedToken.jti == jti)
    )
    if existing.scalar_one_or_none():
        return

    db.add(RevokedToken(jti=jti, expires_at=expires_at))
    await db.commit()


async def cleanup_expired_revoked_tokens(db: AsyncSession) -> None:
    from sqlalchemy import delete
    await db.execute(
        delete(RevokedToken).where(
            RevokedToken.expires_at < datetime.now(timezone.utc)
        )
    )
    await db.commit()


async def create_refresh_token(
    db: AsyncSession,
    user_id: int,
    device_info: Optional[str] = None,
    ip_address: Optional[str] = None,
) -> str:
    raw_token = secrets.token_urlsafe(64)
    token_hash = _hash_token(raw_token)

    expires = datetime.now(timezone.utc) + timedelta(
        days=settings.REFRESH_TOKEN_EXPIRE_DAYS
    )

    db_token = RefreshToken(
        user_id=user_id,
        token_hash=token_hash,
        device_info=device_info,
        ip_address=ip_address,
        expires_at=expires,
    )

    db.add(db_token)
    await db.commit()

    return raw_token


async def rotate_refresh_token(
    db: AsyncSession,
    raw_token: str,
    ip_address: Optional[str] = None,
) -> tuple[str, User]:
    token, user, _ = await rotate_session(db, raw_token, ip_address)
    return token, user


async def rotate_session(db: AsyncSession, raw_token: str, ip_address: Optional[str] = None):
    timeout = select(AdminSettings.session_timeout).where(AdminSettings.id == 1).scalar_subquery()
    result = await db.execute(
        select(RefreshToken, User, timeout)
        .join(User, User.id == RefreshToken.user_id)
        .where(RefreshToken.token_hash == _hash_token(raw_token))
        .with_for_update(of=RefreshToken)
    )
    row = result.one_or_none()
    if row is None:
        raise ValueError("Invalid refresh token")
    db_token, user, session_timeout = row

    if db_token.is_revoked:
        raise TokenReuseError("Token reuse detected")

    if _ensure_utc(db_token.expires_at) < datetime.now(timezone.utc):
        raise ValueError("Refresh token expired")

    db_token.is_revoked = True
    db_token.revoked_at = datetime.now(timezone.utc)

    if not user or not user.is_active:
        raise ValueError("User invalid or inactive")

    new_raw = await create_refresh_token(
        db,
        user.id,
        db_token.device_info,
        ip_address,
    )

    return new_raw, user, session_timeout


async def revoke_all_refresh_tokens(db: AsyncSession, raw_token: str) -> None:
    token_hash = _hash_token(raw_token)

    result = await db.execute(
        select(RefreshToken).where(RefreshToken.token_hash == token_hash)
    )
    db_token = result.scalar_one_or_none()

    if not db_token:
        return

    now = datetime.now(timezone.utc)

    all_tokens_result = await db.execute(
        select(RefreshToken).where(
            RefreshToken.user_id == db_token.user_id,
            RefreshToken.is_revoked == False,  # noqa
        )
    )

    for token in all_tokens_result.scalars().all():
        token.is_revoked = True
        token.revoked_at = now

    await db.commit()


def _generate_otp_code(length: int = 6) -> str:
    return "".join(secrets.choice(string.digits) for _ in range(length))


def _hash_otp(code: str) -> str:
    return bcrypt.hashpw(
        code.encode(),
        bcrypt.gensalt(rounds=_OTP_BCRYPT_ROUNDS),
    ).decode()


def _verify_otp_code(code: str, hashed: str) -> bool:
    return bcrypt.checkpw(code.encode(), hashed.encode())


async def create_otp(
    db: AsyncSession,
    email: str,
    purpose: OTPPurpose,
    user_id: Optional[int] = None,
) -> str:
    existing_result = await db.execute(
        select(OTP).where(
            OTP.email == email,
            OTP.purpose == purpose,
            OTP.is_used == False,  # noqa
        ).order_by(OTP.created_at.desc())
    )
    existing_otps = existing_result.scalars().all()

    if existing_otps:
        most_recent = existing_otps[0]
        created = _ensure_utc(most_recent.created_at)
        cooldown_until = created + timedelta(seconds=OTP_RESEND_COOLDOWN_SECONDS)
        if datetime.now(timezone.utc) < cooldown_until:
            remaining = int((cooldown_until - datetime.now(timezone.utc)).total_seconds())
            raise ValueError(f"Please wait {remaining} seconds before requesting a new code.")

    for old in existing_otps:
        old.is_used = True

    code = _generate_otp_code()

    expires = datetime.now(timezone.utc) + timedelta(
        minutes=settings.OTP_EXPIRE_MINUTES
    )

    db_otp = OTP(
        user_id=user_id,
        email=email,
        hashed_code=await run_in_threadpool(_hash_otp, code),
        purpose=purpose,
        expires_at=expires,
    )

    db.add(db_otp)
    await db.commit()

    return code


async def verify_otp(
    db: AsyncSession,
    email: str,
    code: str,
    purpose: OTPPurpose,
    *, commit: bool = True,
) -> bool:
    result = await db.execute(
        select(OTP).where(
            OTP.email == email,
            OTP.purpose == purpose,
            OTP.is_used == False,  # noqa
        ).order_by(OTP.created_at.desc()).with_for_update()
    )

    db_otp = result.scalar_one_or_none()

    if not db_otp:
        raise ValueError("No active OTP")

    if _ensure_utc(db_otp.expires_at) < datetime.now(timezone.utc):
        raise ValueError("OTP expired")

    if db_otp.attempt_count >= settings.OTP_MAX_ATTEMPTS:
        raise ValueError("Too many attempts")

    if not await run_in_threadpool(_verify_otp_code, code, db_otp.hashed_code):
        db_otp.attempt_count += 1
        await db.commit()

        remaining = settings.OTP_MAX_ATTEMPTS - db_otp.attempt_count
        raise ValueError(f"Incorrect OTP ({remaining} left)")

    db_otp.is_used = True
    if commit:
        await db.commit()

    return True