from __future__ import annotations

from datetime import UTC, datetime, timedelta
import logging
import re
from uuid import uuid4
from xml.etree.ElementTree import ParseError

import httpx
from sqlalchemy import case, delete, func, or_, select, text, update
from sqlalchemy.engine import URL
from sqlalchemy.exc import IntegrityError
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from .config import Settings, get_settings
from .database import Base, build_session_factory, migrate_sqlite_compatibility
from .exchange_rates import get_exchange_rates, is_price_drop_for_alert
from .import_parser import parse_candidate
from .models import (
    ConversationRecord,
    FavoriteRecord,
    FavoriteAlertRecord,
    HouseTypeRecord,
    InstagramSourceOwnerRecord,
    ListingImportMediaRecord,
    ListingImportRecord,
    ListingMediaRecord,
    ListingRecord,
    OfferTypeRecord,
    RoleRecord,
    RoomRecord,
    RoomTypeRecord,
    UserRecord,
    UserRoleRecord,
)
from .media_storage import SIGNED_URL_TTL_SECONDS, MediaStorageError, SupabaseMediaStorage
from .schemas import ImportedDraft, ImportedImage, InstagramImportRequest, InstagramPostLink, Listing, ListingCreate, Profile, ProfileUpdate
from .subscriptions import subscription_summary

HOUSE_TYPES = (
    "Detached house / 一戸建て (ikkodate)",
    "Apartment unit / 共同住宅 (kyodo jutaku)",
    "Row house / 長屋建て (nagaya)",
    "Other dwelling / その他",
    "Unclassified",
)

logger = logging.getLogger(__name__)

ROOM_TYPES = (
    "Bedroom / Dormitorio (寝室)",
    "Master bedroom / Dormitorio principal (主寝室)",
    "Children's room / Cuarto infantil (子供部屋)",
    "Guest room / Cuarto de invitados (客間)",
    "Japanese-style room / Washitsu (和室)",
    "Western-style room / Yōshitsu (洋室)",
    "Living room / Sala de estar (居間)",
    "Dining room / Comedor (ダイニング)",
    "Kitchen / Cociña (台所)",
    "Dining-kitchen / DK (ダイニングキッチン)",
    "Living-dining-kitchen / LDK (リビングダイニングキッチン)",
    "One-room / Studio (ワンルーム)",
    "Study / Den (書斎)",
    "Service room / Nando (納戸)",
    "Bathroom / Bath (浴室)",
    "Shower room (シャワールーム)",
    "Toilet (トイレ)",
    "Washroom / Vanity (洗面所)",
    "Laundry area (洗濯機置場)",
    "Genkan / Entryway (玄関)",
    "Hall / Corridor (廊下)",
    "Closet (クローゼット)",
    "Oshiire / Futon closet (押入れ)",
    "Walk-in closet (ウォークインクローゼット)",
    "Shoe storage / Getabako (下駄箱)",
    "Pantry (パントリー)",
    "Loft (ロフト)",
    "Balcony (バルコニー)",
    "Engawa / Veranda (縁側)",
    "Terrace (テラス)",
    "Garage (車庫)",
    "Storehouse / Kura (蔵)",
)


class ListingService:
    def __init__(self, database_url: str | URL) -> None:
        self._engine, self._session_factory = build_session_factory(database_url)
        if self._engine.dialect.name == "sqlite":
            Base.metadata.create_all(self._engine)
        else:
            Base.metadata.create_all(self._engine, tables=[
                table for table in Base.metadata.sorted_tables
                if table.name not in {"conversations", "conversation_messages", "conversation_status_history", "message_templates", "disabled_default_templates", "favorite_listings", "favorite_alerts"}
            ])
        migrate_sqlite_compatibility(self._engine)
        self._seed_reference_data()

    def _seed_reference_data(self) -> None:
        with self._session_factory() as session:
            for name in ("client", "owner", "admin"):
                if session.scalar(select(RoleRecord.id).where(RoleRecord.name == name)) is None:
                    session.add(RoleRecord(name=name))
            for name in ("sale", "rent", "both"):
                if session.scalar(select(OfferTypeRecord.id).where(OfferTypeRecord.name == name)) is None:
                    session.add(OfferTypeRecord(name=name))
            for name in HOUSE_TYPES:
                if session.scalar(select(HouseTypeRecord.id).where(HouseTypeRecord.name == name)) is None:
                    session.add(HouseTypeRecord(name=name))
            for name in ROOM_TYPES:
                if session.scalar(select(RoomTypeRecord.id).where(RoomTypeRecord.name == name)) is None:
                    session.add(RoomTypeRecord(name=name))
            session.commit()

    def has_role(self, user_id: str, role: str) -> bool:
        with self._session_factory() as session:
            return session.scalar(
                select(UserRoleRecord.user_id)
                .join(RoleRecord, RoleRecord.id == UserRoleRecord.role_id)
                .where(UserRoleRecord.user_id == user_id, RoleRecord.name == role)
            ) is not None

    def advertiser_subscriptions(self) -> list[dict]:
        with self._session_factory() as session:
            users = session.execute(select(UserRecord.id, UserRecord.name, UserRecord.username,
                                           UserRecord.subscription_plan, UserRecord.extra_agents, UserRecord.extra_mega_promotions)
                .join(UserRoleRecord, UserRoleRecord.user_id == UserRecord.id)
                .join(RoleRecord, RoleRecord.id == UserRoleRecord.role_id)
                .where(RoleRecord.name == "owner")
                .order_by(UserRecord.name, UserRecord.id)).all()
            return [{"id": user.id, "name": user.name, "username": user.username,
                     "plan": user.subscription_plan, "extra_agents": user.extra_agents,
                     "extra_mega_promotions": user.extra_mega_promotions} for user in users]

    def advertiser_subscription(self, user_id: str) -> dict | None:
        with self._session_factory() as session:
            user = session.get(UserRecord, user_id)
            if user is None:
                return None
            return subscription_summary(user.subscription_plan, user.extra_agents, user.extra_mega_promotions)

    def set_advertiser_subscription(self, user_id: str, plan: str, extra_agents: int, extra_mega_promotions: int) -> bool:
        with self._session_factory() as session:
            user = session.scalar(select(UserRecord).join(UserRoleRecord, UserRoleRecord.user_id == UserRecord.id)
                .join(RoleRecord, RoleRecord.id == UserRoleRecord.role_id)
                .where(UserRecord.id == user_id, RoleRecord.name == "owner").with_for_update())
            if user is None:
                return False
            user.subscription_plan = plan
            user.extra_agents = extra_agents
            user.extra_mega_promotions = extra_mega_promotions
            session.commit()
            return True

    def can_favorite(self, user_id: str) -> bool:
        with self._session_factory() as session:
            return session.scalar(select(UserRoleRecord.user_id)
                .join(RoleRecord, RoleRecord.id == UserRoleRecord.role_id)
                .join(UserRecord, UserRecord.id == UserRoleRecord.user_id)
                .where(UserRoleRecord.user_id == user_id, RoleRecord.name == "client",
                       UserRecord.state == "active")) is not None

    def favorite_ids(self, user_id: str) -> list[str]:
        with self._session_factory() as session:
            return list(session.scalars(select(FavoriteRecord.listing_id)
                .join(ListingRecord, ListingRecord.id == FavoriteRecord.listing_id)
                .where(FavoriteRecord.user_id == user_id, self._public_listing_condition())
                .order_by(FavoriteRecord.created_at.desc(), FavoriteRecord.listing_id)))

    @staticmethod
    def _public_listing_condition():
        cutoff = datetime.now(UTC) - timedelta(days=get_settings().sold_visibility_days)
        return or_(ListingRecord.status == "published",
                   (ListingRecord.status == "sold") & (ListingRecord.sold_at > cutoff))

    @staticmethod
    def _create_alerts(session, record, kind: str, now: datetime, **values) -> None:
        users = session.scalars(select(FavoriteRecord.user_id).where(
            FavoriteRecord.listing_id == record.id
        )).all()
        session.add_all([FavoriteAlertRecord(
            id=str(uuid4()), user_id=user_id, listing_key=record.id,
            listing_title=record.title, kind=kind, created_at=now, **values,
        ) for user_id in users])

    def favorite_alerts(self, user_id: str) -> dict:
        with self._session_factory() as session:
            has_pending = session.scalar(select(FavoriteAlertRecord.id).where(
                FavoriteAlertRecord.user_id == user_id, FavoriteAlertRecord.kind == "pending_price",
            ).limit(1)) is not None
        pending_error = False
        if has_pending:
            try:
                rates = get_exchange_rates()["rates"]
            except (httpx.HTTPError, ValueError, ParseError) as error:
                logger.warning("Non foi posible calcular avisos de cambio de moeda: %s", error)
                pending_error = True
            else:
                with self._session_factory() as session:
                    pending = session.scalars(select(FavoriteAlertRecord).where(
                        FavoriteAlertRecord.user_id == user_id,
                        FavoriteAlertRecord.kind == "pending_price",
                    ).with_for_update()).all()
                    for alert in pending:
                        drop = is_price_drop_for_alert(
                            alert.previous_amount, alert.previous_currency,
                            alert.current_amount, alert.current_currency, rates,
                        )
                        if drop is None:
                            pending_error = True
                        elif drop:
                            alert.kind = "price_drop"
                        else:
                            session.delete(alert)
                    session.commit()
        with self._session_factory() as session:
            visible = session.scalars(select(FavoriteAlertRecord).where(
                FavoriteAlertRecord.user_id == user_id,
                FavoriteAlertRecord.kind != "pending_price",
                FavoriteAlertRecord.deleted_at.is_(None),
            ).order_by(FavoriteAlertRecord.created_at.desc(), FavoriteAlertRecord.id)).all()
            unread = session.scalar(select(func.count()).select_from(FavoriteAlertRecord).where(
                FavoriteAlertRecord.user_id == user_id,
                FavoriteAlertRecord.kind != "pending_price",
                FavoriteAlertRecord.read_at.is_(None),
            ))
            unread_listing_ids = list(session.scalars(select(FavoriteAlertRecord.listing_key).where(
                FavoriteAlertRecord.user_id == user_id,
                FavoriteAlertRecord.kind != "pending_price",
                FavoriteAlertRecord.read_at.is_(None),
            ).distinct()))
            unread_reasons = session.execute(select(
                FavoriteAlertRecord.listing_key, FavoriteAlertRecord.kind,
            ).where(
                FavoriteAlertRecord.user_id == user_id,
                FavoriteAlertRecord.kind != "pending_price",
                FavoriteAlertRecord.read_at.is_(None),
            ).distinct()).all()
            return {"items": [{
                "id": item.id, "listing_id": item.listing_key, "listing_title": item.listing_title,
                "kind": item.kind, "price_kind": item.price_kind,
                "previous_amount": item.previous_amount, "previous_currency": item.previous_currency,
                "current_amount": item.current_amount, "current_currency": item.current_currency,
                "created_at": item.created_at, "read_at": item.read_at,
            } for item in visible], "unread": unread, "unread_listing_ids": unread_listing_ids,
                "unread_reasons": [{"listing_id": listing_id, "kind": kind} for listing_id, kind in unread_reasons],
                "pending_error": pending_error}

    def read_listing_alerts(self, user_id: str, listing_id: str) -> bool:
        with self._session_factory() as session:
            favorite = session.scalar(select(FavoriteRecord.listing_id).where(
                FavoriteRecord.user_id == user_id, FavoriteRecord.listing_id == listing_id,
            ))
            if favorite is None:
                return False
            now = datetime.now(UTC)
            session.execute(update(FavoriteAlertRecord).where(
                FavoriteAlertRecord.user_id == user_id,
                FavoriteAlertRecord.listing_key == listing_id,
                FavoriteAlertRecord.kind != "pending_price",
                FavoriteAlertRecord.created_at <= now,
            ).values(read_at=func.coalesce(FavoriteAlertRecord.read_at, now),
                     deleted_at=func.coalesce(FavoriteAlertRecord.deleted_at, now)))
            session.commit()
            return True

    def update_favorite_alert(self, user_id: str, alert_id: str | None, action: str) -> bool:
        with self._session_factory() as session:
            query = update(FavoriteAlertRecord).where(
                FavoriteAlertRecord.user_id == user_id, FavoriteAlertRecord.kind != "pending_price",
            )
            if alert_id is not None:
                query = query.where(FavoriteAlertRecord.id == alert_id, FavoriteAlertRecord.deleted_at.is_(None))
            if action == "read":
                query = query.values(read_at=func.coalesce(FavoriteAlertRecord.read_at, datetime.now(UTC)))
            else:
                query = query.values(deleted_at=datetime.now(UTC))
            result = session.execute(query)
            session.commit()
            return alert_id is None or result.rowcount > 0

    def add_favorite(self, user_id: str, listing_id: str) -> bool:
        with self._session_factory() as session:
            listing = session.scalar(select(ListingRecord.id).where(
                ListingRecord.id == listing_id, ListingRecord.status == "published").with_for_update())
            if listing is None:
                return False
            insert = sqlite_insert if self._engine.dialect.name == "sqlite" else pg_insert
            session.execute(insert(FavoriteRecord).values(user_id=user_id, listing_id=listing_id,
                created_at=datetime.now(UTC)).on_conflict_do_nothing(index_elements=["user_id", "listing_id"]))
            session.commit()
            return True

    def remove_favorite(self, user_id: str, listing_id: str) -> None:
        with self._session_factory() as session:
            session.execute(delete(FavoriteRecord).where(
                FavoriteRecord.user_id == user_id, FavoriteRecord.listing_id == listing_id))
            session.commit()

    def user_name(self, user_id: str) -> str | None:
        with self._session_factory() as session:
            return session.scalar(select(UserRecord.name).where(UserRecord.id == user_id))

    def has_seller_conversation(self, user_id: str) -> bool:
        with self._session_factory() as session:
            return session.scalar(select(ConversationRecord.id).where(
                ConversationRecord.seller_id == user_id,
            ).limit(1)) is not None

    def profile(self, user_id: str) -> Profile | None:
        with self._session_factory() as session:
            record = session.get(UserRecord, user_id)
            if record is None:
                return None
            owner = session.scalar(
                select(UserRoleRecord.user_id).join(RoleRecord, RoleRecord.id == UserRoleRecord.role_id)
                .where(UserRoleRecord.user_id == user_id, RoleRecord.name == "owner")
            ) is not None
            return Profile(
                name=record.name, surname=record.surname, username=record.username, email=record.email,
                phone_number=record.phone_number, instagram_username=record.instagram_username,
                can_manage_homes=owner,
            )

    def update_profile(self, user_id: str, payload: ProfileUpdate) -> bool:
        with self._session_factory() as session:
            record = session.get(UserRecord, user_id)
            if record is None:
                return False
            for key, value in payload.model_dump().items():
                if key in {"username", "phone_number", "instagram_username"} and not value:
                    value = None
                setattr(record, key, value)
            try:
                session.commit()
            except IntegrityError:
                session.rollback()
                if payload.username and session.scalar(select(UserRecord.id).where(
                    func.lower(UserRecord.username) == payload.username, UserRecord.id != user_id,
                )):
                    raise ValueError("Username already in use")
                raise
            return True

    def archived_count(self) -> int:
        with self._session_factory() as session:
            return session.scalar(select(func.count()).select_from(ListingRecord).where(
                ListingRecord.status == "archived"
            ))

    def email_for_username(self, username: str) -> str | None:
        with self._session_factory() as session:
            return session.scalar(select(UserRecord.email).where(
                func.lower(UserRecord.username) == username.lower(), UserRecord.state == "active",
            ))

    def list(self, media_storage=None, listing_id: str | None = None,
             owner_id: str | None = None, status: str | None = "published", viewer_id: str | None = None) -> list[Listing]:
        with self._session_factory() as session:
            query = select(ListingRecord)
            is_admin = False
            if status == "published":
                public = self._public_listing_condition()
                if viewer_id and listing_id:
                    is_admin = session.scalar(select(UserRoleRecord.user_id).join(
                        RoleRecord, RoleRecord.id == UserRoleRecord.role_id
                    ).where(UserRoleRecord.user_id == viewer_id, RoleRecord.name == "admin")) is not None
                    private_sold = ListingRecord.status == "sold"
                    if not is_admin:
                        private_sold = private_sold & (ListingRecord.owner_id == viewer_id)
                    public = or_(public, private_sold)
                query = query.where(public)
            elif status is not None:
                query = query.where(ListingRecord.status == status)
            if owner_id is not None:
                query = query.where(ListingRecord.owner_id == owner_id)
            if listing_id is not None:
                query = query.where(ListingRecord.id == listing_id)
            records = session.scalars(
                query.order_by(ListingRecord.created_at.desc())
            ).all()
            listings = [self._to_schema(record) for record in records]
            by_id = {listing.id: listing for listing in listings}
            owners = {
                user_id: (username or name or "").strip() or None
                for user_id, username, name in session.execute(
                    select(UserRecord.id, UserRecord.username, UserRecord.name)
                    .where(UserRecord.id.in_({record.owner_id for record in records}))
                )
            } if records else {}
            unassigned_imports = set(session.scalars(
                select(ListingImportRecord.listing_id).where(
                    ListingImportRecord.listing_id.in_(by_id),
                    ListingImportRecord.source_owner_id.is_(None),
                )
            )) if by_id else set()
            for listing in listings:
                if listing.id not in unassigned_imports:
                    listing.seller_name = owners.get(listing.owner_id)
            media = session.scalars(
                select(ListingMediaRecord)
                .where(ListingMediaRecord.listing_id.in_(by_id))
                .order_by(ListingMediaRecord.listing_id, ListingMediaRecord.position)
            ).all() if by_id else []
            if media and media_storage is None:
                raise InstagramImportConfigurationError("O almacenamento de imaxes non está configurado")
            records_by_id = {record.id: record for record in records}
            groups = {}
            for item in media:
                record = records_by_id[item.listing_id]
                key = record.id if record.status == "sold" else None
                groups.setdefault(key, []).append(item)
            for key, items in groups.items():
                for start in range(0, len(items), 100):
                    batch = items[start:start + 100]
                    expires_in = SIGNED_URL_TTL_SECONDS
                    if key:
                        record = records_by_id[key]
                        sold_at = record.sold_at
                        if sold_at.tzinfo is None:
                            sold_at = sold_at.replace(tzinfo=UTC)
                        remaining = (sold_at + timedelta(days=get_settings().sold_visibility_days) - datetime.now(UTC)).total_seconds()
                        if remaining <= 0 and not (is_admin or (viewer_id and record.owner_id == viewer_id) or owner_id == record.owner_id):
                            continue
                        if 0 < remaining < SIGNED_URL_TTL_SECONDS:
                            expires_in = int(remaining)
                            if expires_in < 1:
                                continue
                    urls = media_storage.create_signed_urls([item.storage_path for item in batch], expires_in=expires_in)
                    for item, url in zip(batch, urls):
                        by_id[item.listing_id].images.append(
                            ImportedImage(position=item.position, media_type=item.media_type, url=url)
                        )
            return listings

    def edit_owned(self, listing_id: str, owner_id: str, payload: ListingCreate) -> bool:
        with self._session_factory() as session:
            record = session.scalar(select(ListingRecord).where(
                ListingRecord.id == listing_id, ListingRecord.owner_id == owner_id,
                ListingRecord.status.in_(("published", "archived")),
            ).with_for_update())
            if record is None:
                return False
            values = payload.model_dump(exclude={"house_type_id"})
            values["mode"] = payload.mode.value
            values["prefecture"] = payload.prefecture or ""
            values["city"] = payload.city or ""
            values["offer_type_id"] = session.scalar(
                select(OfferTypeRecord.id).where(OfferTypeRecord.name == payload.mode.value)
            )
            values["updated_at"] = datetime.now(UTC)
            if record.status == "published":
                for prefix in ("sale_price", "monthly_rent"):
                    previous, previous_currency = getattr(record, f"{prefix}_amount"), getattr(record, f"{prefix}_currency")
                    current, currency = values[f"{prefix}_amount"], values[f"{prefix}_currency"]
                    if previous is None or current is None or not previous_currency or not currency:
                        continue
                    drop = is_price_drop_for_alert(previous, previous_currency, current, currency, None)
                    if drop is False:
                        continue
                    self._create_alerts(session, record, "price_drop" if drop else "pending_price",
                        values["updated_at"], price_kind=prefix, previous_amount=previous,
                        previous_currency=previous_currency, current_amount=current, current_currency=currency)
            for name, value in values.items():
                setattr(record, name, value)
            self._capture_original_prices(record)
            session.commit()
            return True

    def change_status(self, listing_id: str, expected: str, target: str, owner_id: str | None = None) -> bool:
        with self._session_factory() as session:
            query = select(ListingRecord).where(ListingRecord.id == listing_id, ListingRecord.status == expected)
            if owner_id is not None:
                query = query.where(ListingRecord.owner_id == owner_id)
            record = session.scalar(query.with_for_update())
            if record is None:
                return False
            if target == "sold" and record.mode == "rent":
                return False
            now = datetime.now(UTC)
            if expected == "published" and target in ("sold", "archived"):
                self._create_alerts(session, record, "sold" if target == "sold" else "unavailable", now)
            record.status = target
            record.sold_at = now if target == "sold" else None
            record.updated_at = now
            session.commit()
            return True

    def delete_owned(self, listing_id: str, owner_id: str, media_storage=None) -> bool:
        with self._session_factory() as session:
            record = session.scalar(select(ListingRecord).where(
                ListingRecord.id == listing_id, ListingRecord.owner_id == owner_id,
                ListingRecord.status.in_(("published", "archived", "sold")),
            ).with_for_update())
            if record is None:
                return False
            if record.status == "published":
                self._create_alerts(session, record, "unavailable", datetime.now(UTC))
            paths = session.scalars(select(ListingMediaRecord.storage_path).where(
                ListingMediaRecord.listing_id == listing_id
            )).all()
            owned_paths = [path for path in paths if path.startswith(f"{owner_id}/owner/")]
            if owned_paths:
                if media_storage is None:
                    raise InstagramImportConfigurationError("O almacenamento de imaxes non está configurado")
                media_storage.delete_images(owned_paths)
            session.execute(update(ListingImportRecord).where(
                ListingImportRecord.listing_id == listing_id
            ).values(listing_id=None))
            if self._engine.dialect.name == "sqlite":
                session.execute(update(ConversationRecord).where(
                    ConversationRecord.listing_id == listing_id
                ).values(listing_id=None))
                session.execute(delete(FavoriteRecord).where(FavoriteRecord.listing_id == listing_id))
            session.execute(delete(RoomRecord).where(RoomRecord.listing_id == listing_id))
            session.execute(delete(ListingMediaRecord).where(ListingMediaRecord.listing_id == listing_id))
            session.delete(record)
            session.commit()
            return True

    def approve_import(self, import_id: str, payload: ListingCreate, admin_id: str) -> Listing | None:
        with self._session_factory() as session:
            changed = session.execute(
                update(ListingImportRecord)
                .where(ListingImportRecord.id == import_id,
                       ListingImportRecord.status == "pending_review",
                       ListingImportRecord.listing_id.is_(None))
                .values(status="imported")
            )
            if changed.rowcount != 1:
                session.rollback()
                return None
            imported = session.get(ListingImportRecord, import_id)
            offer_type_id = session.scalar(
                select(OfferTypeRecord.id).where(OfferTypeRecord.name == payload.mode.value)
            )
            house_type_id = payload.house_type_id or session.scalar(
                select(HouseTypeRecord.id).where(HouseTypeRecord.name == "Unclassified")
            )
            now = datetime.now(UTC)
            listing = ListingRecord(
                id=str(uuid4()), owner_id=imported.source_owner_id or imported.user_id or admin_id,
                status="published", published_at=now, created_at=now, updated_at=now,
                prefecture=payload.prefecture or "", city=payload.city or "",
                mode=payload.mode.value, offer_type_id=offer_type_id, house_type_id=house_type_id,
                **payload.model_dump(exclude={"mode", "prefecture", "city", "house_type_id"}),
            )
            self._capture_original_prices(listing)
            session.add(listing)
            session.flush()
            for item in session.scalars(
                select(ListingImportMediaRecord).where(ListingImportMediaRecord.import_id == import_id)
            ):
                session.add(ListingMediaRecord(
                    id=str(uuid4()), listing_id=listing.id, storage_path=item.storage_path,
                    media_type=item.media_type, position=item.position, created_at=now,
                ))
            imported.listing_id = listing.id
            session.commit()
            return self._to_schema(listing)

    def update_import_review(self, import_id: str, action: str) -> bool:
        expected = "rejected" if action == "restore" else "pending_review"
        values = {
            "defer": {"review_deferred_at": datetime.now(UTC)},
            "reject": {"status": "rejected"},
            "restore": {"status": "pending_review", "review_deferred_at": None},
        }[action]
        with self._session_factory() as session:
            result = session.execute(
                update(ListingImportRecord)
                .where(ListingImportRecord.id == import_id,
                       ListingImportRecord.status == expected,
                       ListingImportRecord.listing_id.is_(None))
                .values(**values)
            )
            session.commit()
            return result.rowcount == 1

    def create(self, payload: ListingCreate, owner_id: str, *, published: bool = False,
               images: list[str] | None = None) -> Listing:
        with self._session_factory() as session:
            offer_type_id = session.scalar(
                select(OfferTypeRecord.id).where(OfferTypeRecord.name == payload.mode.value)
            )
            house_type_id = payload.house_type_id or session.scalar(
                select(HouseTypeRecord.id).where(HouseTypeRecord.name == "Unclassified")
            )
            now = datetime.now(UTC)
            record = ListingRecord(
                id=str(uuid4()),
                created_at=now,
                updated_at=now,
                owner_id=owner_id,
                status="published" if published else "draft",
                published_at=now if published else None,
                prefecture=payload.prefecture or "",
                city=payload.city or "",
                mode=payload.mode.value,
                offer_type_id=offer_type_id,
                house_type_id=house_type_id,
                **payload.model_dump(
                    exclude={"mode", "prefecture", "city", "house_type_id"}
                ),
            )
            if published:
                self._capture_original_prices(record)
            session.add(record)
            session.flush()
            for position, path in enumerate(images or []):
                session.add(ListingMediaRecord(id=str(uuid4()), listing_id=record.id,
                    storage_path=path, media_type="image", position=position, created_at=now))
            session.flush()
            result = self._to_schema(record)
            session.commit()
            return result

    @staticmethod
    def _capture_original_prices(record: ListingRecord) -> None:
        for prefix in ("sale_price", "monthly_rent"):
            if getattr(record, f"original_{prefix}_amount") is None:
                setattr(record, f"original_{prefix}_amount", getattr(record, f"{prefix}_amount"))
                setattr(record, f"original_{prefix}_currency", getattr(record, f"{prefix}_currency"))

    @staticmethod
    def _to_schema(record: ListingRecord) -> Listing:
        return Listing.model_validate(record, from_attributes=True)


class InstagramImportService:
    def __init__(
        self,
        settings: Settings | None = None,
        transport: httpx.BaseTransport | None = None,
        database_url: str | URL | None = None,
        media_storage: SupabaseMediaStorage | None = None,
    ) -> None:
        self._settings = settings or get_settings()
        self._transport = transport
        self._media_storage = media_storage
        if self._media_storage is None and self._settings.supabase_service_role_key:
            self._media_storage = SupabaseMediaStorage(self._settings)
        self._engine = None
        self._session_factory = None
        if database_url is not None:
            self._engine, self._session_factory = build_session_factory(database_url)
            InstagramSourceOwnerRecord.__table__.create(self._engine, checkfirst=True)
            ListingImportRecord.__table__.create(self._engine, checkfirst=True)
            ListingImportMediaRecord.__table__.create(self._engine, checkfirst=True)
            if self._engine.dialect.name == "postgresql":
                with self._engine.begin() as connection:
                    connection.execute(
                        text("alter table public.listing_import_media enable row level security")
                    )

    def preview_post_link(self, source: InstagramPostLink) -> ImportedDraft:
        token = self._settings.instagram_graph_access_token
        if not token:
            raise InstagramImportConfigurationError("INSTAGRAM_GRAPH_ACCESS_TOKEN non está configurado")
        api_root = f"https://graph.facebook.com/{self._settings.instagram_graph_api_version}"
        headers = {"Authorization": f"Bearer {token}"}
        fields = ("id,caption,media_type,permalink,timestamp,media_url,thumbnail_url,"
                  "children{media_type,media_url,thumbnail_url}")
        try:
            with httpx.Client(timeout=20, transport=self._transport) as client:
                accounts = self._get_graph_object(client, f"{api_root}/me/assigned_instagram_accounts",
                    headers=headers, params={"fields": "id,username", "limit": 100}).get("data", [])
                if len(accounts) != 1:
                    raise InstagramImportConfigurationError("Precísase unha única conta de Instagram compartida coa app")
                account_id = str(accounts[0]["id"])
                def media_page(cursor, limit, requested_fields):
                    page = f".limit({limit})" + (f".after({cursor})" if cursor else "")
                    discovery = self._get_graph_object(client, f"{api_root}/{account_id}", headers=headers,
                        params={"fields": f"business_discovery.username({source.username})"
                                          f"{{id,username,media{page}{{{requested_fields}}}}}"}).get("business_discovery")
                    if not discovery:
                        raise InstagramPostNotFound("Non se atopou a conta profesional")
                    return discovery

                def matches(post):
                    try:
                        return InstagramPostLink(username=source.username, url=post.get("permalink", "")).url == source.url
                    except ValueError:
                        return False

                def next_cursor(media):
                    cursor = media.get("paging", {}).get("cursors", {}).get("after")
                    if cursor and (not isinstance(cursor, str) or not re.fullmatch(r"[A-Za-z0-9_=-]{1,1024}", cursor)):
                        raise InstagramGraphAPIError("Paxinación de Instagram non válida")
                    return cursor

                cursor = None
                seen = set()
                for _ in range(40):
                    discovery = media_page(cursor, 50, "id,permalink")
                    media = discovery.get("media", {})
                    posts = media.get("data", [])
                    if any(matches(post) for post in posts):
                        detail_cursor = cursor
                        for _ in range(5):
                            detail = media_page(detail_cursor, 10, "id,permalink").get("media", {})
                            if any(matches(post) for post in detail.get("data", [])):
                                expanded = media_page(detail_cursor, 10, fields)
                                match = next((post for post in expanded.get("media", {}).get("data", []) if matches(post)), None)
                                if match and match.get("id"):
                                    return self._post_to_draft(str(expanded.get("id", "")), source.username, match, True)
                                raise InstagramGraphAPIError("A publicación cambiou durante a consulta; inténtao de novo")
                            next_detail = next_cursor(detail)
                            if not next_detail or next_detail == detail_cursor:
                                break
                            detail_cursor = next_detail
                        raise InstagramGraphAPIError("A publicación cambiou durante a consulta; inténtao de novo")
                    if not posts:
                        raise InstagramPostNotFound("Non se atopou a publicación nesta conta")
                    cursor = next_cursor(media)
                    if not cursor:
                        raise InstagramPostNotFound("Non se atopou a publicación nesta conta")
                    if cursor in seen:
                        raise InstagramGraphAPIError("Paxinación de Instagram non válida")
                    seen.add(cursor)
                raise InstagramPostNotFound("A publicación non se atopou nas primeiras 2000 publicacións da conta")
        except httpx.TimeoutException as error:
            raise InstagramGraphAPIError("Instagram Graph API esgotou o tempo de espera") from error
        except httpx.RequestError as error:
            raise InstagramGraphAPIError("Non foi posible conectar con Instagram Graph API") from error

    def import_posts(
        self,
        payload: InstagramImportRequest,
        user_id: str,
    ) -> tuple[str, list[ImportedDraft]]:
        access_token = self._settings.instagram_graph_access_token
        if not access_token:
            raise InstagramImportConfigurationError(
                "INSTAGRAM_GRAPH_ACCESS_TOKEN non está configurado"
            )
        if not payload.dry_run and self._session_factory is None:
            raise InstagramImportConfigurationError(
                "A persistencia das importacións non está configurada"
            )

        api_root = f"https://graph.facebook.com/{self._settings.instagram_graph_api_version}"
        headers = {"Authorization": f"Bearer {access_token}"}
        fields = (
            "id,caption,media_type,permalink,timestamp,media_url,thumbnail_url,"
            "children{media_type,media_url,thumbnail_url}"
        )

        try:
            with httpx.Client(timeout=20, transport=self._transport) as client:
                account_id = payload.account_id
                if account_id is None:
                    result = self._get_graph_object(
                        client,
                        f"{api_root}/me/assigned_instagram_accounts",
                        headers=headers,
                        params={"fields": "id,username", "limit": 100},
                    )
                    accounts = result.get("data", [])
                    if not accounts:
                        raise InstagramGraphAPIError(
                            "O token non ten ningunha conta de Instagram compartida coa app"
                        )
                    if len(accounts) != 1:
                        raise InstagramGraphAPIError(
                            "O token ten varias contas compartidas; indica account_id explicitamente"
                        )
                    account_id = str(accounts[0]["id"])

                posts_with_accounts: list[tuple[str, str | None, dict]] = []
                if payload.usernames:
                    for username in payload.usernames:
                        discovery = self._get_graph_object(
                            client,
                            f"{api_root}/{account_id}",
                            headers=headers,
                            params={
                                "fields": (
                                    f"business_discovery.username({username})"
                                    f"{{id,username,media.limit({payload.limit}){{{fields}}}}}"
                                )
                            },
                        ).get("business_discovery")
                        if not discovery:
                            continue
                        target_account_id = str(discovery.get("id", ""))
                        for post in discovery.get("media", {}).get("data", []):
                            posts_with_accounts.append((target_account_id, username, post))
                elif payload.post_ids:
                    posts = [
                        self._get_graph_object(
                            client,
                            f"{api_root}/{post_id}",
                            headers=headers,
                            params={"fields": fields},
                        )
                        for post_id in payload.post_ids
                    ]
                    posts_with_accounts = [(account_id, None, post) for post in posts]
                else:
                    result = self._get_graph_object(
                        client,
                        f"{api_root}/{account_id}/media",
                        headers=headers,
                        params={"fields": fields, "limit": payload.limit},
                    )
                    posts = result.get("data", [])
                    posts_with_accounts = [(account_id, None, post) for post in posts]
        except httpx.TimeoutException as error:
            raise InstagramGraphAPIError("Instagram Graph API esgotou o tempo de espera") from error
        except httpx.RequestError as error:
            raise InstagramGraphAPIError("Non foi posible conectar con Instagram Graph API") from error

        drafts = []
        for target_account_id, target_username, post in posts_with_accounts:
            post_id = str(post.get("id", ""))
            if not post_id:
                continue
            drafts.append(self._post_to_draft(target_account_id, target_username, post, payload.dry_run))

        if not payload.dry_run:
            try:
                self._persist_drafts(posts_with_accounts, drafts, user_id)
            except MediaStorageError as error:
                raise InstagramGraphAPIError(str(error)) from error
        return account_id, drafts

    def _post_to_draft(self, account_id: str, username: str | None, post: dict, dry_run: bool) -> ImportedDraft:
        post_id = str(post.get("id", ""))
        caption = post.get("caption") or ""
        title = next((line.strip() for line in caption.splitlines() if line.strip()), "")
        return ImportedDraft(
                    account_id=account_id,
                    account_username=username,
                    source_post_id=post_id,
                    status="preview" if dry_run else "pending_review",
                    title=(title or f"Publicación de Instagram {post_id}")[:160],
                    caption=caption,
                    suggested=parse_candidate(caption),
                    media_type=post.get("media_type"),
                    source_url=post.get("permalink"),
                    media_url=post.get("media_url") or post.get("thumbnail_url"),
                    images=[
                        ImportedImage(position=position, media_type=media_type, url=url)
                        for position, (url, media_type) in enumerate(self._image_assets(post))
                    ],
                )

    @staticmethod
    def _image_assets(post: dict) -> list[tuple[str, str]]:
        media_type = str(post.get("media_type") or "").upper()
        if media_type == "CAROUSEL_ALBUM":
            items = post.get("children", {}).get("data", [])
        else:
            items = [post]

        assets = []
        for item in items:
            item_type = str(item.get("media_type") or media_type).upper()
            if item_type in {"VIDEO", "REELS"}:
                url = item.get("thumbnail_url")
                asset_type = "thumbnail"
            else:
                url = item.get("media_url") or item.get("thumbnail_url")
                asset_type = "image"
            if isinstance(url, str) and url.startswith("https://"):
                assets.append((url, asset_type))
        return assets

    def count_review_imports(self) -> dict[str, int]:
        if self._session_factory is None:
            raise InstagramImportConfigurationError(
                "A persistencia das importacións non está configurada"
            )
        counts = {"pending_review": 0, "rejected": 0}
        with self._session_factory() as session:
            rows = session.execute(
                select(ListingImportRecord.status, func.count())
                .where(ListingImportRecord.status.in_(counts))
                .group_by(ListingImportRecord.status)
            )
            for status, count in rows:
                counts[status] = count
        return counts

    def list_pending_imports(
        self,
        user_id: str | None,
        account_id: str | None = None,
        limit: int | None = None,
        offset: int = 0,
        status: str = "pending_review",
        source_owner_id: str | None = None,
    ) -> list[ImportedDraft]:
        if self._session_factory is None:
            raise InstagramImportConfigurationError(
                "A persistencia das importacións non está configurada"
            )

        query = select(ListingImportRecord).where(ListingImportRecord.status == status)
        if user_id is not None:
            query = query.where(ListingImportRecord.user_id == user_id)
        if source_owner_id is not None:
            query = query.where(ListingImportRecord.source_owner_id == source_owner_id)
        if account_id:
            query = query.where(ListingImportRecord.source_account_id == account_id)

        with self._session_factory() as session:
            query = query.order_by(
                case((ListingImportRecord.review_deferred_at.is_(None), 0), else_=1),
                ListingImportRecord.review_deferred_at.asc(),
                ListingImportRecord.created_at.desc(), ListingImportRecord.id,
            )
            if limit is not None:
                query = query.limit(limit).offset(offset)
            records = session.scalars(query).all()
            drafts = []
            for record in records:
                draft = self._record_to_draft(record)
                media_records = session.scalars(
                    select(ListingImportMediaRecord)
                    .where(ListingImportMediaRecord.import_id == record.id)
                    .order_by(ListingImportMediaRecord.position)
                ).all()
                if media_records and self._media_storage is None:
                    raise InstagramImportConfigurationError(
                        "SUPABASE_SERVICE_ROLE_KEY é necesario para xerar URLs das imaxes privadas"
                    )
                if media_records and self._media_storage:
                    urls = self._media_storage.create_signed_urls(
                        [media.storage_path for media in media_records]
                    )
                    draft.images = [
                        ImportedImage(
                            position=media.position,
                            media_type=media.media_type,
                            url=url,
                        )
                        for media, url in zip(media_records, urls)
                    ]
                drafts.append(draft)
            return drafts

    def _persist_drafts(
        self,
        posts_with_accounts: list[tuple[str, str | None, dict]],
        drafts: list[ImportedDraft],
        user_id: str,
    ) -> None:
        if self._session_factory is None:
            raise InstagramImportConfigurationError(
                "A persistencia das importacións non está configurada"
            )

        posts_by_key = {
            (account_id, str(post.get("id"))): post
            for account_id, _, post in posts_with_accounts
            if post.get("id")
        }
        with self._session_factory() as session:
            for draft in drafts:
                post = posts_by_key[(draft.account_id, draft.source_post_id)]
                record = session.scalar(
                    select(ListingImportRecord).where(
                        ListingImportRecord.source == "instagram",
                        ListingImportRecord.source_account_id == draft.account_id,
                        ListingImportRecord.source_post_id == draft.source_post_id,
                    )
                )
                if record is None:
                    source_owner_id = session.scalar(select(InstagramSourceOwnerRecord.owner_id).where(
                        InstagramSourceOwnerRecord.source_account_id == draft.account_id,
                    ))
                    record = ListingImportRecord(
                        id=str(uuid4()),
                        user_id=user_id,
                        source_owner_id=source_owner_id,
                        source="instagram",
                        source_account_id=draft.account_id,
                        source_post_id=draft.source_post_id,
                        status="pending_review",
                        raw_payload={**post, "_source_username": draft.account_username},
                        created_at=datetime.now(UTC),
                    )
                    session.add(record)
                else:
                    record.raw_payload = {**post, "_source_username": draft.account_username}

                session.flush()
                image_assets = self._image_assets(post)
                if image_assets and self._media_storage is None:
                    raise InstagramImportConfigurationError(
                        "Configura SUPABASE_SERVICE_ROLE_KEY e o bucket privado de Storage para gardar imaxes"
                    )
                existing_media = {
                    media.position: media
                    for media in session.scalars(
                        select(ListingImportMediaRecord).where(
                            ListingImportMediaRecord.import_id == record.id
                        )
                    ).all()
                }
                draft.images = []
                for position, (source_url, media_type) in enumerate(image_assets):
                    media_record = existing_media.get(position)
                    if media_record is not None and media_record.source_url == source_url:
                        stored_path = media_record.storage_path
                        signed_url = self._media_storage.create_signed_url(stored_path)
                    else:
                        storage_path = f"{user_id}/{record.id}/{position:03d}"
                        stored_path, signed_url = self._media_storage.store_image(
                            source_url,
                            storage_path,
                        )
                    if media_record is None:
                        media_record = ListingImportMediaRecord(
                            id=str(uuid4()),
                            import_id=record.id,
                            storage_path=stored_path,
                            media_type=media_type,
                            source_url=source_url,
                            position=position,
                            created_at=datetime.now(UTC),
                        )
                        session.add(media_record)
                    else:
                        media_record.storage_path = stored_path
                        media_record.media_type = media_type
                        media_record.source_url = source_url
                    draft.images.append(
                        ImportedImage(
                            position=position,
                            media_type=media_type,
                            url=signed_url,
                        )
                    )

                draft.import_id = record.id
                draft.status = record.status

            session.commit()

    @staticmethod
    def _record_to_draft(record: ListingImportRecord) -> ImportedDraft:
        post = record.raw_payload or {}
        caption = post.get("caption") or ""
        title = next((line.strip() for line in caption.splitlines() if line.strip()), "")
        return ImportedDraft(
            import_id=record.id,
            account_id=record.source_account_id,
            account_username=post.get("_source_username"),
            source_post_id=record.source_post_id,
            status=record.status,
            title=(title or f"Publicación de Instagram {record.source_post_id}")[:160],
            caption=caption,
            suggested=parse_candidate(caption),
            media_type=post.get("media_type"),
            source_url=post.get("permalink"),
            media_url=post.get("media_url") or post.get("thumbnail_url"),
        )

    @staticmethod
    def _get_graph_object(
        client: httpx.Client,
        url: str,
        *,
        headers: dict[str, str],
        params: dict[str, str | int],
    ) -> dict:
        response = client.get(url, headers=headers, params=params)
        try:
            response.raise_for_status()
        except httpx.HTTPStatusError as error:
            try:
                message = response.json().get("error", {}).get("message")
            except ValueError:
                message = None
            raise InstagramGraphAPIError(
                message or f"Instagram Graph API respondeu HTTP {response.status_code}"
            ) from error

        result = response.json()
        if "error" in result:
            raise InstagramGraphAPIError(
                result["error"].get("message", "Erro de Instagram Graph API")
            )
        return result


class InstagramImportConfigurationError(RuntimeError):
    pass


class InstagramGraphAPIError(RuntimeError):
    pass


class InstagramPostNotFound(RuntimeError):
    pass
