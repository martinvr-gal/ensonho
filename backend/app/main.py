from uuid import UUID, uuid4
from typing import Literal
from io import BytesIO
import warnings

import httpx
from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, UploadFile
from PIL import Image, UnidentifiedImageError
from pydantic import ValidationError
from fastapi.security import HTTPAuthorizationCredentials
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from .auth import bearer_scheme, get_current_user, require_roles
from .config import get_settings
from .exchange_rates import get_exchange_rates
from .schemas import (
    ConversationStart,
    ConversationStatusChange,
    CurrentUser,
    DefaultTemplateVisibility,
    ImportedDraft,
    InstagramImportRequest,
    InstagramImportResponse,
    InstagramPostLink,
    Listing,
    ListingCreate,
    MarkMessagesRead,
    MessageCreate,
    MessageTemplate,
    PasswordLogin,
    PasswordRecovery,
    PasswordUpdate,
    Profile,
    ProfileUpdate,
    SubscriptionChange,
    UserRegistration,
)
from .messaging import ConversationUnavailable, MessageCursorUnavailable, MessagingService, SubscriptionRequired
from .media_storage import MAX_IMAGE_BYTES, MediaStorageError
from .service import (
    InstagramGraphAPIError,
    InstagramImportConfigurationError,
    InstagramImportService,
    InstagramPostNotFound,
    ListingService,
)

settings = get_settings()
app = FastAPI(
    title="Ensonho API",
    description="API inicial do portal inmobiliario de vivendas xaponesas.",
    version="0.1.0",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["*"],
)

listing_service = ListingService(settings.effective_database_url)
instagram_service = InstagramImportService(database_url=settings.effective_database_url)
messaging_service = MessagingService(listing_service._session_factory)


@app.exception_handler(SubscriptionRequired)
def subscription_required(_request, _error):
    return JSONResponse(status_code=403, content={"detail": "Esta función require unha subscrición de pagamento"})


def messaging_user(claims: dict = Depends(get_current_user)) -> str:
    try:
        return str(UUID(claims["sub"]))
    except (ValueError, TypeError):
        raise HTTPException(status_code=401, detail="Usuario non válido")


def favorites_user(user_id: str = Depends(messaging_user)) -> str:
    if not listing_service.can_favorite(user_id):
        raise HTTPException(status_code=403, detail="Favoritos dispoñibles só para clientes activos")
    return user_id


@app.get("/api/v1/favorites", response_model=list[UUID])
def favorites(user_id: str = Depends(favorites_user)) -> list[str]:
    return listing_service.favorite_ids(user_id)


@app.put("/api/v1/favorites/{listing_id}")
def add_favorite(listing_id: UUID, user_id: str = Depends(favorites_user)) -> dict:
    if not listing_service.add_favorite(user_id, str(listing_id)):
        raise HTTPException(status_code=404, detail="Vivenda non atopada")
    return {"ok": True}


@app.delete("/api/v1/favorites/{listing_id}")
def remove_favorite(listing_id: UUID, user_id: str = Depends(favorites_user)) -> dict:
    listing_service.remove_favorite(user_id, str(listing_id))
    return {"ok": True}


@app.get("/api/v1/favorite-alerts")
def favorite_alerts(user_id: str = Depends(favorites_user)) -> dict:
    return listing_service.favorite_alerts(user_id)


@app.post("/api/v1/favorite-alerts/read-all")
def read_all_favorite_alerts(user_id: str = Depends(favorites_user)) -> dict:
    listing_service.update_favorite_alert(user_id, None, "read")
    return {"ok": True}


@app.post("/api/v1/notifications/read-all")
def read_all_notifications(user_id: str = Depends(messaging_user)) -> dict:
    messaging_service.mark_all_notifications_read(user_id)
    return {"ok": True}


@app.post("/api/v1/favorites/{listing_id}/alerts/read")
def read_listing_alerts(listing_id: UUID, user_id: str = Depends(favorites_user)) -> dict:
    if not listing_service.read_listing_alerts(user_id, str(listing_id)):
        raise HTTPException(status_code=404, detail="Favorita non atopada")
    return {"ok": True}


@app.post("/api/v1/favorite-alerts/{alert_id}/read")
def read_favorite_alert(alert_id: UUID, user_id: str = Depends(favorites_user)) -> dict:
    if not listing_service.update_favorite_alert(user_id, str(alert_id), "read"):
        raise HTTPException(status_code=404, detail="Aviso non atopado")
    return {"ok": True}


@app.delete("/api/v1/favorite-alerts/{alert_id}")
def delete_favorite_alert(alert_id: UUID, user_id: str = Depends(favorites_user)) -> dict:
    if not listing_service.update_favorite_alert(user_id, str(alert_id), "delete"):
        raise HTTPException(status_code=404, detail="Aviso non atopado")
    return {"ok": True}


@app.post("/api/v1/conversations", status_code=201)
def start_conversation(payload: ConversationStart, user_id: str = Depends(messaging_user)) -> dict:
    try:
        conversation_id = messaging_service.start(str(payload.listing_id), user_id, payload.body)
    except ConversationUnavailable as error:
        raise HTTPException(status_code=409, detail="Non é posible contactar co anunciante desta vivenda") from error
    return {"id": conversation_id}


@app.get("/api/v1/conversations")
def conversations(user_id: str = Depends(messaging_user)) -> list[dict]:
    return messaging_service.list(user_id)


@app.get("/api/v1/conversations/{conversation_id}")
def conversation_detail(conversation_id: UUID, user_id: str = Depends(messaging_user)) -> dict:
    result = messaging_service.detail(str(conversation_id), user_id)
    if result is None:
        raise HTTPException(status_code=404, detail="Conversa non atopada")
    return result


@app.post("/api/v1/conversations/{conversation_id}/messages", status_code=201)
def send_message(conversation_id: UUID, payload: MessageCreate, user_id: str = Depends(messaging_user)) -> dict:
    if not messaging_service.send(str(conversation_id), user_id, payload.body):
        raise HTTPException(status_code=404, detail="Conversa non atopada")
    return {"ok": True}


@app.get("/api/v1/conversations/{conversation_id}/messages")
def older_conversation_messages(conversation_id: UUID, before: UUID,
                                user_id: str = Depends(messaging_user)) -> dict:
    try:
        result = messaging_service.older_messages(str(conversation_id), user_id, str(before))
    except MessageCursorUnavailable as error:
        raise HTTPException(status_code=404, detail="Mensaxe non atopada") from error
    if result is None:
        raise HTTPException(status_code=404, detail="Conversa non atopada")
    return result


@app.post("/api/v1/conversations/{conversation_id}/read")
def read_messages(conversation_id: UUID, payload: MarkMessagesRead, user_id: str = Depends(messaging_user)) -> dict:
    if not messaging_service.mark_read(str(conversation_id), user_id, [str(item) for item in payload.message_ids]):
        raise HTTPException(status_code=404, detail="Conversa non atopada")
    return {"ok": True}


@app.put("/api/v1/conversations/{conversation_id}/status")
def update_conversation_status(conversation_id: UUID, payload: ConversationStatusChange,
                               user_id: str = Depends(messaging_user)) -> dict:
    if not messaging_service.change_status(str(conversation_id), user_id, payload.status):
        raise HTTPException(status_code=404, detail="Conversa non atopada")
    return {"ok": True}


def templates_user(user_id: str = Depends(messaging_user)) -> str:
    if not (listing_service.has_role(user_id, "owner") or listing_service.has_seller_conversation(user_id)):
        raise HTTPException(status_code=403, detail="Modelos dispoñibles só para anunciantes")
    return user_id


@app.get("/api/v1/message-templates")
def list_message_templates(user_id: str = Depends(templates_user)) -> list[dict]:
    return messaging_service.seller_templates(user_id, "list")


@app.get("/api/v1/message-templates/capabilities")
def message_template_capabilities(user_id: str = Depends(templates_user)) -> dict:
    return {"can_customize": messaging_service.can_customize_templates(user_id)}


@app.post("/api/v1/message-templates", status_code=201)
def create_message_template(payload: MessageTemplate, user_id: str = Depends(templates_user)) -> dict:
    return messaging_service.seller_templates(user_id, "create", title=payload.title, body=payload.body)


@app.get("/api/v1/message-templates/defaults/disabled")
def list_disabled_default_templates(user_id: str = Depends(templates_user)) -> list[str]:
    return messaging_service.disabled_default_templates(user_id)


@app.put("/api/v1/message-templates/defaults/{key}/visibility")
def set_default_template_visibility(key: Literal["contact", "process", "visit", "details", "interest"],
                                    payload: DefaultTemplateVisibility, user_id: str = Depends(templates_user)) -> dict:
    messaging_service.set_default_template_enabled(user_id, key, payload.enabled)
    return {"ok": True}


@app.put("/api/v1/message-templates/defaults/{key}")
def update_default_template(key: Literal["contact", "process", "visit", "details", "interest"],
                            payload: MessageTemplate, user_id: str = Depends(templates_user)) -> dict:
    return messaging_service.save_default_template(user_id, key, payload.title, payload.body)


@app.put("/api/v1/message-templates/{template_id}")
def update_message_template(template_id: UUID, payload: MessageTemplate,
                            user_id: str = Depends(templates_user)) -> dict:
    result = messaging_service.seller_templates(user_id, "update", str(template_id), payload.title, payload.body)
    if result is None:
        raise HTTPException(status_code=404, detail="Modelo non atopado")
    return result


@app.put("/api/v1/message-templates/{template_id}/visibility")
def set_personal_template_visibility(template_id: UUID, payload: DefaultTemplateVisibility,
                                     user_id: str = Depends(templates_user)) -> dict:
    result = messaging_service.set_personal_template_enabled(user_id, str(template_id), payload.enabled)
    if result is None:
        raise HTTPException(status_code=404, detail="Modelo non atopado")
    return result


@app.delete("/api/v1/message-templates/{template_id}")
def delete_message_template(template_id: UUID, user_id: str = Depends(templates_user)) -> dict:
    result = messaging_service.seller_templates(user_id, "delete", str(template_id))
    if result is None:
        raise HTTPException(status_code=404, detail="Modelo non atopado")
    return result


def admin_user(claims: dict = Depends(get_current_user)) -> dict:
    try:
        user_id = str(UUID(claims["sub"]))
    except (ValueError, TypeError):
        raise HTTPException(status_code=403, detail="Acceso restrinxido a administración")
    if not listing_service.has_role(user_id, "admin"):
        raise HTTPException(status_code=403, detail="Acceso restrinxido a administración")
    return claims


@app.get("/api/v1/admin/advertiser-subscriptions")
def admin_advertiser_subscriptions(_claims: dict = Depends(admin_user)) -> list[dict]:
    return listing_service.advertiser_subscriptions()


@app.put("/api/v1/admin/advertiser-subscriptions/{user_id}")
def admin_change_subscription(user_id: UUID, payload: SubscriptionChange,
                              _claims: dict = Depends(admin_user)) -> dict:
    if not listing_service.set_advertiser_subscription(str(user_id), payload.plan, payload.extra_agents, payload.extra_mega_promotions):
        raise HTTPException(status_code=404, detail="Anunciante non atopado")
    return {"ok": True}


def owner_user(claims: dict = Depends(get_current_user)) -> dict:
    try:
        user_id = str(UUID(claims["sub"]))
    except (ValueError, TypeError):
        raise HTTPException(status_code=403, detail="Acceso restrinxido a anunciantes")
    if not listing_service.has_role(user_id, "owner"):
        raise HTTPException(status_code=403, detail="Acceso restrinxido a anunciantes")
    return claims


@app.get("/api/v1/owner/subscription")
def owner_subscription(claims: dict = Depends(owner_user)) -> dict:
    result = listing_service.advertiser_subscription(str(UUID(claims["sub"])))
    if result is None:
        raise HTTPException(status_code=404, detail="Anunciante non atopado")
    return result


def supabase_auth_request(method: str, path: str, payload: dict, token: str | None = None) -> dict:
    if not settings.supabase_url or not settings.supabase_service_role_key:
        raise HTTPException(status_code=503, detail="A autenticación non está configurada")
    key = settings.supabase_service_role_key.get_secret_value()
    try:
        response = httpx.request(
            method, f"{settings.supabase_url.rstrip('/')}/auth/v1/{path}",
            headers={"apikey": key, "Authorization": f"Bearer {token or key}"},
            json=payload, timeout=15,
        )
        if response.status_code == 429:
            raise HTTPException(status_code=429, detail="Demasiados intentos; agarda antes de intentalo de novo")
        if response.status_code >= 400:
            raise HTTPException(status_code=400, detail="Non foi posible completar a operación de acceso")
        return response.json()
    except httpx.RequestError as error:
        raise HTTPException(status_code=503, detail="Non foi posible conectar coa autenticación") from error


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "environment": settings.app_env}

@app.get("/api/v1/exchange-rates")
def exchange_rates() -> dict:
    from xml.etree.ElementTree import ParseError

    try:
        return get_exchange_rates()
    except (httpx.HTTPError, ValueError, KeyError, StopIteration, ParseError):
        raise HTTPException(status_code=503, detail="Tipos de cambio non dispoñibles")


@app.get("/api/v1/auth/me", response_model=CurrentUser)
def current_user(claims: dict = Depends(get_current_user)) -> CurrentUser:
    try:
        user_id = str(UUID(claims["sub"]))
    except (ValueError, TypeError):
        user_id = None
    can_manage_homes = listing_service.has_role(user_id, "owner") if user_id else False
    return CurrentUser(
        id=claims["sub"],
        email=claims.get("email"),
        role=claims.get("role") or claims.get("user_metadata", {}).get("role"),
        name=listing_service.user_name(user_id) if user_id else None,
        can_manage_homes=can_manage_homes,
        can_manage_templates=bool(user_id and (can_manage_homes or listing_service.has_seller_conversation(user_id))),
        can_favorite=bool(user_id and listing_service.can_favorite(user_id)),
        can_admin=bool(user_id and listing_service.has_role(user_id, "admin")),
    )


@app.get("/api/v1/admin/me", response_model=CurrentUser)
def current_admin(claims: dict = Depends(admin_user)) -> CurrentUser:
    return current_user(claims)


@app.get("/api/v1/auth/profile", response_model=Profile)
def get_profile(user_id: str = Depends(messaging_user)) -> Profile:
    profile = listing_service.profile(user_id)
    if profile is None:
        raise HTTPException(status_code=404, detail="Perfil non atopado")
    return profile


@app.put("/api/v1/auth/profile", response_model=Profile)
def update_profile(payload: ProfileUpdate, user_id: str = Depends(messaging_user)) -> Profile:
    if payload.instagram_username and not listing_service.has_role(user_id, "owner"):
        raise HTTPException(status_code=403, detail="Instagram só está dispoñible para anunciantes")
    try:
        updated = listing_service.update_profile(user_id, payload)
    except ValueError as error:
        raise HTTPException(status_code=409, detail="O nome de usuario xa está en uso") from error
    if not updated:
        raise HTTPException(status_code=404, detail="Perfil non atopado")
    return get_profile(user_id)


@app.post("/api/v1/auth/login")
def password_login(payload: PasswordLogin) -> dict:
    identifier = payload.email.strip()
    email = identifier if "@" in identifier else listing_service.email_for_username(identifier)
    result = supabase_auth_request("POST", "token?grant_type=password", {
        "email": email or "unknown-login@invalid.invalid", "password": payload.password,
    })
    if not email:
        raise HTTPException(status_code=400, detail="Non foi posible completar a operación de acceso")
    return {"access_token": result["access_token"]}


@app.post("/api/v1/auth/register")
def register_user(payload: UserRegistration) -> dict:
    from urllib.parse import quote

    redirect = quote(f"{settings.frontend_url.rstrip('/')}/login", safe="")
    result = supabase_auth_request("POST", f"signup?redirect_to={redirect}", {
        "email": payload.email,
        "password": payload.password,
        "data": {
            "name": payload.name,
            "surname": payload.surname,
            "username": payload.username,
            "phone_number": payload.phone_number or None,
            "account_type": payload.account_type,
            "instagram_username": payload.instagram_username,
        },
    })
    return {"confirmation_required": not bool(result.get("access_token"))}


@app.post("/api/v1/auth/recover")
def password_recovery(payload: PasswordRecovery) -> dict:
    from urllib.parse import quote

    redirect = quote(f"{settings.frontend_url.rstrip('/')}/recover", safe="")
    supabase_auth_request("POST", f"recover?redirect_to={redirect}", payload.model_dump())
    return {"ok": True}


@app.put("/api/v1/auth/password")
def password_update(
    payload: PasswordUpdate,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> dict:
    if credentials is None:
        raise HTTPException(status_code=401, detail="Falta o token de acceso")
    supabase_auth_request("PUT", "user", payload.model_dump(), credentials.credentials)
    return {"ok": True}


@app.get("/api/v1/listings", response_model=list[Listing])
def list_listings() -> list[Listing]:
    try:
        return listing_service.list(instagram_service._media_storage)
    except (MediaStorageError, InstagramImportConfigurationError) as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@app.get("/api/v1/listings/{listing_id}", response_model=Listing)
def get_listing(listing_id: UUID, credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme)) -> Listing:
    viewer_id = None
    if credentials:
        claims = get_current_user(credentials)
        try:
            viewer_id = str(UUID(claims["sub"]))
        except (ValueError, TypeError):
            raise HTTPException(status_code=401, detail="Usuario non válido")
    try:
        results = listing_service.list(instagram_service._media_storage, listing_id=str(listing_id), viewer_id=viewer_id)
    except (MediaStorageError, InstagramImportConfigurationError) as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    if not results:
        raise HTTPException(status_code=404, detail="Vivenda non atopada")
    return results[0]


@app.get("/api/v1/admin/imports", response_model=list[ImportedDraft])
def list_admin_imports(
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=5, ge=1, le=50),
    status: Literal["pending_review", "rejected"] = "pending_review",
    claims: dict = Depends(admin_user),
) -> list[ImportedDraft]:
    try:
        return instagram_service.list_pending_imports(user_id=None, limit=limit, offset=offset, status=status)
    except (InstagramImportConfigurationError, MediaStorageError) as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@app.get("/api/v1/owner/listings", response_model=list[Listing])
def owner_listings(claims: dict = Depends(owner_user)) -> list[Listing]:
    try:
        return listing_service.list(instagram_service._media_storage, owner_id=str(UUID(claims["sub"])), status=None)
    except (MediaStorageError, InstagramImportConfigurationError) as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@app.post("/api/v1/owner/listings", response_model=Listing, status_code=201)
async def register_owner_listing(
    payload: str = Form(...),
    photos: list[UploadFile] = File(default=[]),
    instagram_source: str | None = Form(default=None),
    claims: dict = Depends(owner_user),
) -> Listing:
    try:
        values = ListingCreate.model_validate_json(payload)
    except ValidationError as error:
        raise HTTPException(status_code=422, detail="Datos da vivenda non válidos") from error
    imported = None
    if instagram_source is not None:
        try:
            source = InstagramPostLink.model_validate_json(instagram_source)
        except ValidationError as error:
            raise HTTPException(status_code=422, detail="Enlace ou usuario de Instagram non válido") from error
        imported = await run_in_threadpool(preview_owner_instagram, source)
    if len(photos) > 10:
        raise HTTPException(status_code=422, detail="Máximo de 10 fotografías")
    checked = []
    total_bytes = 0
    formats = {"JPEG": ("image/jpeg", "jpg"), "PNG": ("image/png", "png"), "WEBP": ("image/webp", "webp")}
    for photo in photos:
        data = await photo.read(MAX_IMAGE_BYTES + 1)
        if not data or len(data) > MAX_IMAGE_BYTES:
            raise HTTPException(status_code=422, detail="Cada foto debe ter entre 1 byte e 15 MB")
        total_bytes += len(data)
        if total_bytes > 50 * 1024 * 1024:
            raise HTTPException(status_code=422, detail="As fotos non poden superar 50 MB en total")
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("error", Image.DecompressionBombWarning)
                with Image.open(BytesIO(data)) as image:
                    image.verify()
                    image_format = image.format
        except (UnidentifiedImageError, OSError, Image.DecompressionBombError, Image.DecompressionBombWarning) as error:
            raise HTTPException(status_code=422, detail="Imaxe non válida") from error
        if image_format not in formats:
            raise HTTPException(status_code=422, detail="Só se admiten fotos JPEG, PNG ou WebP")
        checked.append((data, *formats[image_format]))
    storage = instagram_service._media_storage
    if (checked or (imported and imported.images)) and storage is None:
        raise HTTPException(status_code=503, detail="O almacenamento de imaxes non está configurado")
    user_id = str(UUID(claims["sub"]))
    batch = str(uuid4())
    paths = []
    try:
        if imported:
            for image in imported.images:
                path = f"{user_id}/owner/{batch}/{len(paths):03d}"
                paths.append(path)
                await run_in_threadpool(storage.store_image, str(image.url), path)
        for data, content_type, extension in checked:
            path = f"{user_id}/owner/{batch}/{len(paths):03d}.{extension}"
            paths.append(path)
            await run_in_threadpool(storage.upload_image, data, content_type, path)
        return listing_service.create(values, user_id, published=True, images=paths)
    except Exception as error:
        if paths:
            storage.delete_images(paths)
        if isinstance(error, MediaStorageError):
            raise HTTPException(status_code=503, detail=str(error)) from error
        raise


@app.post("/api/v1/owner/instagram-preview", response_model=ImportedDraft)
def preview_owner_instagram(source: InstagramPostLink, claims: dict = Depends(owner_user)) -> ImportedDraft:
    try:
        return instagram_service.preview_post_link(source)
    except InstagramPostNotFound as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except InstagramImportConfigurationError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except InstagramGraphAPIError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error


@app.get("/api/v1/owner/rejected", response_model=list[ImportedDraft])
def owner_rejected(claims: dict = Depends(owner_user)) -> list[ImportedDraft]:
    try:
        return instagram_service.list_pending_imports(
            user_id=None, source_owner_id=str(UUID(claims["sub"])), status="rejected",
        )
    except (MediaStorageError, InstagramImportConfigurationError) as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@app.put("/api/v1/owner/listings/{listing_id}")
def edit_owner_listing(listing_id: UUID, payload: ListingCreate, claims: dict = Depends(owner_user)) -> dict:
    if not listing_service.edit_owned(str(listing_id), str(UUID(claims["sub"])), payload):
        raise HTTPException(status_code=404, detail="Vivenda non atopada")
    return {"ok": True}


@app.post("/api/v1/owner/listings/{listing_id}/{action}")
def owner_listing_action(listing_id: UUID, action: Literal["archive", "restore", "sold"],
                         claims: dict = Depends(owner_user)) -> dict:
    expected, target = {"archive": ("published", "archived"), "restore": ("archived", "published"),
                        "sold": ("published", "sold")}[action]
    if not listing_service.change_status(str(listing_id), expected, target, str(UUID(claims["sub"]))):
        raise HTTPException(status_code=404, detail="Vivenda non atopada ou estado incorrecto")
    return {"ok": True}


@app.delete("/api/v1/owner/listings/{listing_id}")
def delete_owner_listing(listing_id: UUID, claims: dict = Depends(owner_user)) -> dict:
    try:
        deleted = listing_service.delete_owned(str(listing_id), str(UUID(claims["sub"])), instagram_service._media_storage)
    except (MediaStorageError, InstagramImportConfigurationError) as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    if not deleted:
        raise HTTPException(status_code=404, detail="Vivenda non atopada")
    return {"ok": True}


@app.get("/api/v1/admin/archived", response_model=list[Listing])
def admin_archived(claims: dict = Depends(admin_user)) -> list[Listing]:
    try:
        return listing_service.list(instagram_service._media_storage, status="archived")
    except (MediaStorageError, InstagramImportConfigurationError) as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@app.post("/api/v1/admin/archived/{listing_id}/restore")
def admin_restore_listing(listing_id: UUID, claims: dict = Depends(admin_user)) -> dict:
    if not listing_service.change_status(str(listing_id), "archived", "published"):
        raise HTTPException(status_code=404, detail="Vivenda non atopada ou estado incorrecto")
    return {"ok": True}


@app.get("/api/v1/admin/imports/counts")
def count_admin_imports(claims: dict = Depends(admin_user)) -> dict[str, int]:
    try:
        counts = instagram_service.count_review_imports()
        counts["rejected"] += listing_service.archived_count()
        return counts
    except InstagramImportConfigurationError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@app.post("/api/v1/admin/imports/{import_id}/approve", response_model=Listing)
def approve_import(
    import_id: UUID,
    payload: ListingCreate,
    claims: dict = Depends(admin_user),
) -> Listing:
    result = listing_service.approve_import(str(import_id), payload, claims["sub"])
    if result is None:
        raise HTTPException(status_code=409, detail="A importación xa non está pendente")
    return result


@app.post("/api/v1/admin/imports/{import_id}/{action}")
def update_import_review(
    import_id: UUID,
    action: Literal["defer", "reject", "restore"],
    claims: dict = Depends(admin_user),
) -> dict:
    if not listing_service.update_import_review(str(import_id), action):
        raise HTTPException(status_code=409, detail="A importación xa non está no estado esperado")
    return {"ok": True}


@app.post("/api/v1/listings", response_model=Listing, status_code=201)
def create_listing(
    payload: ListingCreate,
    claims: dict = Depends(require_roles("authenticated", "owner", "admin")),
) -> Listing:
    return listing_service.create(payload, owner_id=claims["sub"])


@app.post("/api/v1/imports/instagram", response_model=InstagramImportResponse)
def import_instagram_posts(
    payload: InstagramImportRequest,
    claims: dict = Depends(admin_user),
) -> InstagramImportResponse:
    try:
        account_id, drafts = instagram_service.import_posts(payload, user_id=claims["sub"])
    except InstagramImportConfigurationError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except InstagramGraphAPIError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error
    return InstagramImportResponse(
        account_id=account_id,
        dry_run=payload.dry_run,
        drafts=drafts,
        message=(
            "Previsualización creada; non se gardou ningún borrador."
            if payload.dry_run
            else "Publicacións gardadas como borradores para revisión manual."
        ),
    )


@app.get("/api/v1/imports/instagram", response_model=list[ImportedDraft])
def list_instagram_imports(
    account_id: str | None = None,
    claims: dict = Depends(require_roles("authenticated", "owner", "admin")),
) -> list[ImportedDraft]:
    try:
        return instagram_service.list_pending_imports(
            user_id=claims["sub"],
            account_id=account_id,
        )
    except InstagramImportConfigurationError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except InstagramGraphAPIError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error
    except MediaStorageError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error
