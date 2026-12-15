import os
import json
from io import BytesIO
from decimal import Decimal

from fastapi.testclient import TestClient
import jwt
import httpx
import pytest
from PIL import Image
from sqlalchemy.dialects import postgresql, sqlite
from sqlalchemy import select
from datetime import UTC, datetime, timedelta
from uuid import uuid4
from cryptography.hazmat.primitives.asymmetric import ec

# Keep API tests isolated from the live Supabase database configured in .env.
os.environ["DATABASE_URL"] = "sqlite:///./data/test.db"
os.environ["SUPABASE_DB_PASSWORD"] = ""

from app.config import Settings, get_settings
from app.exchange_rates import is_price_drop_for_alert
from app import auth
from app.main import app
from app import main
from app.models import (
    HouseTypeRecord,
    InstagramSourceOwnerRecord,
    ListingImportMediaRecord,
    ListingImportRecord,
    ListingMediaRecord,
    ListingRecord,
    OfferTypeRecord,
    RoomTypeRecord,
    RoleRecord,
    UserRecord,
    UserRoleRecord,
)
from app.schemas import ListingCreate, ListingMode
from app.media_storage import MediaStorageError, SupabaseMediaStorage
from app.service import ListingService
from app.messaging import MessagingService


client = TestClient(app)
TEST_SECRET = "local-test-secret"
TEST_USER_ID = "00000000-0000-4000-8000-000000000123"
get_settings().supabase_jwt_secret = TEST_SECRET


def access_token(role: str = "authenticated", user_id: str = TEST_USER_ID) -> str:
    return jwt.encode(
        {"sub": user_id, "email": "owner@example.com", "role": role},
        TEST_SECRET,
        algorithm="HS256",
    )


class FakeMediaStorage:
    def __init__(self) -> None:
        self.uploaded: list[tuple[str, str]] = []
        self.deleted: list[str] = []

    def upload_image(self, content: bytes, content_type: str, object_path: str) -> None:
        self.uploaded.append((content_type, object_path))

    def delete_images(self, paths: list[str]) -> None:
        self.deleted.extend(paths)

    def store_image(self, source_url: str, object_path: str) -> tuple[str, str]:
        self.uploaded.append((source_url, object_path))
        return object_path, f"https://storage.example/{object_path}"

    def create_signed_url(self, object_path: str) -> str:
        return f"https://storage.example/{object_path}"

    def create_signed_urls(self, object_paths: list[str], expires_in: int = 3600) -> list[str]:
        return [self.create_signed_url(path) for path in object_paths]


def test_health() -> None:
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_supabase_connection_url_escapes_password_without_exposing_it() -> None:
    settings = Settings(
        supabase_project_ref="tdxfwumdmanmfxzoytpm",
        supabase_db_password="p@ss:/?word",
    )

    database_url = settings.effective_database_url

    assert str(database_url).startswith(
        "postgresql+psycopg://postgres.tdxfwumdmanmfxzoytpm:***@"
    )
    assert database_url.password == "p@ss:/?word"
    assert database_url.query["sslmode"] == "require"


def test_uuid_columns_use_postgres_uuid_and_sqlite_text() -> None:
    column_type = ListingRecord.__table__.c.id.type
    import_id_type = ListingImportRecord.__table__.c.id.type
    import_media_id_type = ListingImportMediaRecord.__table__.c.id.type

    assert column_type.compile(dialect=postgresql.dialect()) == "UUID"
    assert column_type.compile(dialect=sqlite.dialect()) == "VARCHAR(36)"
    assert import_id_type.compile(dialect=postgresql.dialect()) == "UUID"
    assert import_id_type.compile(dialect=sqlite.dialect()) == "VARCHAR(36)"
    assert import_media_id_type.compile(dialect=postgresql.dialect()) == "UUID"
    assert import_media_id_type.compile(dialect=sqlite.dialect()) == "VARCHAR(36)"
    assert import_media_id_type.compile(dialect=postgresql.dialect()) == "UUID"
    assert import_media_id_type.compile(dialect=sqlite.dialect()) == "VARCHAR(36)"


def test_new_listing_is_not_visible_until_published() -> None:
    payload = {
        "title": "Casa tradicional en Nara",
        "description": "Machiya restaurada preto do centro.",
        "mode": "both",
        "prefecture": "Nara",
        "city": "Nara",
        "sale_price_jpy": 38000000,
        "monthly_rent_jpy": 180000,
    }

    created = client.post(
        "/api/v1/listings",
        json=payload,
        headers={"Authorization": f"Bearer {access_token()}"},
    )
    listings = client.get("/api/v1/listings")

    assert created.status_code == 201
    assert created.json()["mode"] == "both"
    assert not any(item["id"] == created.json()["id"] for item in listings.json())


def test_instagram_import_defaults_to_preview(monkeypatch) -> None:
    monkeypatch.setattr(main.listing_service, "has_role", lambda user_id, role: True)
    settings = Settings(instagram_graph_access_token="test-token")

    def graph_response(request: httpx.Request) -> httpx.Response:
        post_id = request.url.path.rsplit("/", 1)[-1]
        return httpx.Response(
            200,
            json={
                "id": post_id,
                "caption": f"Post {post_id}\nDetails",
                "media_type": "IMAGE",
                "permalink": f"https://www.instagram.com/p/{post_id}/",
            },
        )

    monkeypatch.setattr(
        main,
        "instagram_service",
        main.InstagramImportService(settings, httpx.MockTransport(graph_response)),
    )
    response = client.post(
        "/api/v1/imports/instagram",
        json={"account_id": "178900001", "post_ids": ["post-1", "post-2"]},
        headers={"Authorization": f"Bearer {access_token()}"},
    )

    assert response.status_code == 200
    assert response.json()["dry_run"] is True
    assert [draft["status"] for draft in response.json()["drafts"]] == ["preview", "preview"]
    assert response.json()["drafts"][0]["caption"] == "Post post-1\nDetails"
    assert response.json()["drafts"][0]["source_url"] == "https://www.instagram.com/p/post-1/"


def test_instagram_import_fetches_recent_account_media(monkeypatch) -> None:
    monkeypatch.setattr(main.listing_service, "has_role", lambda user_id, role: True)
    settings = Settings(instagram_graph_access_token="test-token")

    def graph_response(request: httpx.Request) -> httpx.Response:
        assert request.url.path.endswith("/178900001/media")
        assert request.url.params["limit"] == "3"
        return httpx.Response(
            200,
            json={"data": [{"id": "post-3", "caption": "Casa en Nara", "media_type": "CAROUSEL_ALBUM"}]},
        )

    monkeypatch.setattr(
        main,
        "instagram_service",
        main.InstagramImportService(settings, httpx.MockTransport(graph_response)),
    )
    response = client.post(
        "/api/v1/imports/instagram",
        json={"account_id": "178900001", "limit": 3},
        headers={"Authorization": f"Bearer {access_token()}"},
    )

    assert response.status_code == 200
    assert response.json()["drafts"][0]["source_post_id"] == "post-3"
    assert response.json()["drafts"][0]["title"] == "Casa en Nara"


def test_instagram_import_persists_pending_drafts_without_duplicates(
    monkeypatch, tmp_path
) -> None:
    monkeypatch.setattr(main.listing_service, "has_role", lambda user_id, role: True)
    settings = Settings(instagram_graph_access_token="test-token")
    media_storage = FakeMediaStorage()

    def graph_response(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/me/assigned_instagram_accounts"):
            return httpx.Response(200, json={"data": [{"id": "178900001", "username": "test_account"}]})
        assert request.url.path.endswith("/178900001/media")
        return httpx.Response(
            200,
            json={
                "data": [
                    {
                        "id": "post-review-1",
                        "caption": "Casa en Nara\nDetalles da vivenda",
                        "media_type": "CAROUSEL_ALBUM",
                        "permalink": "https://www.instagram.com/p/post-review-1/",
                        "media_url": "https://cdn.example.com/photo.jpg",
                        "children": {
                            "data": [
                                {
                                    "id": "child-image-1",
                                    "media_type": "IMAGE",
                                    "media_url": "https://cdninstagram.com/photo-1.jpg",
                                },
                                {
                                    "id": "child-video-1",
                                    "media_type": "VIDEO",
                                    "thumbnail_url": "https://cdninstagram.com/thumb-1.jpg",
                                },
                            ]
                        },
                    }
                ]
            },
        )

    service = main.InstagramImportService(
        settings,
        httpx.MockTransport(graph_response),
        database_url=f"sqlite:///{tmp_path / 'instagram-imports.db'}",
        media_storage=media_storage,
    )
    source_owner_id = str(uuid4())
    with service._session_factory() as session:
        session.add(InstagramSourceOwnerRecord(source_account_id="178900001", owner_id=source_owner_id))
        session.commit()
    monkeypatch.setattr(main, "instagram_service", service)
    headers = {"Authorization": f"Bearer {access_token()}"}
    payload = {"dry_run": False}

    first_response = client.post("/api/v1/imports/instagram", json=payload, headers=headers)
    second_response = client.post("/api/v1/imports/instagram", json=payload, headers=headers)
    pending_response = client.get("/api/v1/imports/instagram", headers=headers)

    assert first_response.status_code == 200
    assert first_response.json()["account_id"] == "178900001"
    first_draft = first_response.json()["drafts"][0]
    assert first_draft["status"] == "pending_review"
    assert first_draft["import_id"]
    assert first_draft["media_url"] == "https://cdn.example.com/photo.jpg"
    assert [image["media_type"] for image in first_draft["images"]] == ["image", "thumbnail"]
    assert len(media_storage.uploaded) == 2
    assert second_response.json()["drafts"][0]["import_id"] == first_draft["import_id"]
    assert len(pending_response.json()) == 1
    assert pending_response.json()[0]["caption"] == "Casa en Nara\nDetalles da vivenda"
    assert len(pending_response.json()[0]["images"]) == 2
    with service._session_factory() as session:
        stored_media = session.scalars(select(ListingImportMediaRecord)).all()
        assert len(stored_media) == 2
        imported = session.get(ListingImportRecord, first_draft["import_id"])
        assert imported.source_owner_id == source_owner_id
        assert imported.user_id == TEST_USER_ID


def test_supabase_storage_uploads_private_image_and_returns_signed_url() -> None:
    settings = Settings(
        supabase_url="https://project.supabase.co",
        supabase_service_role_key="test-server-key",
        supabase_storage_bucket="instagram-import-media",
    )
    requests = []

    def storage_response(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        if request.method == "GET":
            return httpx.Response(200, headers={"content-type": "image/jpeg"}, content=b"image-bytes")
        if "/sign/" in request.url.path:
            return httpx.Response(200, json={"signedURL": "/object/sign/instagram-import-media/test.jpg?token=signed"})
        return httpx.Response(200, json={"Key": "test.jpg"})

    storage = SupabaseMediaStorage(settings, httpx.MockTransport(storage_response))
    object_path, signed_url = storage.store_image(
        "https://scontent.cdninstagram.com/photo.jpg",
        "user/import/000.jpg",
    )

    assert object_path == "user/import/000.jpg"
    assert signed_url == "https://project.supabase.co/storage/v1/object/sign/instagram-import-media/test.jpg?token=signed"
    assert requests[1].headers["x-upsert"] == "true"
    assert requests[1].content == b"image-bytes"


def test_supabase_storage_rejects_non_meta_media_host() -> None:
    with pytest.raises(MediaStorageError, match="CDN permitido"):
        SupabaseMediaStorage._validate_media_url("https://example.com/image.jpg")


def test_instagram_business_discovery_imports_posts_for_five_usernames(monkeypatch) -> None:
    monkeypatch.setattr(main.listing_service, "has_role", lambda user_id, role: True)
    settings = Settings(instagram_graph_access_token="test-token")
    usernames = [
        "micasajapon",
        "oldhousesjapan",
        "omoroiosaka",
        "japanhousedeal",
        "akiyajourney.japan",
    ]

    def graph_response(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/me/assigned_instagram_accounts"):
            return httpx.Response(
                200,
                json={"data": [{"id": "178900001", "username": "authorized_source"}]},
            )

        fields = request.url.params["fields"]
        username = next(name for name in usernames if f"username({name})" in fields)
        assert "media.limit(10)" in fields
        return httpx.Response(
            200,
            json={
                "business_discovery": {
                    "id": f"target-{username}",
                    "username": username,
                    "media": {
                        "data": [
                            {
                                "id": f"{username}-post-{index}",
                                "caption": f"Example {index} from {username}",
                                "media_type": "IMAGE",
                            }
                            for index in range(10)
                        ]
                    },
                }
            },
        )

    monkeypatch.setattr(
        main,
        "instagram_service",
        main.InstagramImportService(settings, httpx.MockTransport(graph_response)),
    )
    response = client.post(
        "/api/v1/imports/instagram",
        json={"usernames": usernames, "limit": 10},
        headers={"Authorization": f"Bearer {access_token()}"},
    )

    assert response.status_code == 200
    assert response.json()["account_id"] == "178900001"
    drafts = response.json()["drafts"]
    assert len(drafts) == 50
    assert {draft["account_id"] for draft in drafts} == {
        f"target-{username}" for username in usernames
    }
    assert {draft["account_username"] for draft in drafts} == set(usernames)
    assert all(draft["status"] == "preview" for draft in drafts)


def test_listing_survives_a_new_service_instance(tmp_path) -> None:
    database_url = f"sqlite:///{tmp_path / 'listings.db'}"
    payload = ListingCreate(
        title="Casa de madeira en Kyoto",
        mode=ListingMode.RENT,
        prefecture="Kyoto",
        city="Kyoto",
        monthly_rent_jpy=220000,
    )

    first_service = ListingService(database_url)
    created = first_service.create(payload, owner_id=TEST_USER_ID)
    second_service = ListingService(database_url)

    with second_service._session_factory() as session:
        assert session.get(ListingRecord, created.id) is not None
    assert second_service.list() == []


def test_listing_persists_catalog_relations_and_property_details(tmp_path) -> None:
    database_url = f"sqlite:///{tmp_path / 'property-details.db'}"
    service = ListingService(database_url)
    payload = ListingCreate(
        title="Machiya para alugar",
        mode=ListingMode.RENT,
        location="Aldea próxima a Kyoto",
        monthly_rent_jpy=150000,
        construction_year=1980,
        garage=True,
        building_size_m2=92.5,
        land_size_m2=130,
        availability_months=3,
        storage_size_m2=4.5,
    )

    created = service.create(payload, owner_id=TEST_USER_ID)

    with service._session_factory() as session:
        house_types = set(session.scalars(select(HouseTypeRecord.name)).all())
        room_types = set(session.scalars(select(RoomTypeRecord.name)).all())
        stored = session.scalar(select(ListingRecord).where(ListingRecord.id == created.id))
        assert stored is not None
        assert "Detached house / 一戸建て (ikkodate)" in house_types
        assert "Apartment unit / 共同住宅 (kyodo jutaku)" in house_types
        assert "Row house / 長屋建て (nagaya)" in house_types
        assert "Japanese-style room / Washitsu (和室)" in room_types
        assert "Living-dining-kitchen / LDK (リビングダイニングキッチン)" in room_types
        assert "Genkan / Entryway (玄関)" in room_types
        assert len(room_types) == 32
        assert session.get(OfferTypeRecord, stored.offer_type_id).name == "rent"
        assert session.get(HouseTypeRecord, stored.house_type_id).name == "Unclassified"
        assert stored.location == "Aldea próxima a Kyoto"
        assert stored.availability_months == 3
        assert stored.building_size_m2 == 92.5


def test_current_user_requires_a_bearer_token() -> None:
    response = client.get("/api/v1/auth/me")

    assert response.status_code == 401


def test_current_user_accepts_a_valid_supabase_style_token(monkeypatch) -> None:
    monkeypatch.setattr(get_settings(), "supabase_jwt_secret", TEST_SECRET)
    token = access_token()

    response = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 200
    assert response.json() == {
        "id": TEST_USER_ID,
        "email": "owner@example.com",
        "role": "authenticated",
        "name": None,
        "can_manage_homes": False,
        "can_manage_templates": False,
        "can_favorite": False,
        "can_admin": False,
    }


def test_current_user_returns_own_profile_name(monkeypatch, tmp_path) -> None:
    listings = ListingService(f"sqlite:///{tmp_path / 'profile.db'}")
    monkeypatch.setattr(main, "listing_service", listings)
    with listings._session_factory() as session:
        session.add(UserRecord(id=TEST_USER_ID, name="adminex", email="owner@example.com",
                               surname="", state="active", created_at=datetime.now(UTC)))
        session.commit()
    response = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {access_token()}"})
    assert response.status_code == 200
    assert response.json()["name"] == "adminex"


def test_profile_edits_are_private_validated_and_do_not_change_roles(monkeypatch, tmp_path) -> None:
    listings = ListingService(f"sqlite:///{tmp_path / 'edit-profile.db'}")
    monkeypatch.setattr(main, "listing_service", listings)
    other_id = str(uuid4())
    with listings._session_factory() as session:
        session.add_all([
            UserRecord(id=TEST_USER_ID, name="Google", surname="", email="google@example.test",
                       username=None, state="active", created_at=datetime.now(UTC)),
            UserRecord(id=other_id, name="Other", surname="", email="other@example.test",
                       username="taken", state="active", created_at=datetime.now(UTC)),
        ])
        session.commit()
    headers = {"Authorization": f"Bearer {access_token()}"}
    payload = {"name": "  Aki ", "surname": " Sato ", "username": " New.Name ",
               "phone_number": " 123 ", "instagram_username": None}
    assert client.get("/api/v1/auth/profile").status_code == 401
    assert client.get("/api/v1/auth/profile", headers=headers).json()["username"] is None
    response = client.put("/api/v1/auth/profile", json=payload, headers=headers)
    assert response.status_code == 200
    assert response.json() == {"name": "Aki", "surname": "Sato", "username": "new.name",
                               "email": "google@example.test", "phone_number": "123",
                               "instagram_username": None, "can_manage_homes": False}
    assert listings.email_for_username("new.name") == "google@example.test"
    assert client.put("/api/v1/auth/profile", json={**payload, "username": "TAKEN"}, headers=headers).status_code == 409
    assert client.put("/api/v1/auth/profile", json={**payload, "name": "  "}, headers=headers).status_code == 422
    assert client.put("/api/v1/auth/profile", json={**payload, "username": "bad name"}, headers=headers).status_code == 422
    assert client.put("/api/v1/auth/profile", json={**payload, "role": "admin"}, headers=headers).status_code == 422
    assert client.put("/api/v1/auth/profile", json={**payload, "email": "new@example.test"}, headers=headers).status_code == 422
    assert client.put("/api/v1/auth/profile", json={**payload, "instagram_username": "@aki"}, headers=headers).status_code == 403
    assert not listings.has_role(TEST_USER_ID, "owner")
    assert listings.profile(other_id).name == "Other"
    assert client.get("/api/v1/auth/profile", headers={"Authorization": f"Bearer {access_token(user_id=str(uuid4()))}"}).status_code == 404

    with listings._session_factory() as session:
        role_id = session.scalar(select(RoleRecord.id).where(RoleRecord.name == "owner"))
        session.add(UserRoleRecord(user_id=TEST_USER_ID, role_id=role_id))
        session.commit()
    response = client.put("/api/v1/auth/profile", json={**payload, "username": "", "instagram_username": "@Aki.Homes"},
                          headers=headers)
    assert response.status_code == 200
    assert response.json()["username"] is None
    assert response.json()["instagram_username"] == "aki.homes"
    assert response.json()["can_manage_homes"] is True


def test_current_user_verifies_supabase_asymmetric_tokens(monkeypatch) -> None:
    key = ec.generate_private_key(ec.SECP256R1())
    other_key = ec.generate_private_key(ec.SECP256R1())
    issuer = "https://project.example/auth/v1"
    monkeypatch.setattr(get_settings(), "supabase_url", "https://project.example")

    class FakeJwks:
        def get_signing_key_from_jwt(self, token):
            return jwt.PyJWK.from_json(jwt.algorithms.ECAlgorithm.to_jwk(key.public_key()))

    monkeypatch.setattr(auth, "jwks_client", lambda url: FakeJwks())
    claims = {
        "sub": TEST_USER_ID,
        "email": "owner@example.com",
        "role": "authenticated",
        "iss": issuer,
        "aud": "authenticated",
        "exp": datetime.now(UTC) + timedelta(minutes=5),
    }

    def request(payload, signing_key=key):
        token = jwt.encode(payload, signing_key, algorithm="ES256", headers={"kid": "test-key"})
        return client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})

    assert request(claims).status_code == 200
    assert request(claims, other_key).status_code == 401
    assert request({**claims, "iss": "https://other.example/auth/v1"}).status_code == 401
    assert request({**claims, "aud": "other"}).status_code == 401
    assert request({**claims, "exp": datetime.now(UTC) - timedelta(minutes=1)}).status_code == 401


@pytest.mark.parametrize("price", [
    {"sale_price_jpy": 2100000},
    {"sale_price_amount": "12600.50", "sale_price_currency": "USD"},
])
def test_admin_review_and_publication(monkeypatch, tmp_path, price) -> None:
    database_url = f"sqlite:///{tmp_path / 'review.db'}"
    listings = ListingService(database_url)
    imports = main.InstagramImportService(
        settings=Settings(supabase_service_role_key=None),
        database_url=database_url,
        media_storage=FakeMediaStorage(),
    )
    monkeypatch.setattr(main, "listing_service", listings)
    monkeypatch.setattr(main, "instagram_service", imports)
    admin_id = str(uuid4())
    other_id = str(uuid4())
    import_id = str(uuid4())
    with listings._session_factory() as session:
        for user_id in (admin_id, other_id):
            session.add(UserRecord(id=user_id, name="Test", email=f"{user_id}@example.test",
                                   surname="", state="active", created_at=datetime.now(UTC)))
        session.flush()
        role = session.scalar(select(RoleRecord).where(RoleRecord.name == "admin"))
        session.add(UserRoleRecord(user_id=admin_id, role_id=role.id))
        session.add(ListingImportRecord(
            id=import_id, user_id=admin_id, source_owner_id=other_id, source="instagram", source_account_id="account",
            source_post_id="post", status="pending_review",
            raw_payload={"caption": "House for sale\nPrice: ¥2,000,000\n📍 Kyoto City, Kyoto\nBuilt: 1985\nBuilding: 90.5㎡\nLand: 150㎡\nBedrooms: 3", "permalink": "https://example.com/post"},
            created_at=datetime.now(UTC),
        ))
        session.flush()
        session.add(ListingImportMediaRecord(
            id=str(uuid4()), import_id=import_id, storage_path="test/path",
            source_url="https://example.com/image.jpg", media_type="image", position=0,
            created_at=datetime.now(UTC),
        ))
        session.commit()

    url = f"/api/v1/admin/imports/{import_id}/approve"
    payload = {"title": "Edited home", "description": "Reviewed details", "mode": "sale", "city": "Kyoto",
               "prefecture": "Kyoto", "location": "Edited location", **price,
               "construction_year": 1986, "building_size_m2": 91.5, "land_size_m2": 175.5, "bedrooms": 4}
    admin = {"Authorization": f"Bearer {access_token(user_id=admin_id)}"}
    forged = jwt.encode(
        {"sub": other_id, "role": "authenticated", "user_metadata": {"role": "admin"}},
        TEST_SECRET, algorithm="HS256",
    )
    assert client.get("/api/v1/admin/imports").status_code == 401
    assert client.get("/api/v1/admin/imports", headers={"Authorization": f"Bearer {forged}"}).status_code == 403
    assert client.get("/api/v1/admin/me", headers={"Authorization": f"Bearer {forged}"}).status_code == 403
    assert client.get("/api/v1/admin/me", headers=admin).json()["name"] == "Test"
    assert client.post(url, json=payload, headers={"Authorization": f"Bearer {forged}"}).status_code == 403
    assert client.get("/api/v1/listings").json() == []
    assert client.get(f"/api/v1/listings/{uuid4()}").status_code == 404
    pending = client.get("/api/v1/admin/imports", headers=admin)
    assert pending.status_code == 200
    assert client.get("/api/v1/admin/imports/counts", headers=admin).json() == {"pending_review": 1, "rejected": 0}
    assert pending.json()[0]["images"][0]["url"] == "https://storage.example/test/path"
    assert pending.json()[0]["suggested"]["sale_price_jpy"] == 2000000
    assert pending.json()[0]["suggested"]["construction_year"] == 1985
    assert pending.json()[0]["suggested"]["building_size_m2"] == 90.5
    assert pending.json()[0]["suggested"]["land_size_m2"] == 150
    assert pending.json()[0]["suggested"]["bedrooms"] == 3
    assert pending.json()[0]["suggested"]["description"] == "House"

    approved = client.post(url, json=payload, headers=admin)
    assert approved.status_code == 200
    assert approved.json()["status"] == "published"
    assert client.get("/api/v1/admin/imports/counts", headers=admin).json() == {"pending_review": 0, "rejected": 0}
    assert client.post(url, json=payload, headers=admin).status_code == 409
    assert client.get("/api/v1/admin/imports", headers=admin).json() == []
    public = client.get("/api/v1/listings").json()
    assert len(public) == 1
    assert public[0]["id"] == approved.json()["id"]
    assert client.get(f"/api/v1/listings/{public[0]['id']}").json() == public[0]
    with listings._session_factory() as session:
        record = session.get(ListingRecord, public[0]["id"])
        record.status = "draft"
        session.commit()
    assert client.get(f"/api/v1/listings/{public[0]['id']}").status_code == 404
    with listings._session_factory() as session:
        record = session.get(ListingRecord, public[0]["id"])
        record.status = "published"
        session.commit()
    assert public[0]["owner_id"] == other_id
    assert public[0]["images"][0]["url"] == "https://storage.example/test/path"
    assert public[0]["title"] == "Edited home"
    assert public[0]["description"] == "Reviewed details"
    assert public[0]["location"] == "Edited location"
    if "sale_price_jpy" in price:
        assert public[0]["sale_price_jpy"] == 2100000
        assert public[0]["sale_price_currency"] == "JPY"
        assert float(public[0]["sale_price_amount"]) == 2100000
    else:
        assert public[0]["sale_price_jpy"] is None
        assert public[0]["sale_price_currency"] == "USD"
        assert public[0]["sale_price_amount"] == "12600.50"
    assert public[0]["construction_year"] == 1986
    assert public[0]["building_size_m2"] == 91.5
    assert public[0]["land_size_m2"] == 175.5
    assert public[0]["bedrooms"] == 4
    with listings._session_factory() as session:
        imported = session.get(ListingImportRecord, import_id)
        assert imported.status == "imported"
        assert imported.listing_id == approved.json()["id"]
        assert len(session.scalars(select(ListingMediaRecord)).all()) == 1


def test_candidate_queue_defer_reject_and_restore(monkeypatch, tmp_path) -> None:
    database_url = f"sqlite:///{tmp_path / 'queue.db'}"
    listings = ListingService(database_url)
    imports = main.InstagramImportService(
        settings=Settings(supabase_service_role_key=None), database_url=database_url,
    )
    monkeypatch.setattr(main, "listing_service", listings)
    monkeypatch.setattr(main, "instagram_service", imports)
    admin_id = str(uuid4())
    ids = [str(uuid4()) for _ in range(3)]
    with listings._session_factory() as session:
        session.add(UserRecord(id=admin_id, name="Admin", surname="", email="admin@example.test",
                               state="active", created_at=datetime.now(UTC)))
        session.flush()
        role = session.scalar(select(RoleRecord).where(RoleRecord.name == "admin"))
        session.add(UserRoleRecord(user_id=admin_id, role_id=role.id))
        for index, import_id in enumerate(ids):
            session.add(ListingImportRecord(
                id=import_id, user_id=admin_id, source="instagram", source_account_id="account",
                source_post_id=str(index), status="pending_review", raw_payload={"caption": "House"},
                created_at=datetime.now(UTC) - timedelta(minutes=index),
            ))
        session.commit()

    admin = {"Authorization": f"Bearer {access_token(user_id=admin_id)}"}
    outsider = {"Authorization": f"Bearer {access_token(user_id=str(uuid4()))}"}

    def queue(status="pending_review"):
        response = client.get(f"/api/v1/admin/imports?status={status}", headers=admin)
        assert response.status_code == 200
        return [item["import_id"] for item in response.json()]

    def counts():
        response = client.get("/api/v1/admin/imports/counts", headers=admin)
        assert response.status_code == 200
        return response.json()

    assert client.get("/api/v1/admin/imports/counts").status_code == 401
    assert client.get("/api/v1/admin/imports/counts", headers=outsider).status_code == 403
    assert counts() == {"pending_review": 3, "rejected": 0}
    assert queue() == ids
    assert len(client.get("/api/v1/admin/imports?limit=1", headers=admin).json()) == 1
    assert client.post(f"/api/v1/admin/imports/{ids[0]}/defer", headers=outsider).status_code == 403
    assert client.get("/api/v1/admin/imports?status=rejected", headers=outsider).status_code == 403
    assert client.post(f"/api/v1/admin/imports/{ids[0]}/defer", headers=admin).status_code == 200
    assert counts() == {"pending_review": 3, "rejected": 0}
    assert queue() == [ids[1], ids[2], ids[0]]
    assert client.post(f"/api/v1/admin/imports/{ids[1]}/defer", headers=admin).status_code == 200
    assert queue() == [ids[2], ids[0], ids[1]]
    assert client.post(f"/api/v1/admin/imports/{ids[2]}/reject", headers=admin).status_code == 200
    assert counts() == {"pending_review": 2, "rejected": 1}
    assert queue() == [ids[0], ids[1]]
    assert queue("rejected") == [ids[2]]
    assert client.post(f"/api/v1/admin/imports/{ids[2]}/reject", headers=admin).status_code == 409
    assert client.post(f"/api/v1/admin/imports/{ids[2]}/approve", headers=admin,
                       json={"title": "House", "mode": "sale"}).status_code == 409
    assert client.get("/api/v1/listings").json() == []
    assert client.post(f"/api/v1/admin/imports/{ids[2]}/restore", headers=admin).status_code == 200
    assert counts() == {"pending_review": 3, "rejected": 0}
    assert queue() == [ids[2], ids[0], ids[1]]
    assert queue("rejected") == []
    assert client.get("/api/v1/listings").json() == []
    new_service = main.InstagramImportService(settings=Settings(supabase_service_role_key=None),
                                              database_url=database_url)
    assert [item.import_id for item in new_service.list_pending_imports(user_id=None)] == [ids[2], ids[0], ids[1]]


def test_legacy_sqlite_import_table_gets_defer_column(tmp_path) -> None:
    from sqlalchemy import create_engine, inspect
    from app.database import migrate_sqlite_compatibility
    engine = create_engine(f"sqlite:///{tmp_path / 'old-imports.db'}")
    with engine.begin() as conn:
        conn.exec_driver_sql("create table listing_imports (id varchar(36) primary key)")
    migrate_sqlite_compatibility(engine)
    migrate_sqlite_compatibility(engine)
    assert "review_deferred_at" in {column["name"] for column in inspect(engine).get_columns("listing_imports")}


def test_legacy_sqlite_profile_gets_instagram_column(tmp_path) -> None:
    from sqlalchemy import create_engine, inspect
    from app.database import migrate_sqlite_compatibility
    engine = create_engine(f"sqlite:///{tmp_path / 'old-profiles.db'}")
    with engine.begin() as conn:
        conn.exec_driver_sql("create table user_profiles (id varchar(36) primary key)")
    migrate_sqlite_compatibility(engine)
    migrate_sqlite_compatibility(engine)
    assert "instagram_username" in {column["name"] for column in inspect(engine).get_columns("user_profiles")}


def test_password_auth_proxy_keeps_service_key_on_server(monkeypatch) -> None:
    calls = []

    def request(method, url, **kwargs):
        calls.append((method, url, kwargs))
        if "token?" in url:
            return httpx.Response(200, json={"access_token": "user-token", "refresh_token": "private-refresh"})
        return httpx.Response(200, json={})

    monkeypatch.setattr(main.httpx, "request", request)
    monkeypatch.setattr(main.settings, "supabase_url", "https://auth.example")
    from pydantic import SecretStr
    monkeypatch.setattr(main.settings, "supabase_service_role_key", SecretStr("service-secret"))
    login = client.post("/api/v1/auth/login", json={"email": "user@example.test", "password": "password123"})
    assert login.status_code == 200
    assert login.json() == {"access_token": "user-token"}
    assert client.post("/api/v1/auth/recover", json={"email": "user@example.test"}).status_code == 200
    assert client.put("/api/v1/auth/password", json={"password": "password123"}).status_code == 401
    assert client.put("/api/v1/auth/password", json={"password": "password123"},
                      headers={"Authorization": "Bearer user-token"}).status_code == 200
    assert calls[-1][2]["headers"]["Authorization"] == "Bearer user-token"
    assert all(call[2]["headers"]["apikey"] == "service-secret" for call in calls)
    preflight = client.options("/api/v1/auth/password", headers={
        "Origin": "http://localhost:3000",
        "Access-Control-Request-Method": "PUT",
        "Access-Control-Request-Headers": "authorization,content-type",
    })
    assert preflight.status_code == 200
    assert "PUT" in preflight.headers["access-control-allow-methods"]


def test_registration_sends_validated_profile_without_exposing_provider_tokens(monkeypatch) -> None:
    calls = []

    def request(method, url, **kwargs):
        calls.append((method, url, kwargs["json"]))
        return httpx.Response(200, json={"id": str(uuid4()), "access_token": "private-token"})

    monkeypatch.setattr(main.httpx, "request", request)
    monkeypatch.setattr(main.settings, "supabase_url", "https://auth.example")
    from pydantic import SecretStr
    monkeypatch.setattr(main.settings, "supabase_service_role_key", SecretStr("service-secret"))
    payload = {"name": "  Aki ", "surname": " Sato ", "username": " Aki-Home ", "email": "aki@example.test", "password": "password123",
               "phone_number": "123", "account_type": "owner", "instagram_username": "@Aki.Homes", "role": "admin"}
    response = client.post("/api/v1/auth/register", json=payload)
    assert response.status_code == 200
    assert response.json() == {"confirmation_required": False}
    assert "signup?redirect_to=" in calls[0][1]
    assert calls[0][2]["data"] == {
        "name": "Aki", "surname": "Sato", "username": "aki-home", "phone_number": "123",
        "account_type": "owner", "instagram_username": "aki.homes",
    }

    monkeypatch.setattr(main.httpx, "request", lambda *args, **kwargs: httpx.Response(200, json={"id": str(uuid4())}))
    assert client.post("/api/v1/auth/register", json={**payload, "account_type": "client",
                                                       "instagram_username": None}).json() == {"confirmation_required": True}
    assert client.post("/api/v1/auth/register", json={**payload, "account_type": "admin"}).status_code == 422
    assert client.post("/api/v1/auth/register", json={**payload, "account_type": "client"}).status_code == 422
    assert client.post("/api/v1/auth/register", json={**payload, "instagram_username": "not valid!"}).status_code == 422
    assert client.post("/api/v1/auth/register", json={**payload, "name": "  "}).status_code == 422
    assert client.post("/api/v1/auth/register", json={**payload, "username": "invalid name"}).status_code == 422


def test_login_by_username_resolves_email_without_exposing_it(monkeypatch, tmp_path):
    listings = ListingService(f"sqlite:///{tmp_path / 'username.db'}")
    monkeypatch.setattr(main, "listing_service", listings)
    with listings._session_factory() as session:
        session.add(UserRecord(id=str(uuid4()), name="Test", username="aki-homes",
                               email="aki@example.test", surname="", state="active", created_at=datetime.now(UTC)))
        session.commit()
    calls = []

    def provider(method, path, payload, token=None):
        calls.append(payload)
        if payload["email"] == "unknown-login@invalid.invalid":
            raise main.HTTPException(status_code=400, detail="Non foi posible completar a operación de acceso")
        return {"access_token": "token"}

    monkeypatch.setattr(main, "supabase_auth_request", provider)
    response = client.post("/api/v1/auth/login", json={"email": " AKI-HOMES ", "password": "test"})
    assert response.status_code == 200 and response.json() == {"access_token": "token"}
    assert calls[-1] == {"email": "aki@example.test", "password": "test"}
    response = client.post("/api/v1/auth/login", json={"email": "missing", "password": "test"})
    assert response.status_code == 400
    assert "aki@example.test" not in response.text


def test_import_creation_requires_admin_for_new_public_accounts(monkeypatch, tmp_path) -> None:
    listings = ListingService(f"sqlite:///{tmp_path / 'registration-access.db'}")
    monkeypatch.setattr(main, "listing_service", listings)
    with listings._session_factory() as session:
        for role_name in ("client", "owner"):
            user_id = str(uuid4())
            session.add(UserRecord(id=user_id, name="Test", email=f"{user_id}@example.test",
                                   surname="", state="active", created_at=datetime.now(UTC)))
            session.flush()
            role = session.scalar(select(RoleRecord).where(RoleRecord.name == role_name))
            session.add(UserRoleRecord(user_id=user_id, role_id=role.id))
        session.commit()
        user_ids = session.scalars(select(UserRecord.id)).all()
    for user_id in user_ids:
        assert client.post("/api/v1/imports/instagram", json={},
                           headers={"Authorization": f"Bearer {access_token(user_id=user_id)}"}).status_code == 403


def test_password_recovery_reports_provider_rate_limit(monkeypatch) -> None:
    monkeypatch.setattr(main.httpx, "request", lambda *args, **kwargs: httpx.Response(429, json={"error_code": "over_email_send_rate_limit"}))
    monkeypatch.setattr(main.settings, "supabase_url", "https://auth.example")
    from pydantic import SecretStr
    monkeypatch.setattr(main.settings, "supabase_service_role_key", SecretStr("service-secret"))
    response = client.post("/api/v1/auth/recover", json={"email": "user@example.test"})
    assert response.status_code == 429


def test_listing_creation_rejects_a_non_application_role(monkeypatch) -> None:
    monkeypatch.setattr(get_settings(), "supabase_jwt_secret", TEST_SECRET)
    response = client.post(
        "/api/v1/listings",
        json={
            "title": "Casa sen permisos",
            "mode": "rent",
            "prefecture": "Osaka",
            "city": "Osaka",
        },
        headers={"Authorization": f"Bearer {access_token(role='anonymous')}"},
    )

    assert response.status_code == 403


def test_owner_management_is_scoped_and_archives_are_shared_with_admin(monkeypatch, tmp_path):
    database_url = f"sqlite:///{tmp_path / 'owner.db'}"
    listings = ListingService(database_url)
    imports = main.InstagramImportService(settings=Settings(supabase_service_role_key=None),
        database_url=database_url, media_storage=FakeMediaStorage())
    monkeypatch.setattr(main, "listing_service", listings)
    monkeypatch.setattr(main, "instagram_service", imports)
    owner, other, admin, client_id = [str(uuid4()) for _ in range(4)]
    import_id, rejected_id, other_rejected = [str(uuid4()) for _ in range(3)]
    with listings._session_factory() as session:
        for user_id in (owner, other, admin, client_id):
            session.add(UserRecord(id=user_id, name="Test", email=f"{user_id}@example.test",
                                   surname="", state="active", created_at=datetime.now(UTC)))
        session.flush()
        session.get(UserRecord, owner).username = "seller-account"
        roles = {role.name: role.id for role in session.scalars(select(RoleRecord)).all()}
        session.add_all([UserRoleRecord(user_id=owner, role_id=roles["owner"]),
                         UserRoleRecord(user_id=other, role_id=roles["owner"]),
                         UserRoleRecord(user_id=admin, role_id=roles["admin"])])
        for item, source_owner, state in ((import_id, owner, "pending_review"),
                                          (rejected_id, owner, "rejected"),
                                          (other_rejected, other, "rejected")):
            session.add(ListingImportRecord(id=item, user_id=admin, source_owner_id=source_owner,
                source="instagram", source_account_id=item, source_post_id=item, status=state,
                raw_payload={"caption": "Original post"}, created_at=datetime.now(UTC)))
        session.flush()
        session.add(ListingImportMediaRecord(
            id=str(uuid4()), import_id=import_id, storage_path="shared/image",
            source_url="https://example.com/image.jpg", media_type="image", position=0,
            created_at=datetime.now(UTC),
        ))
        session.commit()
    payload = {"title": "Owner home", "description": "Original", "mode": "sale", "city": "Kyoto",
               "sale_price_amount": "120", "sale_price_currency": "USD", "bedrooms": 2, "garage": True}
    home = listings.approve_import(import_id, ListingCreate(**payload), admin)
    own = {"Authorization": f"Bearer {access_token(user_id=owner)}"}
    foreign = {"Authorization": f"Bearer {access_token(user_id=other)}"}
    admin_headers = {"Authorization": f"Bearer {access_token(user_id=admin)}"}
    client_headers = {"Authorization": f"Bearer {access_token(user_id=client_id)}"}
    base = f"/api/v1/owner/listings/{home.id}"
    assert client.get("/api/v1/owner/listings").status_code == 401
    assert client.get("/api/v1/owner/listings", headers=client_headers).status_code == 403
    forged = jwt.encode({"sub": client_id, "role": "authenticated", "user_metadata": {"role": "owner"}},
                        TEST_SECRET, algorithm="HS256")
    assert client.get("/api/v1/owner/listings", headers={"Authorization": f"Bearer {forged}"}).status_code == 403
    assert client.get("/api/v1/auth/me", headers=own).json()["can_manage_homes"] is True
    assert [item["id"] for item in client.get("/api/v1/owner/listings", headers=own).json()] == [home.id]
    assert client.get("/api/v1/owner/listings", headers=foreign).json() == []
    assert [item["import_id"] for item in client.get("/api/v1/owner/rejected", headers=own).json()] == [rejected_id]
    assert client.put(base, json=payload, headers=foreign).status_code == 404
    assert client.post(f"{base}/archive", headers=foreign).status_code == 404
    assert client.delete(base, headers=foreign).status_code == 404
    payload["title"] = "Updated home"
    assert client.put(base, json=payload, headers=own).status_code == 200
    assert client.get(f"/api/v1/listings/{home.id}").json()["title"] == "Updated home"
    assert client.get(f"/api/v1/listings/{home.id}").json()["seller_name"] == "seller-account"
    assert client.get("/api/v1/listings").json()[0]["seller_name"] == "seller-account"
    assert client.get(f"/api/v1/listings/{home.id}").json()["images"][0]["url"] == "https://storage.example/shared/image"
    assert client.post(f"{base}/archive", headers=own).status_code == 200
    assert client.get(f"/api/v1/listings/{home.id}").status_code == 404
    assert client.get("/api/v1/admin/archived", headers=own).status_code == 403
    assert [item["id"] for item in client.get("/api/v1/admin/archived", headers=admin_headers).json()] == [home.id]
    assert client.get("/api/v1/admin/imports/counts", headers=admin_headers).json()["rejected"] == 3
    assert client.post(f"/api/v1/admin/archived/{home.id}/restore", headers=admin_headers).status_code == 200
    assert client.get(f"/api/v1/listings/{home.id}").status_code == 200
    assert client.post(f"{base}/archive", headers=own).status_code == 200
    assert client.post(f"{base}/restore", headers=own).status_code == 200
    assert client.delete(base, headers=own).status_code == 200
    assert client.get(f"/api/v1/listings/{home.id}").status_code == 404
    assert client.delete(base, headers=own).status_code == 404
    with listings._session_factory() as session:
        assert session.get(ListingImportRecord, import_id).listing_id is None
        assert len(session.scalars(select(ListingImportMediaRecord).where(
            ListingImportMediaRecord.import_id == import_id)).all()) == 1
        assert session.scalars(select(ListingMediaRecord).where(ListingMediaRecord.listing_id == home.id)).all() == []


def test_favorites_are_private_client_only_and_handle_archiving(monkeypatch, tmp_path):
    listings = ListingService(f"sqlite:///{tmp_path / 'favorites.db'}")
    monkeypatch.setattr(main, "listing_service", listings)
    owner, buyer, other, disabled = [str(uuid4()) for _ in range(4)]
    with listings._session_factory() as session:
        for user_id in (owner, buyer, other, disabled):
            session.add(UserRecord(id=user_id, name="Test", email=f"{user_id}@example.test",
                                   surname="", state="inactive" if user_id == disabled else "active",
                                   created_at=datetime.now(UTC)))
        session.flush()
        role = session.scalar(select(RoleRecord.id).where(RoleRecord.name == "client"))
        for user_id in (buyer, other, disabled):
            session.add(UserRoleRecord(user_id=user_id, role_id=role))
        session.commit()
    home = listings.create(ListingCreate(title="Test home", mode="sale"), owner, published=True)
    draft = listings.create(ListingCreate(title="Draft home", mode="sale"), owner)
    headers = lambda uid: {"Authorization": f"Bearer {access_token(user_id=uid)}"}
    url = f"/api/v1/favorites/{home.id}"
    assert client.get("/api/v1/favorites").status_code == 401
    assert client.get("/api/v1/favorites", headers=headers(owner)).status_code == 403
    assert client.put(url, headers=headers(disabled)).status_code == 403
    assert client.put(f"/api/v1/favorites/{draft.id}", headers=headers(buyer)).status_code == 404
    assert client.put(url, headers=headers(buyer)).status_code == 200
    assert client.put(url, headers=headers(buyer)).status_code == 200
    assert client.get("/api/v1/favorites", headers=headers(buyer)).json() == [home.id]
    assert client.get("/api/v1/favorites", headers=headers(other)).json() == []
    assert client.delete(url, headers=headers(other)).status_code == 200
    assert client.get("/api/v1/favorites", headers=headers(buyer)).json() == [home.id]
    assert listings.change_status(home.id, "published", "archived", owner)
    assert client.get("/api/v1/favorites", headers=headers(buyer)).json() == []
    assert client.put(url, headers=headers(buyer)).status_code == 404
    assert listings.change_status(home.id, "archived", "published", owner)
    assert client.get("/api/v1/favorites", headers=headers(buyer)).json() == [home.id]
    assert client.delete(url, headers=headers(buyer)).status_code == 200
    assert client.delete(url, headers=headers(buyer)).status_code == 200
    assert client.get("/api/v1/favorites", headers=headers(buyer)).json() == []
    assert client.get("/api/v1/auth/me", headers=headers(buyer)).json()["can_favorite"] is True
    assert client.get("/api/v1/auth/me", headers=headers(owner)).json()["can_favorite"] is False
    assert client.put(url, headers=headers(buyer)).status_code == 200
    assert listings.change_status(home.id, "published", "archived", owner)
    assert listings.delete_owned(home.id, owner)
    assert client.get("/api/v1/favorites", headers=headers(buyer)).json() == []


@pytest.mark.parametrize(("current", "currency", "rates", "expected"), [
    ("99.99", "EUR", None, True),
    ("100", "EUR", None, False),
    ("110", "EUR", None, False),
    ("190", "USD", {"EUR": 1.0, "USD": 2.0}, False),
    ("189.99", "USD", {"EUR": 1.0, "USD": 2.0}, True),
    ("200", "USD", {"EUR": 1.0, "USD": 2.0}, False),
    ("189", "USD", None, None),
    ("189", "USD", {"EUR": 1.0}, None),
])
def test_price_alert_threshold(current, currency, rates, expected):
    assert is_price_drop_for_alert(Decimal("100"), "EUR", Decimal(current), currency, rates) is expected


def test_favorite_alerts_sold_visibility_and_deleted_unread(monkeypatch, tmp_path):
    listings = ListingService(f"sqlite:///{tmp_path / 'alerts.db'}")
    monkeypatch.setattr(main, "listing_service", listings)
    owner, buyer, other, admin = [str(uuid4()) for _ in range(4)]
    with listings._session_factory() as session:
        for user_id in (owner, buyer, other, admin):
            session.add(UserRecord(id=user_id, name="Test", email=f"{user_id}@example.test",
                                   surname="", state="active", created_at=datetime.now(UTC)))
        session.flush()
        for uid, role_name in ((owner, "owner"), (buyer, "client"), (other, "client"), (admin, "admin")):
            role = session.scalar(select(RoleRecord.id).where(RoleRecord.name == role_name))
            session.add(UserRoleRecord(user_id=uid, role_id=role))
        session.commit()
    initial = {"title": "House", "mode": "sale", "sale_price_amount": "100", "sale_price_currency": "EUR"}
    home = listings.create(ListingCreate(**initial), owner, published=True)
    rental = listings.create(ListingCreate(title="Rental", mode="rent"), owner, published=True)
    assert not listings.change_status(rental.id, "published", "sold", owner)
    headers = lambda uid: {"Authorization": f"Bearer {access_token(user_id=uid)}"}
    assert client.put(f"/api/v1/favorites/{home.id}", headers=headers(buyer)).status_code == 200
    edit = lambda **changes: listings.edit_owned(home.id, owner, ListingCreate(**{**initial, **changes}))
    assert edit(sale_price_amount="90")
    assert edit(sale_price_amount="89")
    alerts = client.get("/api/v1/favorite-alerts", headers=headers(buyer)).json()
    assert alerts["unread"] == 2
    assert alerts["unread_listing_ids"] == [home.id]
    assert {(item["previous_amount"], item["current_amount"]) for item in alerts["items"]} == {("100.00", "90.00"), ("90.00", "89.00")}
    alert_id = alerts["items"][0]["id"]
    assert client.delete(f"/api/v1/favorite-alerts/{alert_id}", headers=headers(other)).status_code == 404
    assert client.delete(f"/api/v1/favorite-alerts/{alert_id}", headers=headers(buyer)).status_code == 200
    assert client.get("/api/v1/favorite-alerts", headers=headers(buyer)).json()["unread"] == 2
    other_alert = alerts["items"][1]["id"]
    assert client.post(f"/api/v1/favorite-alerts/{other_alert}/read", headers=headers(other)).status_code == 404
    assert client.post(f"/api/v1/favorite-alerts/{other_alert}/read", headers=headers(buyer)).status_code == 200
    assert client.post(f"/api/v1/favorite-alerts/{other_alert}/read", headers=headers(buyer)).status_code == 200
    assert client.get("/api/v1/favorite-alerts", headers=headers(buyer)).json()["unread"] == 1
    assert client.get("/api/v1/favorite-alerts", headers=headers(buyer)).json()["unread_listing_ids"] == [home.id]
    assert client.post("/api/v1/favorite-alerts/read-all", headers=headers(buyer)).status_code == 200
    assert client.get("/api/v1/favorite-alerts", headers=headers(buyer)).json()["unread"] == 0
    assert client.get("/api/v1/favorite-alerts", headers=headers(buyer)).json()["unread_listing_ids"] == []
    assert client.post(f"/api/v1/owner/listings/{home.id}/sold", headers=headers(owner)).status_code == 200
    assert client.get(f"/api/v1/listings/{home.id}").json()["status"] == "sold"
    assert client.get("/api/v1/favorites", headers=headers(buyer)).json() == [home.id]
    with listings._session_factory() as session:
        session.get(ListingRecord, home.id).sold_at = datetime.now(UTC) - timedelta(days=8)
        session.commit()
    assert client.get(f"/api/v1/listings/{home.id}").status_code == 404
    assert client.get(f"/api/v1/listings/{home.id}", headers=headers(other)).status_code == 404
    assert client.get(f"/api/v1/listings/{home.id}", headers=headers(owner)).status_code == 200
    assert client.get(f"/api/v1/listings/{home.id}", headers=headers(admin)).status_code == 200
    assert client.get("/api/v1/favorites", headers=headers(buyer)).json() == []
    assert client.delete(f"/api/v1/owner/listings/{home.id}", headers=headers(owner)).status_code == 200
    assert any(item["kind"] == "sold" and item["listing_title"] == "House"
               for item in client.get("/api/v1/favorite-alerts", headers=headers(buyer)).json()["items"])


def test_mark_all_notifications_read_is_scoped_to_recipient(monkeypatch, tmp_path):
    listings = ListingService(f"sqlite:///{tmp_path / 'read-all.db'}")
    messaging = MessagingService(listings._session_factory)
    monkeypatch.setattr(main, "listing_service", listings)
    monkeypatch.setattr(main, "messaging_service", messaging)
    owner, buyer, other = (str(uuid4()) for _ in range(3))
    with listings._session_factory() as session:
        for uid in (owner, buyer, other):
            session.add(UserRecord(id=uid, name="Test", email=f"{uid}@example.test",
                                   surname="", state="active", created_at=datetime.now(UTC)))
        session.flush()
        role = session.scalar(select(RoleRecord.id).where(RoleRecord.name == "client"))
        session.add_all([UserRoleRecord(user_id=buyer, role_id=role), UserRoleRecord(user_id=other, role_id=role)])
        session.commit()
    initial = {"title": "House", "mode": "sale", "sale_price_amount": "100", "sale_price_currency": "EUR"}
    home = listings.create(ListingCreate(**initial), owner, published=True)
    headers = lambda uid: {"Authorization": f"Bearer {access_token(user_id=uid)}"}
    buyer_chat = messaging.start(home.id, buyer, "Buyer message")
    other_chat = messaging.start(home.id, other, "Other message")
    assert messaging.send(buyer_chat, owner, "Reply to buyer")
    assert messaging.send(other_chat, owner, "Reply to other")
    assert listings.edit_owned(home.id, owner, ListingCreate(**{**initial, "sale_price_amount": "90"}))
    buyer_alert = listings.favorite_alerts(buyer)["items"][0]
    assert listings.update_favorite_alert(buyer, buyer_alert["id"], "delete")
    assert client.post("/api/v1/notifications/read-all").status_code == 401
    assert client.post("/api/v1/notifications/read-all", headers=headers(buyer)).status_code == 200
    assert listings.favorite_alerts(buyer)["unread"] == 0
    assert listings.favorite_alerts(buyer)["unread_listing_ids"] == []
    assert listings.favorite_alerts(other)["unread"] == 1
    assert messaging.list(buyer)[0]["unread"] == 0
    assert messaging.list(other)[0]["unread"] == 1
    assert sum(conversation["unread"] for conversation in messaging.list(owner)) == 2
    assert client.post("/api/v1/notifications/read-all", headers=headers(owner)).status_code == 200
    assert all(conversation["unread"] == 0 for conversation in messaging.list(owner))
    assert messaging.list(other)[0]["unread"] == 1


def test_read_listing_alerts_clears_only_that_favorite_and_keeps_other_users(monkeypatch, tmp_path):
    listings = ListingService(f"sqlite:///{tmp_path / 'read-listing-alerts.db'}")
    monkeypatch.setattr(main, "listing_service", listings)
    owner, buyer, other = (str(uuid4()) for _ in range(3))
    with listings._session_factory() as session:
        for uid in (owner, buyer, other):
            session.add(UserRecord(id=uid, name="Test", email=f"{uid}@example.test",
                                   surname="", state="active", created_at=datetime.now(UTC)))
        session.flush()
        role = session.scalar(select(RoleRecord.id).where(RoleRecord.name == "client"))
        session.add_all(UserRoleRecord(user_id=uid, role_id=role) for uid in (buyer, other))
        session.commit()
    initial = {"title": "House", "mode": "sale", "sale_price_amount": "100", "sale_price_currency": "EUR"}
    first = listings.create(ListingCreate(**initial), owner, published=True)
    second = listings.create(ListingCreate(**{**initial, "title": "Another"}), owner, published=True)
    for uid in (buyer, other):
        assert listings.add_favorite(uid, first.id)
    assert listings.add_favorite(buyer, second.id)
    for home in (first, second):
        assert listings.edit_owned(home.id, owner, ListingCreate(**{**initial, "sale_price_amount": "90"}))
    assert listings.edit_owned(first.id, owner, ListingCreate(**{**initial, "sale_price_amount": "80"}))
    headers = lambda uid: {"Authorization": f"Bearer {access_token(user_id=uid)}"}
    before = listings.favorite_alerts(buyer)
    assert {item["listing_id"] for item in before["unread_reasons"]} == {first.id, second.id}
    first_alerts = [item for item in before["items"] if item["listing_id"] == first.id]
    assert listings.update_favorite_alert(buyer, first_alerts[0]["id"], "delete")
    assert listings.update_favorite_alert(buyer, first_alerts[1]["id"], "read")
    assert {item["listing_id"] for item in listings.favorite_alerts(buyer)["unread_reasons"]} == {first.id, second.id}
    url = f"/api/v1/favorites/{first.id}/alerts/read"
    assert client.post(url).status_code == 401
    assert client.post(url, headers=headers(buyer)).status_code == 200
    assert client.post(url, headers=headers(buyer)).status_code == 200
    after = listings.favorite_alerts(buyer)
    assert after["unread_listing_ids"] == [second.id]
    assert len(after["items"]) == 1 and after["items"][0]["listing_id"] == second.id
    assert listings.favorite_alerts(other)["unread_listing_ids"] == [first.id]
    assert listings.favorite_alerts(other)["unread"] == 2
    assert client.post(f"/api/v1/favorites/{second.id}/alerts/read", headers=headers(other)).status_code == 404


def test_sold_public_images_expire_before_visibility_deadline(tmp_path):
    listings = ListingService(f"sqlite:///{tmp_path / 'sold-images.db'}")
    owner = str(uuid4())
    with listings._session_factory() as session:
        session.add(UserRecord(id=owner, name="Test", email="owner@example.test", surname="",
                               state="active", created_at=datetime.now(UTC)))
        session.commit()
    home = listings.create(ListingCreate(title="House", mode="sale"), owner, published=True,
                           images=[f"{owner}/owner/photo"])
    assert listings.change_status(home.id, "published", "sold", owner)
    with listings._session_factory() as session:
        session.get(ListingRecord, home.id).sold_at = datetime.now(UTC) - timedelta(days=7) + timedelta(seconds=90)
        session.commit()
    class Storage(FakeMediaStorage):
        def create_signed_urls(self, object_paths, expires_in=3600):
            self.expires_in = expires_in
            return super().create_signed_urls(object_paths, expires_in)
    storage = Storage()
    assert listings.list(storage, listing_id=home.id)[0].images
    assert 0 < storage.expires_in <= 90
    with listings._session_factory() as session:
        session.get(ListingRecord, home.id).sold_at = datetime.now(UTC) - timedelta(days=8)
        session.commit()
    assert listings.list(storage, listing_id=home.id) == []
    assert listings.list(storage, listing_id=home.id, viewer_id=owner)[0].images
    assert storage.expires_in == 3600


def test_archived_and_deleted_favorite_alerts_keep_snapshot(tmp_path):
    listings = ListingService(f"sqlite:///{tmp_path / 'unavailable-alerts.db'}")
    owner, buyer = str(uuid4()), str(uuid4())
    with listings._session_factory() as session:
        for uid in (owner, buyer):
            session.add(UserRecord(id=uid, name="Test", email=f"{uid}@example.test", surname="",
                                   state="active", created_at=datetime.now(UTC)))
        session.commit()
    home = listings.create(ListingCreate(title="Old name", mode="sale"), owner, published=True)
    assert listings.add_favorite(buyer, home.id)
    assert listings.change_status(home.id, "published", "archived", owner)
    assert listings.delete_owned(home.id, owner)
    alerts = listings.favorite_alerts(buyer)
    assert alerts["unread"] == 1
    assert alerts["items"][0]["kind"] == "unavailable"
    assert alerts["items"][0]["listing_title"] == "Old name"
    assert alerts["items"][0]["listing_id"] == home.id


def test_currency_alert_is_retried_without_losing_original_recipients(monkeypatch, tmp_path):
    listings = ListingService(f"sqlite:///{tmp_path / 'pending-alerts.db'}")
    owner, buyer = str(uuid4()), str(uuid4())
    with listings._session_factory() as session:
        for uid in (owner, buyer):
            session.add(UserRecord(id=uid, name="Test", email=f"{uid}@example.test", surname="",
                                   state="active", created_at=datetime.now(UTC)))
        session.commit()
    home = listings.create(ListingCreate(title="House", mode="sale", sale_price_amount="100",
                                        sale_price_currency="EUR"), owner, published=True)
    assert listings.add_favorite(buyer, home.id)
    assert listings.edit_owned(home.id, owner, ListingCreate(title="House", mode="sale",
                               sale_price_amount="189", sale_price_currency="USD"))
    listings.remove_favorite(buyer, home.id)
    def unavailable():
        raise httpx.ConnectError("offline")
    monkeypatch.setattr("app.service.get_exchange_rates", unavailable)
    assert listings.favorite_alerts(buyer) == {"items": [], "unread": 0, "unread_listing_ids": [], "unread_reasons": [], "pending_error": True}
    monkeypatch.setattr("app.service.get_exchange_rates", lambda: {"rates": {"EUR": 1, "USD": 2}})
    result = listings.favorite_alerts(buyer)
    assert result["unread"] == 1
    assert result["items"][0]["kind"] == "price_drop"
    assert listings.favorite_alerts(buyer)["unread"] == 1


def test_original_prices_survive_edits_and_republishing(monkeypatch, tmp_path):
    listings = ListingService(f"sqlite:///{tmp_path / 'original-prices.db'}")
    monkeypatch.setattr(main, "listing_service", listings)
    owner = str(uuid4())
    with listings._session_factory() as session:
        session.add(UserRecord(id=owner, name="Test", email="owner@example.test", surname="",
                               state="active", created_at=datetime.now(UTC)))
        session.commit()
    initial = {"title": "Test home", "mode": "both", "sale_price_amount": "100",
               "sale_price_currency": "EUR", "monthly_rent_amount": "500", "monthly_rent_currency": "USD"}
    home = listings.create(ListingCreate(**initial), owner, published=True)
    assert home.original_sale_price_amount == 100
    assert home.original_monthly_rent_amount == 500
    edited = {**initial, "sale_price_amount": "80", "sale_price_currency": "USD",
              "monthly_rent_amount": "450"}
    assert listings.edit_owned(home.id, owner, ListingCreate(**edited))
    for data in (client.get("/api/v1/listings").json()[0], client.get(f"/api/v1/listings/{home.id}").json()):
        assert data["original_sale_price_amount"] == "100.00"
        assert data["original_sale_price_currency"] == "EUR"
        assert data["original_monthly_rent_amount"] == "500.00"
        assert data["original_monthly_rent_currency"] == "USD"
    assert listings.change_status(home.id, "published", "archived", owner)
    assert listings.change_status(home.id, "archived", "published", owner)
    assert listings.list(listing_id=home.id)[0].original_sale_price_currency == "EUR"
    assert listings.edit_owned(home.id, owner, ListingCreate(**initial))
    assert listings.list(listing_id=home.id)[0].original_sale_price_amount == home.original_sale_price_amount


def test_first_price_added_after_publication_becomes_baseline(tmp_path):
    listings = ListingService(f"sqlite:///{tmp_path / 'later-price.db'}")
    owner = str(uuid4())
    with listings._session_factory() as session:
        session.add(UserRecord(id=owner, name="Test", email="owner@example.test", surname="",
                               state="active", created_at=datetime.now(UTC)))
        session.commit()
    home = listings.create(ListingCreate(title="Test home", mode="sale"), owner, published=True)
    assert home.original_sale_price_amount is None
    for amount in ("100", "80"):
        assert listings.edit_owned(home.id, owner, ListingCreate(title="Test home", mode="sale",
                                   sale_price_amount=amount, sale_price_currency="EUR"))
    assert str(listings.list(listing_id=home.id)[0].original_sale_price_amount) == "100.00"


def test_seller_names_use_profile_and_do_not_misidentify_importer(monkeypatch, tmp_path):
    listings = ListingService(f"sqlite:///{tmp_path / 'sellers.db'}")
    monkeypatch.setattr(main, "listing_service", listings)
    owner, admin = str(uuid4()), str(uuid4())
    with listings._session_factory() as session:
        session.add_all([
            UserRecord(id=owner, name="Aki", username=None, email="owner@example.test", surname="Private",
                       state="active", created_at=datetime.now(UTC)),
            UserRecord(id=admin, name="Admin", username="administrator", email="admin@example.test",
                       surname="", state="active", created_at=datetime.now(UTC)),
        ])
        session.commit()
    payload = ListingCreate(title="Test home", mode="sale")
    direct = listings.create(payload, owner, published=True)
    imported = listings.create(payload, admin, published=True)
    with listings._session_factory() as session:
        session.add(ListingImportRecord(id=str(uuid4()), user_id=admin, source_owner_id=None,
            listing_id=imported.id, source="instagram", source_account_id="source",
            source_post_id="post", status="imported", raw_payload={}, created_at=datetime.now(UTC)))
        session.commit()
    public = {item["id"]: item for item in client.get("/api/v1/listings").json()}
    assert public[direct.id]["seller_name"] == "Aki"
    assert public[imported.id]["seller_name"] is None
    assert "email" not in public[direct.id]
    assert "surname" not in public[direct.id]


def test_new_conversation_favorites_listing_only_for_clients(monkeypatch, tmp_path):
    listings = ListingService(f"sqlite:///{tmp_path / 'conversation-favorites.db'}")
    monkeypatch.setattr(main, "listing_service", listings)
    monkeypatch.setattr(main, "messaging_service", MessagingService(listings._session_factory))
    owner, buyer, other = (str(uuid4()) for _ in range(3))
    with listings._session_factory() as session:
        for user_id in (owner, buyer, other):
            session.add(UserRecord(id=user_id, name="Test", email=f"{user_id}@example.test",
                                   surname="", state="active", created_at=datetime.now(UTC)))
        session.flush()
        role = session.scalar(select(RoleRecord.id).where(RoleRecord.name == "client"))
        session.add(UserRoleRecord(user_id=buyer, role_id=role))
        session.commit()
    home = listings.create(ListingCreate(title="Test home", mode="sale"), owner, published=True)
    headers = lambda user: {"Authorization": f"Bearer {access_token(user_id=user)}"}
    payload = {"listing_id": home.id, "body": "Hello"}
    assert client.post("/api/v1/conversations", json=payload, headers=headers(owner)).status_code == 409
    assert client.get("/api/v1/favorites", headers=headers(buyer)).json() == []
    assert client.post("/api/v1/conversations", json=payload, headers=headers(buyer)).status_code == 201
    assert client.get("/api/v1/favorites", headers=headers(buyer)).json() == [home.id]
    assert client.delete(f"/api/v1/favorites/{home.id}", headers=headers(buyer)).status_code == 200
    assert client.post("/api/v1/conversations", json=payload, headers=headers(buyer)).status_code == 201
    assert client.get("/api/v1/favorites", headers=headers(buyer)).json() == []
    assert client.post("/api/v1/conversations", json=payload, headers=headers(other)).status_code == 201
    assert listings.favorite_ids(other) == []


def test_messaging_participants_unread_status_and_deleted_listing(monkeypatch, tmp_path):
    listings = ListingService(f"sqlite:///{tmp_path / 'messages.db'}")
    monkeypatch.setattr(main, "listing_service", listings)
    monkeypatch.setattr(main, "messaging_service", MessagingService(listings._session_factory))
    owner, buyer, stranger = [str(uuid4()) for _ in range(3)]
    with listings._session_factory() as session:
        for user_id in (owner, buyer, stranger):
            session.add(UserRecord(id=user_id, name="Test", email=f"{user_id}@example.test",
                                   surname="", state="active", created_at=datetime.now(UTC)))
        session.commit()
        session.get(UserRecord, buyer).name = " Aki "
        session.get(UserRecord, buyer).surname = " Sato "
        session.get(UserRecord, owner).name = "Ken"
        session.get(UserRecord, owner).surname = "Tanaka"
        session.get(UserRecord, owner).username = "seller"
        session.commit()
    home = listings.create(ListingCreate(title="Test home", mode="sale"), owner, published=True)
    headers = lambda user: {"Authorization": f"Bearer {access_token(user_id=user)}"}
    start = {"listing_id": home.id, "body": " Hello "}
    assert client.post("/api/v1/conversations", json=start).status_code == 401
    assert client.post("/api/v1/conversations", json={**start, "body": "  "}, headers=headers(buyer)).status_code == 422
    assert client.post("/api/v1/conversations", json=start, headers=headers(owner)).status_code == 409
    result = client.post("/api/v1/conversations", json=start, headers=headers(buyer))
    assert result.status_code == 201
    conversation_id = result.json()["id"]
    base = f"/api/v1/conversations/{conversation_id}"
    assert client.get("/api/v1/conversations", headers=headers(owner)).json()[0]["other_name"] == "Aki Sato"
    assert client.get(base, headers=headers(owner)).json()["other_name"] == "Aki Sato"
    assert client.get("/api/v1/conversations", headers=headers(buyer)).json()[0]["other_name"] == "seller"
    assert client.get(base, headers=headers(buyer)).json()["other_name"] == "seller"
    with listings._session_factory() as session:
        session.get(UserRecord, buyer).surname = ""
        session.commit()
    assert client.get(base, headers=headers(owner)).json()["other_name"] == "Aki"
    assert client.post("/api/v1/conversations", json=start, headers=headers(buyer)).json()["id"] == conversation_id
    assert client.get("/api/v1/conversations", headers=headers(stranger)).json() == []
    assert client.get(base, headers=headers(stranger)).status_code == 404
    assert client.post(f"{base}/messages", json={"body": "intruder"}, headers=headers(stranger)).status_code == 404
    assert client.put(f"{base}/status", json={"status": "closed"}, headers=headers(stranger)).status_code == 404
    assert client.get("/api/v1/conversations", headers=headers(owner)).json()[0]["unread"] == 2
    messages = client.get(base, headers=headers(owner)).json()["messages"]
    assert messages[0]["body"] == "Hello"
    assert client.post(f"{base}/read", json={"message_ids": [messages[0]["id"]]}, headers=headers(owner)).status_code == 200
    assert client.get("/api/v1/conversations", headers=headers(owner)).json()[0]["unread"] == 1
    assert client.post(f"{base}/messages", json={"body": "Response"}, headers=headers(owner)).status_code == 201
    assert client.get("/api/v1/conversations", headers=headers(buyer)).json()[0]["unread"] == 1
    assert client.get(base, headers=headers(owner)).json()["status"] == "inquiry"
    assert client.get(base, headers=headers(owner)).json()["can_manage_status"] is True
    assert client.put(f"{base}/status", json={"status": "formal_interest"}, headers=headers(buyer)).status_code == 404
    assert client.put(f"{base}/status", json={"status": "visit"}, headers=headers(owner)).status_code == 422
    assert client.put(f"{base}/status", json={"status": "formal_interest"}, headers=headers(owner)).status_code == 200
    detail = client.get(base, headers=headers(buyer)).json()
    assert detail["status"] is None
    assert detail["can_manage_status"] is False
    assert detail["status_history"] == []
    assert client.get("/api/v1/conversations", headers=headers(buyer)).json()[0]["status"] is None
    seller_detail = client.get(base, headers=headers(owner)).json()
    assert seller_detail["status"] == "formal_interest"
    assert seller_detail["status_history"][0]["mine"] is True
    for status in ("negotiation", "sale_failed"):
        assert client.put(f"{base}/status", json={"status": status}, headers=headers(buyer)).status_code == 404
        assert client.put(f"{base}/status", json={"status": status}, headers=headers(owner)).status_code == 200
        seller_detail = client.get(base, headers=headers(owner)).json()
        assert seller_detail["status"] == status
        assert seller_detail["status_history"][-1]["status"] == status
    assert client.put(f"{base}/status", json={"status": "closed"}, headers=headers(owner)).status_code == 200
    assert listings.delete_owned(home.id, owner)
    detail = client.get(base, headers=headers(buyer)).json()
    assert detail["listing_id"] is None
    assert detail["listing_title"] == "Test home"
    assert len(detail["messages"]) == 3
    assert client.post(f"{base}/messages", json={"body": "Follow-up"}, headers=headers(buyer)).status_code == 201


def test_legacy_sqlite_messaging_statuses_preserve_history(tmp_path):
    from sqlalchemy import create_engine, text
    from app.database import migrate_sqlite_compatibility

    engine = create_engine(f"sqlite:///{tmp_path / 'old-status.db'}")
    with engine.begin() as connection:
        connection.execute(text("create table conversations (status varchar(30))"))
        connection.execute(text("create table conversation_status_history (status varchar(30))"))
        for value in ("visit", "negotiation", "not_interested", "closed", "formal_interest"):
            connection.execute(text("insert into conversations values (:status)"), {"status": value})
            connection.execute(text("insert into conversation_status_history values (:status)"), {"status": value})
    migrate_sqlite_compatibility(engine)
    with engine.connect() as connection:
        statuses = connection.execute(text("select status from conversations")).scalars().all()
        history = connection.execute(text("select status from conversation_status_history")).scalars().all()
    assert statuses == ["inquiry", "negotiation", "inquiry", "closed", "formal_interest"]
    assert history == ["visit", "negotiation", "not_interested", "closed", "formal_interest"]


def test_conversation_messages_paginate_without_skips(monkeypatch, tmp_path):
    from app.models import MessageRecord

    listings = ListingService(f"sqlite:///{tmp_path / 'message-pages.db'}")
    monkeypatch.setattr(main, "messaging_service", MessagingService(listings._session_factory))
    owner, buyer, stranger = (str(uuid4()) for _ in range(3))
    with listings._session_factory() as session:
        for user_id in (owner, buyer, stranger):
            session.add(UserRecord(id=user_id, name="Test", email=f"{user_id}@example.test",
                                   surname="", state="active", created_at=datetime.now(UTC)))
        session.commit()
    home = listings.create(ListingCreate(title="Test home", mode="sale"), owner, published=True)
    headers = lambda user: {"Authorization": f"Bearer {access_token(user_id=user)}"}
    conversation = client.post("/api/v1/conversations", json={"listing_id": home.id, "body": "First"}, headers=headers(buyer)).json()["id"]
    with listings._session_factory() as session:
        first = session.scalar(select(MessageRecord).where(MessageRecord.conversation_id == conversation))
        first.created_at = datetime(2026, 1, 1, tzinfo=UTC)
        for index in range(24):
            session.add(MessageRecord(id=str(uuid4()), conversation_id=conversation, sender_id=buyer,
                                      body=f"Message {index}", created_at=datetime(2026, 1, 2, tzinfo=UTC)))
        session.commit()
    base = f"/api/v1/conversations/{conversation}"
    page = client.get(base, headers=headers(owner)).json()
    assert len(page["messages"]) == 10 and page["has_more"]
    received = page["messages"][:]
    cursor = page["messages"][0]["id"]
    assert client.get(f"{base}/messages", params={"before": cursor}, headers=headers(stranger)).status_code == 404
    assert client.get(f"{base}/messages", params={"before": str(uuid4())}, headers=headers(owner)).status_code == 404
    while page["has_more"]:
        page = client.get(f"{base}/messages", params={"before": cursor}, headers=headers(owner)).json()
        received = page["messages"] + received
        cursor = page["messages"][0]["id"]
    assert len(received) == 25
    assert len({message["id"] for message in received}) == 25
    assert received[0]["body"] == "First"
    assert [message["id"] for message in received[1:]] == sorted(message["id"] for message in received[1:])


def test_seller_message_templates_are_private_and_reusable(monkeypatch, tmp_path):
    listings = ListingService(f"sqlite:///{tmp_path / 'templates.db'}")
    monkeypatch.setattr(main, "listing_service", listings)
    monkeypatch.setattr(main, "messaging_service", MessagingService(listings._session_factory))
    seller, buyer, other = (str(uuid4()) for _ in range(3))
    with listings._session_factory() as session:
        for user_id in (seller, buyer, other):
            session.add(UserRecord(id=user_id, name="Test", email=f"{user_id}@example.test",
                                   surname="", state="active", created_at=datetime.now(UTC)))
        session.commit()
    home = listings.create(ListingCreate(title="Test home", mode="sale"), seller, published=True)
    other_home = listings.create(ListingCreate(title="Other home", mode="sale"), other, published=True)
    headers = lambda user: {"Authorization": f"Bearer {access_token(user_id=user)}"}
    first = client.post("/api/v1/conversations", json={"listing_id": home.id, "body": "Hello"}, headers=headers(buyer)).json()["id"]
    second = client.post("/api/v1/conversations", json={"listing_id": home.id, "body": "Hello"}, headers=headers(other)).json()["id"]
    third = client.post("/api/v1/conversations", json={"listing_id": other_home.id, "body": "Hello"}, headers=headers(buyer)).json()["id"]
    path = "/api/v1/message-templates"
    assert client.get(path).status_code == 401
    assert client.get(path, headers=headers(buyer)).status_code == 403
    assert client.get("/api/v1/auth/me", headers=headers(seller)).json()["can_manage_templates"] is True
    assert client.post(path, json={"title": "  ", "body": "Hi"}, headers=headers(seller)).status_code == 422
    created = client.post(path, json={"title": " Contact ", "body": " Hello "}, headers=headers(seller))
    assert created.status_code == 201
    item = created.json()
    assert item["title"] == "Contact" and item["body"] == "Hello"
    assert client.get(path, headers=headers(seller)).json() == [item]
    assert client.get(path, headers=headers(other)).json() == []
    default_path = f"{path}/defaults/contact"
    assert client.put(default_path, json={"title": "Contact", "body": "Private"}, headers=headers(buyer)).status_code == 403
    override = client.put(default_path, json={"title": "My contact", "body": "Write here"}, headers=headers(seller))
    assert override.status_code == 200 and override.json()["default_key"] == "contact"
    updated = client.put(default_path, json={"title": "My contact", "body": "New details"}, headers=headers(seller))
    assert updated.json()["id"] == override.json()["id"]
    assert updated.json()["body"] == "New details"
    disabled_path = f"{path}/defaults/disabled"
    visibility_path = f"{default_path}/visibility"
    assert client.get(disabled_path, headers=headers(seller)).json() == []
    assert client.get(disabled_path, headers=headers(buyer)).status_code == 403
    assert client.put(visibility_path, json={"enabled": False}, headers=headers(buyer)).status_code == 403
    for _ in range(2):
        assert client.put(visibility_path, json={"enabled": False}, headers=headers(seller)).status_code == 200
    assert client.get(disabled_path, headers=headers(seller)).json() == ["contact"]
    assert client.get(disabled_path, headers=headers(other)).json() == []
    assert client.get(path, headers=headers(seller)).json() == [item, updated.json()]
    assert client.put(f"{path}/defaults/unknown/visibility", json={"enabled": False}, headers=headers(seller)).status_code == 422
    assert client.put(visibility_path, json={"enabled": True}, headers=headers(seller)).status_code == 200
    assert client.get(disabled_path, headers=headers(seller)).json() == []
    assert client.get(path, headers=headers(seller)).json() == [item, updated.json()]
    assert client.get(path, headers=headers(other)).json() == []
    assert client.put(f"{path}/defaults/unknown", json={"title": "X", "body": "X"}, headers=headers(seller)).status_code == 422
    assert client.put(f"{path}/{item['id']}", json={"title": "X", "body": "X"}, headers=headers(other)).status_code == 404
    assert client.delete(f"{path}/{item['id']}", headers=headers(buyer)).status_code == 403
    personal_visibility = f"{path}/{item['id']}/visibility"
    assert item["enabled"] is True
    assert client.put(personal_visibility, json={"enabled": False}, headers=headers(buyer)).status_code == 403
    assert client.put(personal_visibility, json={"enabled": False}, headers=headers(other)).status_code == 404
    assert client.put(f"{path}/{override.json()['id']}/visibility", json={"enabled": False}, headers=headers(seller)).status_code == 404
    assert client.put(personal_visibility, json={"enabled": False}, headers=headers(seller)).json()["enabled"] is False
    changed = client.put(f"{path}/{item['id']}", json={"title": "Visit", "body": "When?"}, headers=headers(seller))
    assert changed.status_code == 200 and changed.json()["body"] == "When?" and changed.json()["enabled"] is False
    assert client.get(path, headers=headers(seller)).json()[0] == changed.json()
    reenabled = client.put(personal_visibility, json={"enabled": True}, headers=headers(seller))
    assert reenabled.json()["enabled"] is True and reenabled.json()["body"] == "When?"
    assert client.delete(f"{path}/{item['id']}", headers=headers(seller)).status_code == 200
    assert client.get(path, headers=headers(seller)).json() == [updated.json()]
    owner_without_conversations = str(uuid4())
    with listings._session_factory() as session:
        session.add(UserRecord(id=owner_without_conversations, name="Owner", surname="", email="owner@example.test",
                               state="active", created_at=datetime.now(UTC)))
        role_id = session.scalar(select(RoleRecord.id).where(RoleRecord.name == "owner"))
        session.add(UserRoleRecord(user_id=owner_without_conversations, role_id=role_id))
        session.commit()
    assert client.get(path, headers=headers(owner_without_conversations)).json() == []


def test_subscription_administration_and_template_entitlements(monkeypatch, tmp_path):
    listings = ListingService(f"sqlite:///{tmp_path / 'subscriptions.db'}")
    monkeypatch.setattr(main, "listing_service", listings)
    monkeypatch.setattr(main, "messaging_service", MessagingService(listings._session_factory))
    owner, admin, client_id = (str(uuid4()) for _ in range(3))
    with listings._session_factory() as session:
        for user_id in (owner, admin, client_id):
            session.add(UserRecord(id=user_id, name="Test", email=f"{user_id}@example.test",
                                   surname="", state="active", created_at=datetime.now(UTC)))
        session.flush()
        for user_id, role in ((owner, "owner"), (admin, "admin"), (client_id, "client")):
            role_id = session.scalar(select(RoleRecord.id).where(RoleRecord.name == role))
            session.add(UserRoleRecord(user_id=user_id, role_id=role_id))
        session.commit()
    headers = lambda user: {"Authorization": f"Bearer {access_token(user_id=user)}"}
    base = "/api/v1/admin/advertiser-subscriptions"
    templates = "/api/v1/message-templates"
    payload = {"title": "Custom", "body": "Hello"}

    assert client.get(base, headers=headers(owner)).status_code == 403
    assert client.get("/api/v1/auth/me", headers=headers(admin)).json()["can_admin"] is True
    assert client.get("/api/v1/auth/me", headers=headers(owner)).json()["can_admin"] is False
    assert client.get(base, headers=headers(admin)).json()[0]["plan"] == "free"
    assert client.get("/api/v1/owner/subscription", headers=headers(client_id)).status_code == 403
    assert client.get("/api/v1/owner/subscription", headers=headers(owner)).json()["agent_limit"] == 0
    assert client.post(templates, json=payload, headers=headers(owner)).status_code == 403
    assert client.put(f"{templates}/defaults/contact", json=payload, headers=headers(owner)).status_code == 403
    assert client.get(f"{templates}/capabilities", headers=headers(owner)).json() == {"can_customize": False}
    assert client.put(f"{templates}/defaults/contact/visibility", json={"enabled": False}, headers=headers(owner)).status_code == 200
    assert client.put(f"{base}/{client_id}", json={"plan": "benzaiten"}, headers=headers(admin)).status_code == 404
    assert client.put(f"{base}/{owner}", json={"plan": "invalid"}, headers=headers(admin)).status_code == 422
    assert client.put(f"{base}/{owner}", json={"plan": "free", "extra_agents": 1}, headers=headers(admin)).status_code == 422
    assert client.put(f"{base}/{owner}", json={"plan": "benzaiten", "extra_agents": 6}, headers=headers(admin)).status_code == 422
    assert client.put(f"{base}/{owner}", json={"plan": "benzaiten", "extra_agents": 5, "extra_mega_promotions": 2}, headers=headers(admin)).status_code == 200
    advertiser = client.get(base, headers=headers(admin)).json()[0]
    assert advertiser["extra_agents"] == 5 and advertiser["extra_mega_promotions"] == 2
    summary = client.get("/api/v1/owner/subscription", headers=headers(owner)).json()
    assert (summary["agent_limit"], summary["promotion_limit"], summary["mega_promotion_limit"]) == (8, 3, 2)
    created = client.post(templates, json=payload, headers=headers(owner))
    assert created.status_code == 201
    assert client.put(f"{base}/{owner}", json={"plan": "free"}, headers=headers(admin)).status_code == 200
    assert client.get(templates, headers=headers(owner)).json() == []
    assert client.put(f"{templates}/{created.json()['id']}", json=payload, headers=headers(owner)).status_code == 403
    assert client.put(f"{base}/{owner}", json={"plan": "daikokuten"}, headers=headers(admin)).status_code == 200
    summary = client.get("/api/v1/owner/subscription", headers=headers(owner)).json()
    assert (summary["agent_limit"], summary["promotion_limit"], summary["mega_promotion_limit"]) == (10, 10, 1)
    assert client.get(templates, headers=headers(owner)).json() == [created.json()]


def test_legacy_sqlite_subscription_migration_clears_only_advertiser_templates_once(tmp_path):
    from sqlalchemy import create_engine, text
    from app.database import migrate_sqlite_compatibility

    engine = create_engine(f"sqlite:///{tmp_path / 'old-subscriptions.db'}")
    with engine.begin() as connection:
        connection.execute(text("create table user_profiles (id text primary key, username text, instagram_username text)"))
        connection.execute(text("create table roles (id integer primary key, name text)"))
        connection.execute(text("create table user_roles (user_id text, role_id integer)"))
        connection.execute(text("create table message_templates (owner_id text, default_key text, enabled boolean not null default true)"))
        connection.execute(text("insert into user_profiles (id) values ('owner'), ('other')"))
        connection.execute(text("insert into roles values (1, 'owner')"))
        connection.execute(text("insert into user_roles values ('owner', 1)"))
        connection.execute(text("insert into message_templates (owner_id) values ('owner'), ('other')"))
    migrate_sqlite_compatibility(engine)
    with engine.begin() as connection:
        assert connection.execute(text("select owner_id from message_templates")).scalars().all() == ["other"]
        assert connection.execute(text("select subscription_plan, extra_agents, extra_mega_promotions from user_profiles where id = 'owner'")).one() == ("free", 0, 0)
        connection.execute(text("insert into message_templates (owner_id) values ('owner')"))
    migrate_sqlite_compatibility(engine)
    with engine.connect() as connection:
        assert connection.execute(text("select count(*) from message_templates")).scalar_one() == 2


def test_legacy_sqlite_templates_are_enabled(tmp_path):
    from sqlalchemy import create_engine, text
    from app.database import migrate_sqlite_compatibility

    engine = create_engine(f"sqlite:///{tmp_path / 'old-templates.db'}")
    with engine.begin() as connection:
        connection.execute(text("create table message_templates (owner_id text, default_key varchar(20))"))
        connection.execute(text("insert into message_templates values ('owner', null)"))
    migrate_sqlite_compatibility(engine)
    migrate_sqlite_compatibility(engine)
    with engine.connect() as connection:
        assert connection.execute(text("select enabled from message_templates")).scalar_one() == 1


def test_messaging_rejects_unassigned_import_and_unpublished_listing(monkeypatch, tmp_path):
    listings = ListingService(f"sqlite:///{tmp_path / 'message_import.db'}")
    monkeypatch.setattr(main, "messaging_service", MessagingService(listings._session_factory))
    owner, buyer = str(uuid4()), str(uuid4())
    with listings._session_factory() as session:
        for user_id in (owner, buyer):
            session.add(UserRecord(id=user_id, name="Test", email=f"{user_id}@example.test",
                                   surname="", state="active", created_at=datetime.now(UTC)))
        session.commit()
    payload = ListingCreate(title="Test home", mode="sale")
    imported = listings.create(payload, owner, published=True)
    draft = listings.create(payload, owner, published=False)
    with listings._session_factory() as session:
        session.add(ListingImportRecord(id=str(uuid4()), user_id=owner, source_owner_id=None,
            listing_id=imported.id, source="instagram", source_account_id="source",
            source_post_id="post", status="imported", raw_payload={}, created_at=datetime.now(UTC)))
        session.commit()
    for listing_id in (imported.id, draft.id):
        response = client.post("/api/v1/conversations", json={"listing_id": listing_id, "body": "Hello"},
                               headers={"Authorization": f"Bearer {access_token(user_id=buyer)}"})
        assert response.status_code == 409


def test_messaging_import_goes_to_source_owner_not_importer(monkeypatch, tmp_path):
    listings = ListingService(f"sqlite:///{tmp_path / 'message_source.db'}")
    monkeypatch.setattr(main, "messaging_service", MessagingService(listings._session_factory))
    importer, owner, buyer = [str(uuid4()) for _ in range(3)]
    with listings._session_factory() as session:
        for user_id in (importer, owner, buyer):
            session.add(UserRecord(id=user_id, name="Test", email=f"{user_id}@example.test",
                                   surname="", state="active", created_at=datetime.now(UTC)))
        session.commit()
    home = listings.create(ListingCreate(title="Imported home", mode="sale"), importer, published=True)
    with listings._session_factory() as session:
        session.add(ListingImportRecord(id=str(uuid4()), user_id=importer, source_owner_id=owner,
            listing_id=home.id, source="instagram", source_account_id="source",
            source_post_id="post", status="imported", raw_payload={}, created_at=datetime.now(UTC)))
        session.commit()
    response = client.post("/api/v1/conversations", json={"listing_id": home.id, "body": "Hello"},
                           headers={"Authorization": f"Bearer {access_token(user_id=buyer)}"})
    assert response.status_code == 201
    for user_id, expected in ((owner, 1), (importer, 0)):
        inbox = client.get("/api/v1/conversations", headers={"Authorization": f"Bearer {access_token(user_id=user_id)}"})
        assert len(inbox.json()) == expected


def test_owner_imports_one_instagram_post_before_publishing(monkeypatch, tmp_path):
    database_url = f"sqlite:///{tmp_path / 'single-instagram.db'}"
    listings = ListingService(database_url)
    storage = FakeMediaStorage()
    requests = []
    def graph(request):
        requests.append(request)
        if request.url.path.endswith("/me/assigned_instagram_accounts"):
            return httpx.Response(200, json={"data": [{"id": "123"}]})
        fields = request.url.params["fields"]
        assert "business_discovery.username(example)" in fields
        if ".after(" not in fields:
            return httpx.Response(200, json={"business_discovery": {"id": "456", "media": {
                "data": [{"id": "1", "permalink": "https://www.instagram.com/p/OTHER/"}],
                "paging": {"cursors": {"after": "next-page"}},
            }}})
        assert '.after(next-page)' in fields
        return httpx.Response(200, json={"business_discovery": {"id": "456", "media": {"data": [{
            "id": "2", "permalink": "https://www.instagram.com/p/Match_1/",
            "caption": "House for sale in Nara\nPrice: ¥1,000,000",
            "media_type": "IMAGE", "media_url": "https://cdninstagram.com/test.jpg",
        }]}}})
    imports = main.InstagramImportService(settings=Settings(instagram_graph_access_token="token",
        supabase_service_role_key=None), transport=httpx.MockTransport(graph),
        database_url=database_url, media_storage=storage)
    monkeypatch.setattr(main, "listing_service", listings)
    monkeypatch.setattr(main, "instagram_service", imports)
    owner = str(uuid4())
    with listings._session_factory() as session:
        session.add(UserRecord(id=owner, name="Test", email="owner@example.test",
                               surname="", state="active", created_at=datetime.now(UTC)))
        session.flush()
        role = session.scalar(select(RoleRecord).where(RoleRecord.name == "owner"))
        session.add(UserRoleRecord(user_id=owner, role_id=role.id))
        session.commit()
    headers = {"Authorization": f"Bearer {access_token(user_id=owner)}"}
    source = {"username": "@Example", "url": "https://www.instagram.com/p/Match_1/?igsh=abc"}
    preview_url = "/api/v1/owner/instagram-preview"
    assert client.post(preview_url, json=source).status_code == 401
    assert client.post(preview_url, json=source, headers={
        "Authorization": f"Bearer {access_token(user_id=str(uuid4()))}"}).status_code == 403
    for bad in ("https://instagram.com.evil.test/p/Match_1/", "http://instagram.com/p/Match_1/",
                "https://instagram.com@evil.test/p/Match_1/", "https://instagram.com/accounts/login/"):
        assert client.post(preview_url, json={**source, "url": bad}, headers=headers).status_code == 422
    assert not requests
    preview = client.post(preview_url, json=source, headers=headers)
    assert preview.status_code == 200
    assert preview.json()["source_post_id"] == "2"
    assert preview.json()["suggested"]["sale_price_amount"] == "1000000"
    assert len(preview.json()["images"]) == 1
    assert not storage.uploaded
    no_match = client.post(preview_url, json={**source, "url": "https://instagram.com/p/missing/"}, headers=headers)
    assert no_match.status_code == 404
    payload = {"title": "Reviewed house", "description": "Reviewed", "mode": "sale"}
    result = client.post("/api/v1/owner/listings", headers=headers, data={
        "payload": json.dumps(payload), "instagram_source": json.dumps(source),
    })
    assert result.status_code == 201
    public = client.get(f"/api/v1/listings/{result.json()['id']}").json()
    assert public["title"] == "Reviewed house"
    assert public["images"][0]["url"] == f"https://storage.example/{storage.uploaded[0][1]}"
    assert client.delete(f"/api/v1/owner/listings/{result.json()['id']}", headers=headers).status_code == 200
    assert storage.deleted == [storage.uploaded[0][1]]
    def fail_store(source_url, path):
        raise MediaStorageError("storage unavailable")
    monkeypatch.setattr(storage, "store_image", fail_store)
    failed = client.post("/api/v1/owner/listings", headers=headers, data={
        "payload": json.dumps(payload), "instagram_source": json.dumps(source),
    })
    assert failed.status_code == 503
    assert len(storage.deleted) == 2
    assert client.get("/api/v1/owner/listings", headers=headers).json() == []


def test_owner_registration_publishes_photos_and_cleans_up(monkeypatch, tmp_path):
    database_url = f"sqlite:///{tmp_path / 'registration.db'}"
    listings = ListingService(database_url)
    storage = FakeMediaStorage()
    imports = main.InstagramImportService(settings=Settings(supabase_service_role_key=None),
        database_url=database_url, media_storage=storage)
    monkeypatch.setattr(main, "listing_service", listings)
    monkeypatch.setattr(main, "instagram_service", imports)
    owner, other = str(uuid4()), str(uuid4())
    with listings._session_factory() as session:
        for user_id in (owner, other):
            session.add(UserRecord(id=user_id, name="Test", email=f"{user_id}@example.test",
                                   surname="", state="active", created_at=datetime.now(UTC)))
        session.flush()
        role = session.scalar(select(RoleRecord).where(RoleRecord.name == "owner"))
        session.add(UserRoleRecord(user_id=owner, role_id=role.id))
        session.commit()
    own = {"Authorization": f"Bearer {access_token(user_id=owner)}"}
    foreign = {"Authorization": f"Bearer {access_token(user_id=other)}"}
    payload = json.dumps({"title": "New home", "description": "Description", "mode": "sale", "city": "Nara"})
    image = BytesIO()
    Image.new("RGB", (2, 2), "red").save(image, format="PNG")
    file = ("photo.png", image.getvalue(), "image/png")
    url = "/api/v1/owner/listings"
    assert client.post(url, data={"payload": payload}, files=[("photos", file)]).status_code == 401
    assert client.post(url, data={"payload": payload}, files=[("photos", file)], headers=foreign).status_code == 403
    assert client.post(url, data={"payload": payload}, files=[("photos", ("bad.png", b"no", "image/png"))], headers=own).status_code == 422
    assert client.post(url, data={"payload": payload}, files=[("photos", ("large.png", b"x" * (15 * 1024 * 1024 + 1), "image/png"))], headers=own).status_code == 422
    assert client.post(url, data={"payload": payload}, files=[("photos", file)] * 11, headers=own).status_code == 422
    assert not storage.uploaded
    response = client.post(url, data={"payload": payload}, files=[("photos", file), ("photos", file)], headers=own)
    assert response.status_code == 201
    listing_id = response.json()["id"]
    public = client.get(f"/api/v1/listings/{listing_id}")
    assert public.status_code == 200
    assert [item["url"] for item in public.json()["images"]] == [
        f"https://storage.example/{path}" for _, path in storage.uploaded
    ]
    assert client.delete(f"{url}/{listing_id}", headers=foreign).status_code == 403
    assert client.delete(f"{url}/{listing_id}", headers=own).status_code == 200
    assert storage.deleted == [path for _, path in storage.uploaded]

    def fail_upload(content, content_type, path):
        raise MediaStorageError("upload failed")

    monkeypatch.setattr(storage, "upload_image", fail_upload)
    response = client.post(url, data={"payload": payload}, files=[("photos", file)], headers=own)
    assert response.status_code == 503
    assert len(storage.deleted) == 3
    assert client.get(url, headers=own).json() == []

    monkeypatch.setattr(storage, "upload_image", lambda content, content_type, path: None)
    def fail_create(*args, **kwargs):
        raise RuntimeError("database failed")
    monkeypatch.setattr(listings, "create", fail_create)
    with pytest.raises(RuntimeError, match="database failed"):
        client.post(url, data={"payload": payload}, files=[("photos", file)], headers=own)
    assert len(storage.deleted) == 4


def test_listing_creation_assigns_authenticated_user_as_owner(monkeypatch) -> None:
    monkeypatch.setattr(get_settings(), "supabase_jwt_secret", TEST_SECRET)
    response = client.post(
        "/api/v1/listings",
        json={
            "title": "Casa do propietario",
            "mode": "sale",
            "prefecture": "Hyogo",
            "city": "Kobe",
        },
        headers={"Authorization": f"Bearer {access_token(user_id='00000000-0000-4000-8000-000000000456')}"},
    )

    assert response.status_code == 201
    assert response.json()["owner_id"] == "00000000-0000-4000-8000-000000000456"
