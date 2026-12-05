from sqlalchemy import (
    Boolean, Column, DateTime, Enum as SQLEnum,
    ForeignKey, Index, Integer, String, UniqueConstraint,
)
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.db.base import Base
from app.models.enums import NotificationType


class Notification(Base):
    __tablename__ = "notifications"
    __table_args__ = (
        UniqueConstraint("user_id", "event_key", name="uq_notification_recipient_event"),
        Index("ix_notifications_recipient_role", "user_id", "recipient_role"),
    )

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    report_id = Column(
        Integer,
        ForeignKey("reports.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    recipient_role = Column(String(16), nullable=False)
    event_key = Column(String(100), nullable=True)
    project_id = Column(Integer, nullable=True)
    subject_report_id = Column(Integer, nullable=True)
    target_path = Column(String, nullable=True)
    email_status = Column(String(16), nullable=False, default="skipped", server_default="skipped")

    title = Column(String, nullable=False)
    message = Column(String, nullable=False)

    type = Column(
        SQLEnum(NotificationType, name="notificationtype", create_type=True),
        default=NotificationType.info,
        nullable=False,
    )

    is_read = Column(Boolean, default=False)
    read_at = Column(DateTime(timezone=True), nullable=True)
    expires_at = Column(DateTime(timezone=True), nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now())

    # Relationships
    user = relationship("User", back_populates="notifications")
    report = relationship("Report", back_populates="notifications")