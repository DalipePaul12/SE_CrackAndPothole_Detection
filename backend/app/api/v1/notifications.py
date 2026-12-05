from datetime import datetime, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.middleware.auth_middleware import get_current_user, require_admin
from app.models.enums import NotificationType, UserRole
from app.models.notification import Notification
from app.models.user import User
from app.schemas.notification import NotificationResponse
from app.services.notification_service import deliver_batch, notify

router = APIRouter(prefix="/notifications", tags=["Notifications"])


# ── Schemas ───────────────────────────────────────────────────────────────────

class SendNotificationRequest(BaseModel):
    user_id: int | None = None
    role: UserRole | None = None
    event_key: str | None = Field(default=None, min_length=1, max_length=64)
    report_id: int | None = None
    title:     str = Field(min_length=1, max_length=255)
    message:   str = Field(min_length=1, max_length=5000)
    type:      str = "info"


# ── Helper ────────────────────────────────────────────────────────────────────

async def _get_notification_or_404(
    db: AsyncSession,
    notification_id: int,
    current_user: User,
) -> Notification:
    result = await db.execute(
        select(Notification).where(
            Notification.id == notification_id,
            Notification.user_id == current_user.id,
            Notification.recipient_role == current_user.role.value,
        )
    )
    notification = result.scalar_one_or_none()
    if not notification:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Notification not found.",
        )
    return notification


# ══════════════════════════════════════════════════════════════════════════════
# FIXED ROUTES (NO path parameters) — MUST be declared FIRST
# ══════════════════════════════════════════════════════════════════════════════

@router.get("", response_model=list[NotificationResponse])
async def list_notifications(
    limit: int = Query(default=50, ge=1, le=100),
    unread_only: bool = Query(default=False),
    report_id: int | None = Query(default=None, ge=1),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    List notifications for current user.

    Query params:
    - limit: Max notifications to return (1-100, default 50)
    - unread_only: If true, only return unread notifications
    """
    query = select(Notification).where(
        Notification.user_id == current_user.id,
        Notification.recipient_role == current_user.role.value,
    ).order_by(Notification.created_at.desc())

    if report_id is not None:
        query = query.where(Notification.subject_report_id == report_id)

    if unread_only:
        query = query.where(Notification.is_read == False)  # noqa: E712

    result = await db.execute(query.limit(limit))
    return result.scalars().all()


@router.get("/count")
async def get_notification_count(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get unread and total notification counts using COUNT(*) — no full-row fetch."""
    unread_count, total_count = (
        await db.execute(
            select(
                func.count(Notification.id).filter(Notification.is_read == False).label("unread"),  # noqa: E712
                func.count(Notification.id).label("total"),
            ).where(Notification.user_id == current_user.id, Notification.recipient_role == current_user.role.value)
        )
    ).one()
    return {
        "unread_count": unread_count,
        "total_count":  total_count,
    }


@router.post("/send", status_code=status.HTTP_201_CREATED)
async def send_notification(
    data: SendNotificationRequest,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    if (data.user_id is None) == (data.role is None):
        raise HTTPException(422, "Choose one recipient or role.")
    query = select(User.id, User.role).where(User.is_active.is_(True))
    query = query.where(User.id == data.user_id) if data.user_id is not None else query.where(User.role == data.role)
    from app.models.project import Project
    from app.models.report import Report

    report = await db.get(Report, data.report_id) if data.report_id is not None else None
    if data.report_id is not None and not report:
        raise HTTPException(404, "Report not found.")
    project = await db.scalar(select(Project).where(Project.report_id == report.id)) if report else None
    if report:
        query = query.where(
            User.role.in_((UserRole.admin, UserRole.superadmin))
            | ((User.role == UserRole.citizen) & (User.id == report.owner_id))
            | ((User.role == UserRole.contractor) & (User.id == (project.contractor_id if project else None))),
        )
    users = (await db.execute(query)).all()
    if not users:
        raise HTTPException(404, "No active recipients with access found.")
    ids = []
    for user_id, recipient_role in users:
        notice = await notify(
            db, user_id=user_id, recipient_role=recipient_role, title=data.title, message=data.message,
            type=NotificationType._value2member_map_.get(data.type, NotificationType.info),
            report_id=data.report_id, project_id=project.id if project else None,
            event_key=f"manual:{current_user.id}:{data.event_key}" if data.event_key else None,
        )
        if notice:
            ids.append(notice.id)
    await db.commit()
    if ids:
        background_tasks.add_task(deliver_batch, ids)
    return {"success": True, "id": ids[0] if ids else None, "count": len(ids)}


class NotificationPreferences(BaseModel):
    push_alerts: bool
    email_alerts: bool


@router.get("/preferences", response_model=NotificationPreferences)
async def get_preferences(current_user: User = Depends(get_current_user)):
    return current_user


@router.put("/preferences", response_model=NotificationPreferences)
async def update_preferences(
    data: NotificationPreferences,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    current_user.push_alerts = data.push_alerts
    current_user.email_alerts = data.email_alerts
    await db.commit()
    return current_user


@router.patch("/read-all", status_code=status.HTTP_200_OK)
async def mark_all_as_read(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Mark all notifications as read."""
    now = datetime.now(timezone.utc)
    await db.execute(
        update(Notification)
        .where(
            Notification.user_id == current_user.id,
            Notification.recipient_role == current_user.role.value,
            Notification.is_read == False,  # noqa: E712
        )
        .values(is_read=True, read_at=now)
    )
    await db.commit()
    return {"success": True, "message": "All notifications marked as read."}


@router.delete("/clear-all", status_code=status.HTTP_204_NO_CONTENT)
async def clear_all_notifications(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Delete all notifications for current user."""
    await db.execute(
        delete(Notification).where(Notification.user_id == current_user.id, Notification.recipient_role == current_user.role.value)
    )
    await db.commit()


# ══════════════════════════════════════════════════════════════════════════════
# PARAMETERIZED ROUTES — MUST come after all fixed routes
# ══════════════════════════════════════════════════════════════════════════════

@router.patch("/{notification_id}/read", response_model=NotificationResponse)
async def mark_as_read(
    notification_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Mark single notification as read."""
    notification = await _get_notification_or_404(db, notification_id, current_user)
    if not notification.is_read:
        notification.is_read = True
        notification.read_at = datetime.now(timezone.utc)
        await db.commit()
        await db.refresh(notification)
    return notification


@router.delete("/{notification_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_notification(
    notification_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Delete single notification."""
    notification = await _get_notification_or_404(db, notification_id, current_user)
    await db.delete(notification)
    await db.commit()