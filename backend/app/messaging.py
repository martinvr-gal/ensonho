from __future__ import annotations

from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from .models import (
    ConversationRecord, ConversationStatusRecord, DisabledDefaultTemplateRecord, FavoriteAlertRecord, FavoriteRecord, ListingImportRecord, ListingRecord,
    MessageRecord, MessageTemplateRecord, RoleRecord, UserRecord, UserRoleRecord,
)


class ConversationUnavailable(Exception):
    pass


class MessageCursorUnavailable(Exception):
    pass


class SubscriptionRequired(Exception):
    pass


MESSAGE_PAGE_SIZE = 10


def utc_date(value: datetime | None) -> datetime | None:
    if value is not None and value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value


def display_name(user: UserRecord) -> str:
    return user.username or " ".join(part.strip() for part in (user.name, user.surname) if part and part.strip())


class MessagingService:
    def __init__(self, session_factory):
        self._session_factory = session_factory

    @staticmethod
    def _conversation(session, conversation_id: str, user_id: str):
        return session.scalar(select(ConversationRecord).where(
            ConversationRecord.id == conversation_id,
            or_(ConversationRecord.buyer_id == user_id, ConversationRecord.seller_id == user_id),
        ))

    def start(self, listing_id: str, buyer_id: str, body: str) -> str:
        with self._session_factory() as session:
            listing = session.scalar(select(ListingRecord).where(
                ListingRecord.id == listing_id, ListingRecord.status == "published",
            ).with_for_update())
            buyer = session.get(UserRecord, buyer_id)
            if not listing or not buyer or buyer.state != "active":
                raise ConversationUnavailable()
            imported = session.scalar(select(ListingImportRecord).where(
                ListingImportRecord.listing_id == listing_id,
            ))
            seller_id = imported.source_owner_id if imported else listing.owner_id
            seller = session.get(UserRecord, seller_id) if seller_id else None
            if not seller or seller.state != "active" or seller.id == buyer_id:
                raise ConversationUnavailable()
            conversation = session.scalar(select(ConversationRecord).where(
                ConversationRecord.listing_key == listing_id, ConversationRecord.buyer_id == buyer_id,
            ))
            if conversation and conversation.seller_id != seller_id:
                raise ConversationUnavailable()
            now = datetime.now(UTC)
            created = False
            if conversation is None:
                conversation = ConversationRecord(
                    id=str(uuid4()), listing_id=listing_id, listing_key=listing_id,
                    listing_title=listing.title, buyer_id=buyer_id, seller_id=seller_id,
                    status="inquiry", created_at=now, updated_at=now,
                )
                session.add(conversation)
                try:
                    session.flush()
                    created = True
                except IntegrityError:
                    session.rollback()
                    conversation = session.scalar(select(ConversationRecord).where(
                        ConversationRecord.listing_key == listing_id,
                        ConversationRecord.buyer_id == buyer_id,
                        ConversationRecord.seller_id == seller_id,
                    ))
                    if conversation is None:
                        raise
            if created and session.scalar(select(UserRoleRecord.user_id).join(
                RoleRecord, RoleRecord.id == UserRoleRecord.role_id
            ).where(UserRoleRecord.user_id == buyer_id, RoleRecord.name == "client")):
                insert = sqlite_insert if session.get_bind().dialect.name == "sqlite" else pg_insert
                session.execute(insert(FavoriteRecord).values(user_id=buyer_id, listing_id=listing_id,
                    created_at=now).on_conflict_do_nothing(index_elements=["user_id", "listing_id"]))
            session.add(MessageRecord(
                id=str(uuid4()), conversation_id=conversation.id, sender_id=buyer_id,
                body=body, created_at=now,
            ))
            conversation.updated_at = now
            session.commit()
            return conversation.id

    def list(self, user_id: str) -> list[dict]:
        with self._session_factory() as session:
            conversations = session.scalars(select(ConversationRecord).where(
                or_(ConversationRecord.buyer_id == user_id, ConversationRecord.seller_id == user_id),
            ).order_by(ConversationRecord.updated_at.desc(), ConversationRecord.id)).all()
            if not conversations:
                return []
            ids = [item.id for item in conversations]
            user_ids = {item.seller_id if item.buyer_id == user_id else item.buyer_id for item in conversations}
            names = {
                user.id: display_name(user)
                for user in session.scalars(select(UserRecord).where(UserRecord.id.in_(user_ids)))
            }
            unread = dict(session.execute(select(MessageRecord.conversation_id, func.count()).where(
                MessageRecord.conversation_id.in_(ids), MessageRecord.sender_id != user_id,
                MessageRecord.read_at.is_(None),
            ).group_by(MessageRecord.conversation_id)).all())
            return [{
                "id": item.id, "listing_id": item.listing_id, "listing_title": item.listing_title,
                "other_name": names.get(item.seller_id if item.buyer_id == user_id else item.buyer_id),
                "status": item.status if item.seller_id == user_id else None,
                "created_at": utc_date(item.created_at), "updated_at": utc_date(item.updated_at),
                "unread": unread.get(item.id, 0),
            } for item in conversations]

    def detail(self, conversation_id: str, user_id: str) -> dict | None:
        with self._session_factory() as session:
            conversation = self._conversation(session, conversation_id, user_id)
            if conversation is None:
                return None
            page = self._message_page(session, conversation.id, user_id)
            is_seller = conversation.seller_id == user_id
            history = session.scalars(select(ConversationStatusRecord).where(
                ConversationStatusRecord.conversation_id == conversation.id,
            ).order_by(ConversationStatusRecord.created_at, ConversationStatusRecord.id)).all() if is_seller else []
            other_id = conversation.seller_id if conversation.buyer_id == user_id else conversation.buyer_id
            other = session.get(UserRecord, other_id)
            return {
                "id": conversation.id, "listing_id": conversation.listing_id,
                "listing_title": conversation.listing_title,
                "other_name": display_name(other) if other else None,
                "status": conversation.status if is_seller else None,
                "can_manage_status": is_seller, "created_at": utc_date(conversation.created_at),
                **page,
                "status_history": [{
                    "status": item.status, "mine": item.changed_by == user_id, "created_at": utc_date(item.created_at),
                } for item in history],
            }

    @staticmethod
    def _message_page(session, conversation_id: str, user_id: str, before: str | None = None) -> dict:
        query = select(MessageRecord).where(MessageRecord.conversation_id == conversation_id)
        if before:
            cursor = session.scalar(select(MessageRecord).where(
                MessageRecord.id == before, MessageRecord.conversation_id == conversation_id,
            ))
            if cursor is None:
                raise MessageCursorUnavailable()
            query = query.where(or_(
                MessageRecord.created_at < cursor.created_at,
                (MessageRecord.created_at == cursor.created_at) & (MessageRecord.id < cursor.id),
            ))
        messages = session.scalars(query.order_by(
            MessageRecord.created_at.desc(), MessageRecord.id.desc(),
        ).limit(MESSAGE_PAGE_SIZE + 1)).all()
        return {
            "messages": [{
                "id": message.id, "body": message.body, "mine": message.sender_id == user_id,
                "created_at": utc_date(message.created_at), "read_at": utc_date(message.read_at),
            } for message in reversed(messages[:MESSAGE_PAGE_SIZE])],
            "has_more": len(messages) > MESSAGE_PAGE_SIZE,
        }

    def older_messages(self, conversation_id: str, user_id: str, before: str) -> dict | None:
        with self._session_factory() as session:
            if self._conversation(session, conversation_id, user_id) is None:
                return None
            return self._message_page(session, conversation_id, user_id, before)

    def send(self, conversation_id: str, user_id: str, body: str) -> bool:
        with self._session_factory() as session:
            conversation = self._conversation(session, conversation_id, user_id)
            if conversation is None:
                return False
            now = datetime.now(UTC)
            session.add(MessageRecord(
                id=str(uuid4()), conversation_id=conversation.id, sender_id=user_id,
                body=body, created_at=now,
            ))
            conversation.updated_at = now
            session.commit()
            return True

    def mark_read(self, conversation_id: str, user_id: str, message_ids: list[str]) -> bool:
        with self._session_factory() as session:
            if self._conversation(session, conversation_id, user_id) is None:
                return False
            session.execute(update(MessageRecord).where(
                MessageRecord.conversation_id == conversation_id,
                MessageRecord.id.in_(message_ids), MessageRecord.sender_id != user_id,
                MessageRecord.read_at.is_(None),
            ).values(read_at=datetime.now(UTC)))
            session.commit()
            return True

    def mark_all_notifications_read(self, user_id: str) -> None:
        with self._session_factory() as session:
            now = datetime.now(UTC)
            conversations = select(ConversationRecord.id).where(
                or_(ConversationRecord.buyer_id == user_id, ConversationRecord.seller_id == user_id)
            )
            session.execute(update(MessageRecord).where(
                MessageRecord.conversation_id.in_(conversations),
                MessageRecord.sender_id != user_id,
                MessageRecord.read_at.is_(None),
                MessageRecord.created_at <= now,
            ).values(read_at=now))
            session.execute(update(FavoriteAlertRecord).where(
                FavoriteAlertRecord.user_id == user_id,
                FavoriteAlertRecord.kind != "pending_price",
                FavoriteAlertRecord.read_at.is_(None),
                FavoriteAlertRecord.created_at <= now,
            ).values(read_at=now))
            session.commit()

    def change_status(self, conversation_id: str, user_id: str, status: str) -> bool:
        with self._session_factory() as session:
            conversation = session.scalar(select(ConversationRecord).where(
                ConversationRecord.id == conversation_id,
                ConversationRecord.seller_id == user_id,
            ).with_for_update())
            if conversation is None:
                return False
            if conversation.status != status:
                now = datetime.now(UTC)
                conversation.status = status
                conversation.updated_at = now
                session.add(ConversationStatusRecord(
                    id=str(uuid4()), conversation_id=conversation.id,
                    changed_by=user_id, status=status, created_at=now,
                ))
                session.commit()
            return True

    def seller_templates(self, user_id: str, action: str,
                         template_id: str | None = None, title: str = "", body: str = ""):
        with self._session_factory() as session:
            allowed = self._custom_templates_allowed(session, user_id, lock=action != "list")
            if action == "list":
                if not allowed:
                    return []
                templates = session.scalars(select(MessageTemplateRecord).where(
                    MessageTemplateRecord.owner_id == user_id,
                ).order_by(MessageTemplateRecord.created_at, MessageTemplateRecord.id)).all()
                return [{"id": item.id, "title": item.title, "body": item.body, "default_key": item.default_key, "enabled": item.enabled}
                        for item in templates]
            if not allowed:
                raise SubscriptionRequired()
            if action == "create":
                template = MessageTemplateRecord(id=str(uuid4()), owner_id=user_id, title=title,
                                                 body=body, created_at=datetime.now(UTC))
                session.add(template)
            else:
                template = session.scalar(select(MessageTemplateRecord).where(
                    MessageTemplateRecord.id == template_id, MessageTemplateRecord.owner_id == user_id,
                ))
                if template is None:
                    return None
                if action == "delete":
                    session.delete(template)
                    session.commit()
                    return {"ok": True}
                template.title, template.body = title, body
            session.commit()
            return {"id": template.id, "title": template.title, "body": template.body, "default_key": template.default_key, "enabled": template.enabled}

    def save_default_template(self, user_id: str, key: str, title: str, body: str) -> dict:
        with self._session_factory() as session:
            if not self._custom_templates_allowed(session, user_id, lock=True):
                raise SubscriptionRequired()
            if session.bind.dialect.name == "postgresql":
                from sqlalchemy.dialects.postgresql import insert
            else:
                from sqlalchemy.dialects.sqlite import insert
            statement = insert(MessageTemplateRecord).values(
                id=str(uuid4()), owner_id=user_id, default_key=key,
                title=title, body=body, created_at=datetime.now(UTC),
            ).on_conflict_do_update(
                index_elements=[MessageTemplateRecord.owner_id, MessageTemplateRecord.default_key],
                set_={"title": title, "body": body},
            )
            session.execute(statement)
            session.commit()
            item = session.scalar(select(MessageTemplateRecord).where(
                MessageTemplateRecord.owner_id == user_id, MessageTemplateRecord.default_key == key,
            ))
            return {"id": item.id, "title": item.title, "body": item.body, "default_key": item.default_key, "enabled": item.enabled}

    def set_personal_template_enabled(self, user_id: str, template_id: str, enabled: bool) -> dict | None:
        with self._session_factory() as session:
            if not self._custom_templates_allowed(session, user_id, lock=True):
                raise SubscriptionRequired()
            template = session.scalar(select(MessageTemplateRecord).where(
                MessageTemplateRecord.id == template_id,
                MessageTemplateRecord.owner_id == user_id,
                MessageTemplateRecord.default_key.is_(None),
            ))
            if template is None:
                return None
            template.enabled = enabled
            session.commit()
            return {"id": template.id, "title": template.title, "body": template.body,
                    "default_key": template.default_key, "enabled": template.enabled}

    @staticmethod
    def _custom_templates_allowed(session, user_id: str, lock: bool = False) -> bool:
        query = select(UserRecord).where(UserRecord.id == user_id)
        if lock:
            query = query.with_for_update()
        user = session.scalar(query)
        if user is None:
            return False
        is_owner = session.scalar(select(UserRoleRecord.user_id).join(
            RoleRecord, RoleRecord.id == UserRoleRecord.role_id
        ).where(UserRoleRecord.user_id == user_id, RoleRecord.name == "owner")) is not None
        return not is_owner or user.subscription_plan in ("benzaiten", "daikokuten")

    def can_customize_templates(self, user_id: str) -> bool:
        with self._session_factory() as session:
            return self._custom_templates_allowed(session, user_id)

    def disabled_default_templates(self, user_id: str) -> list[str]:
        with self._session_factory() as session:
            return list(session.scalars(select(DisabledDefaultTemplateRecord.default_key).where(
                DisabledDefaultTemplateRecord.owner_id == user_id,
            )).all())

    def set_default_template_enabled(self, user_id: str, key: str, enabled: bool) -> None:
        with self._session_factory() as session:
            if enabled:
                session.execute(delete(DisabledDefaultTemplateRecord).where(
                    DisabledDefaultTemplateRecord.owner_id == user_id,
                    DisabledDefaultTemplateRecord.default_key == key,
                ))
            else:
                if session.bind.dialect.name == "postgresql":
                    from sqlalchemy.dialects.postgresql import insert
                else:
                    from sqlalchemy.dialects.sqlite import insert
                session.execute(insert(DisabledDefaultTemplateRecord).values(
                    owner_id=user_id, default_key=key,
                ).on_conflict_do_nothing())
            session.commit()
