import asyncio
from urllib.parse import urlencode, urlsplit
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.db.session import AsyncSessionLocal
from app.models.enums import NotificationType, UserRole
from app.models.notification import Notification
from app.models.project import Project
from app.models.repair_tracking import ReportFollow
from app.models.user import User
from app.utils.logger import logger


STAFF = (UserRole.admin, UserRole.superadmin)


def target_path(role, notification_id, report_id=None, project_id=None, *, deleted=False, comment=False, following=False):
    params = {"notification_id": notification_id}
    if role == UserRole.contractor:
        path = f"/contractorpanel/projects/{project_id}" if project_id and not deleted else "/contractorpanel/notifications"
    elif role in STAFF:
        path = "/adminpanel/reports"
        if report_id and not deleted:
            params["report"] = report_id
            if comment:
                params["tab"] = "messages"
    elif role == UserRole.citizen and following and not deleted:
        path = "/dashboard"
    else:
        path = "/dashboard/submissions" if report_id else "/dashboard/notifications"
        if report_id and not deleted:
            params.update(report_id=report_id, tab="messages" if comment else "details")
    fragment = "#repair-tracking" if role == UserRole.citizen and following and not deleted else ""
    return path + "?" + urlencode(params) + fragment


def email_link(path):
    base = settings.FRONTEND_URL.strip().rstrip("/")
    parsed = urlsplit(base)
    if parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise ValueError("Configure FRONTEND_URL as the web application URL.")
    return base + path


async def notify(
    db: AsyncSession, *, user_id: int, title: str, message: str,
    type: NotificationType = NotificationType.info, report_id: int | None = None,
    project_id: int | None = None, event_key: str | None = None,
    deleted: bool = False, project_access: bool = True, following: bool = False,
    recipient_role: UserRole | None = None,
) -> Notification | None:
    user = await db.get(User, user_id)
    if not user or not user.is_active or (recipient_role is not None and user.role != recipient_role):
        return None
    existing = await db.scalar(select(Notification).where(
        Notification.user_id == user_id, Notification.event_key == event_key,
    )) if event_key else None
    if existing:
        return None
    notification = Notification(
        user_id=user.id, recipient_role=user.role.value, title=title, message=message,
        type=type, report_id=None if deleted else report_id, subject_report_id=report_id,
        project_id=project_id, event_key=event_key, is_read=False,
        email_status="pending" if user.email_alerts and user.email else "skipped",
    )
    try:
        async with db.begin_nested():
            db.add(notification)
            await db.flush()
            notification.target_path = target_path(
                user.role, notification.id, report_id, project_id if project_access else None,
                deleted=deleted, comment=type == NotificationType.comment, following=following,
            )
    except IntegrityError:
        if event_key and await db.scalar(select(Notification.id).where(
            Notification.user_id == user_id, Notification.event_key == event_key,
        )):
            return None
        raise
    return notification


async def deliver_saved_notification(notification_id: int) -> None:
    from app.routers.ws import manager
    from app.services.email_service import send_notification_email

    try:
        async with AsyncSessionLocal() as db:
            notice = await db.get(Notification, notification_id)
            if not notice:
                return
            user = await db.get(User, notice.user_id)
            if not user or not user.is_active or user.role.value != notice.recipient_role:
                if notice.email_status == "pending":
                    notice.email_status = "skipped"
                    await db.commit()
                return
            if user.push_alerts:
                await manager.send_to_user(user.id, {
                    "event": "notification", "id": notice.id, "title": notice.title,
                    "message": notice.message, "type": notice.type.value,
                    "report_id": notice.report_id, "subject_report_id": notice.subject_report_id,
                    "project_id": notice.project_id,
                    "target_path": notice.target_path, "is_read": notice.is_read,
                    "created_at": notice.created_at.isoformat(),
                }, role=notice.recipient_role)

            if notice.email_status != "pending":
                return
            if not user.email_alerts or not user.email:
                notice.email_status = "skipped"
            else:
                for attempt in range(2):
                    try:
                        await asyncio.wait_for(send_notification_email(
                            email=user.email, title=notice.title, message=notice.message,
                            update_url=email_link(notice.target_path),
                        ), timeout=20)
                        notice.email_status = "sent"
                        break
                    except Exception:
                        logger.exception("Email delivery failed for notification %s (attempt %s)", notice.id, attempt + 1)
                        notice.email_status = "failed"
                        if attempt == 0:
                            await asyncio.sleep(1)
            await db.commit()
    except Exception:
        logger.exception("Could not deliver notification %s", notification_id)


async def deliver_batch(notification_ids):
    for start in range(0, len(notification_ids), 8):
        await asyncio.gather(*(
            deliver_saved_notification(notification_id)
            for notification_id in notification_ids[start:start + 8]
        ))


async def notify_many_background(events):
    ids = []
    for event in events:
        try:
            async with AsyncSessionLocal() as db:
                notice = await notify(db, **event)
                await db.commit()
                if notice:
                    ids.append(notice.id)
        except Exception:
            logger.exception("Could not create notification for user %s", event["user_id"])
    await deliver_batch(ids)


async def notify_background(*, user_id, **event):
    await notify_many_background([dict(user_id=user_id, **event)])


async def queue_report_event(
    db, tasks, report, *, title, message, project=None, previous_contractor_id=None,
    actor_id=None, type=NotificationType.info, event_key=None, deleted=False,
    followers=True, project_removed=False,
):
    if project is None:
        project = await db.scalar(select(Project).where(Project.report_id == report.id))
    contractor_id = project.contractor_id if project else None
    project_id = project.id if project else None
    assigned_admin = project.assigned_admin_id if project else None
    follower_ids = set()
    if followers:
        follower_ids.update(await db.scalars(select(ReportFollow.user_id).where(ReportFollow.report_id == report.id)))

    user_ids = follower_ids | {report.owner_id, contractor_id, previous_contractor_id}
    user_ids.discard(None)
    users = dict((await db.execute(select(User.id, User.role).where(
        User.is_active.is_(True), User.role.in_(STAFF) | User.id.in_(user_ids),
    ))).all())
    admins = {user_id for user_id, role in users.items() if role in STAFF}
    recipients = {assigned_admin} if assigned_admin in admins else admins
    recipients.update(user_id for user_id in (contractor_id, previous_contractor_id)
                      if users.get(user_id) == UserRole.contractor)
    recipients.update(user_id for user_id in follower_ids if users.get(user_id) == UserRole.citizen)
    if report.owner_id in users:
        recipients.add(report.owner_id)
    recipients.discard(actor_id)

    event_key = event_key or str(uuid4())
    events = []
    for user_id in sorted(recipients):
        removed = user_id == previous_contractor_id and user_id != contractor_id
        announce_removal = removed and not deleted and not project_removed
        events.append(dict(
            user_id=user_id, recipient_role=users[user_id], report_id=report.id, project_id=project_id,
            title="Project assignment ended" if announce_removal else title,
            message=f"You are no longer assigned to project #{project_id}." if announce_removal else message,
            type=type, event_key=event_key, deleted=deleted,
            project_access=(users[user_id] != UserRole.contractor or user_id == contractor_id) and not project_removed,
            following=user_id in follower_ids and user_id != report.owner_id,
        ))
    if events:
        tasks.add_task(notify_many_background, events)


async def queue_comment_event(db, tasks, report, comment, actor):
    await queue_report_event(
        db, tasks, report, actor_id=actor.id, followers=False, type=NotificationType.comment,
        event_key=f"comment:{comment.id}", title="New report comment",
        message=f"A new comment was added to report #{report.id}.",
    )
