import re
from datetime import datetime
from decimal import Decimal
from enum import StrEnum
from typing import Literal
from urllib.parse import urlsplit
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, field_validator, model_validator


class ListingMode(StrEnum):
    SALE = "sale"
    RENT = "rent"
    BOTH = "both"

Currency = Literal["JPY", "USD", "EUR"]


class ListingCreate(BaseModel):
    title: str = Field(min_length=3, max_length=160)
    description: str = Field(default="", max_length=5000)
    mode: ListingMode
    prefecture: str | None = Field(default=None, max_length=80)
    city: str | None = Field(default=None, max_length=120)
    location: str | None = Field(default=None, max_length=500)
    house_type_id: int | None = Field(default=None, gt=0)
    sale_price_jpy: int | None = Field(default=None, gt=0)
    monthly_rent_jpy: int | None = Field(default=None, gt=0)
    sale_price_amount: Decimal | None = Field(default=None, gt=0, max_digits=18, decimal_places=2)
    sale_price_currency: Currency | None = None
    monthly_rent_amount: Decimal | None = Field(default=None, gt=0, max_digits=18, decimal_places=2)
    monthly_rent_currency: Currency | None = None
    construction_year: int | None = Field(default=None, ge=1800, le=2100)
    garage: bool = False
    building_size_m2: float | None = Field(default=None, gt=0)
    bedrooms: int | None = Field(default=None, ge=0, le=50)
    land_size_m2: float | None = Field(default=None, gt=0)
    availability_months: int | None = Field(default=None, ge=0)
    storage_size_m2: float | None = Field(default=None, gt=0)

    @model_validator(mode="after")
    def validate_prices(self):
        for prefix, legacy in (("sale_price", "sale_price_jpy"), ("monthly_rent", "monthly_rent_jpy")):
            amount_name, currency_name = f"{prefix}_amount", f"{prefix}_currency"
            amount, currency, yen = getattr(self, amount_name), getattr(self, currency_name), getattr(self, legacy)
            if amount is None and currency is None and yen is not None:
                amount, currency = Decimal(yen), "JPY"
            if (amount is None) != (currency is None):
                raise ValueError("Amount and currency must be supplied together")
            if amount is not None and currency == "JPY" and amount != amount.to_integral_value():
                raise ValueError("JPY amounts must be whole yen")
            expected_yen = int(amount) if amount is not None and currency == "JPY" else None
            if yen is not None and yen != expected_yen:
                raise ValueError("Conflicting original and yen prices")
            setattr(self, amount_name, amount)
            setattr(self, currency_name, currency)
            setattr(self, legacy, expected_yen)
        if self.mode == ListingMode.RENT and self.sale_price_amount is not None:
            raise ValueError("A sale price is not valid for a rental")
        if self.mode == ListingMode.SALE and self.monthly_rent_amount is not None:
            raise ValueError("A rental price is not valid for a sale")
        return self


class Listing(ListingCreate):
    id: str
    owner_id: str
    seller_name: str | None = None
    status: str = "draft"
    offer_type_id: int
    published_at: datetime | None = None
    sold_at: datetime | None = None
    created_at: datetime
    original_sale_price_amount: Decimal | None = None
    original_sale_price_currency: Currency | None = None
    original_monthly_rent_amount: Decimal | None = None
    original_monthly_rent_currency: Currency | None = None
    images: list["ImportedImage"] = Field(default_factory=list)


class MessageCreate(BaseModel):
    body: str = Field(min_length=1, max_length=5000)

    @field_validator("body", mode="before")
    @classmethod
    def trim_body(cls, value):
        return value.strip() if isinstance(value, str) else value


class ConversationStart(MessageCreate):
    listing_id: UUID


class MarkMessagesRead(BaseModel):
    message_ids: list[UUID] = Field(max_length=1000)


class ConversationStatusChange(BaseModel):
    status: Literal["inquiry", "formal_interest", "negotiation", "closed", "sale_failed"]


class MessageTemplate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=1, max_length=100)
    body: str = Field(min_length=1, max_length=5000)

    @field_validator("title", "body", mode="before")
    @classmethod
    def trim_fields(cls, value):
        return value.strip() if isinstance(value, str) else value


class DefaultTemplateVisibility(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: bool


class SubscriptionChange(BaseModel):
    plan: Literal["free", "benzaiten", "daikokuten"]
    extra_agents: int = Field(default=0, ge=0, le=2147483647)
    extra_mega_promotions: int = Field(default=0, ge=0, le=2147483647)

    @model_validator(mode="after")
    def valid_extras(self):
        if self.plan == "free" and (self.extra_agents or self.extra_mega_promotions):
            raise ValueError("O plan gratuíto non admite suplementos")
        if self.plan == "benzaiten" and self.extra_agents > 5:
            raise ValueError("Benzaiten admite ata 8 axentes en total")
        return self


class PasswordLogin(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=1, max_length=1024)


class UserRegistration(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    surname: str = Field(min_length=1, max_length=120)
    username: str = Field(min_length=3, max_length=30)
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=8, max_length=1024)
    phone_number: str | None = Field(default=None, max_length=40)
    account_type: Literal["client", "owner"]
    instagram_username: str | None = None

    @field_validator("name", "surname", "email", "phone_number", mode="before")
    @classmethod
    def trim_fields(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator("instagram_username")
    @classmethod
    def validate_instagram(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip().removeprefix("@").lower()
        if not re.fullmatch(r"[a-z0-9._]{1,30}", value):
            raise ValueError("O usuario de Instagram non ten un formato válido")
        return value

    @field_validator("username", mode="before")
    @classmethod
    def validate_username(cls, value):
        if not isinstance(value, str):
            raise ValueError("Invalid username")
        value = value.strip().lower()
        if not re.fullmatch(r"[a-z0-9._-]{3,30}", value):
            raise ValueError("Invalid username")
        return value

    @model_validator(mode="after")
    def validate_account(self):
        if self.account_type != "owner" and self.instagram_username:
            raise ValueError("A conta de Instagram só se solicita a anunciantes")
        return self


class ProfileUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=120)
    surname: str = Field(max_length=120)
    username: str | None = None
    phone_number: str | None = Field(default=None, max_length=40)
    instagram_username: str | None = None

    @field_validator("name", "surname", "phone_number", mode="before")
    @classmethod
    def trim_fields(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator("username", mode="before")
    @classmethod
    def validate_username(cls, value):
        if value is None or (isinstance(value, str) and not value.strip()):
            return None
        return UserRegistration.validate_username(value)

    @field_validator("instagram_username", mode="before")
    @classmethod
    def validate_instagram(cls, value):
        if value is None or (isinstance(value, str) and not value.strip()):
            return None
        return UserRegistration.validate_instagram(value)


class Profile(BaseModel):
    name: str
    surname: str
    username: str | None
    email: str
    phone_number: str | None
    instagram_username: str | None
    can_manage_homes: bool


class PasswordRecovery(BaseModel):
    email: str = Field(min_length=3, max_length=320)


class PasswordUpdate(BaseModel):
    password: str = Field(min_length=8, max_length=1024)


class InstagramImportRequest(BaseModel):
    account_id: str | None = Field(
        default=None,
        min_length=1,
        description="Instagram professional account ID; inferred when one account is shared",
    )
    usernames: list[str] = Field(default_factory=list, max_length=5)
    post_ids: list[str] = Field(default_factory=list, max_length=50)
    limit: int = Field(default=10, ge=1, le=50)
    dry_run: bool = True

    @field_validator("usernames")
    @classmethod
    def normalize_usernames(cls, usernames: list[str]) -> list[str]:
        normalized = [username.strip().removeprefix("@").lower() for username in usernames]
        if any(not re.fullmatch(r"[a-z0-9._]{1,30}", username) for username in normalized):
            raise ValueError("Os usernames de Instagram non teñen un formato válido")
        if len(set(normalized)) != len(normalized):
            raise ValueError("Non repitas usernames na mesma importación")
        return normalized

    @model_validator(mode="after")
    def validate_source_mode(self):
        if self.usernames and self.post_ids:
            raise ValueError("Indica usernames ou post_ids, pero non ambos á vez")
        return self


class InstagramPostLink(BaseModel):
    username: str = Field(min_length=1, max_length=31)
    url: str = Field(min_length=1, max_length=500)

    @field_validator("username")
    @classmethod
    def valid_username(cls, value: str) -> str:
        value = value.strip().removeprefix("@").lower()
        if not re.fullmatch(r"[a-z0-9._]{1,30}", value):
            raise ValueError("Usuario de Instagram non válido")
        return value

    @field_validator("url")
    @classmethod
    def valid_post_url(cls, value: str) -> str:
        try:
            parts = urlsplit(value.strip())
            valid_host = parts.hostname and parts.hostname.lower() in {"instagram.com", "www.instagram.com"}
            if (parts.scheme != "https" or not valid_host or parts.username or parts.password or parts.port
                    or not re.fullmatch(r"/(?:p|reel|tv)/[A-Za-z0-9_-]+/?", parts.path)):
                raise ValueError("Enlace de publicación de Instagram non válido")
        except ValueError as error:
            raise ValueError("Enlace de publicación de Instagram non válido") from error
        return parts.path.strip("/").split("/")[1]


class ImportedImage(BaseModel):
    position: int
    media_type: str
    url: HttpUrl


class CandidateSuggestions(BaseModel):
    mode: ListingMode | None = None
    price_jpy: int | None = None
    original_price: str | None = None
    sale_price_jpy: int | None = None
    monthly_rent_jpy: int | None = None
    price_amount: Decimal | None = None
    price_currency: Currency | None = None
    sale_price_amount: Decimal | None = None
    sale_price_currency: Currency | None = None
    monthly_rent_amount: Decimal | None = None
    monthly_rent_currency: Currency | None = None
    prefecture: str | None = None
    city: str | None = None
    location: str | None = None
    construction_year: int | None = None
    building_size_m2: float | None = None
    bedrooms: int | None = None
    land_size_m2: float | None = None
    property_kind: str | None = None
    description: str = ""


class ImportedDraft(BaseModel):
    import_id: str | None = None
    account_id: str
    account_username: str | None = None
    source_post_id: str
    status: str
    title: str
    caption: str = ""
    media_type: str | None = None
    source_url: HttpUrl | None = None
    media_url: HttpUrl | None = None
    images: list[ImportedImage] = Field(default_factory=list)
    suggested: CandidateSuggestions = Field(default_factory=CandidateSuggestions)


class InstagramImportResponse(BaseModel):
    account_id: str
    dry_run: bool
    drafts: list[ImportedDraft]
    message: str


class CurrentUser(BaseModel):
    id: str
    email: str | None = None
    role: str | None = None
    name: str | None = None
    can_manage_homes: bool = False
    can_manage_templates: bool = False
    can_favorite: bool = False
    can_admin: bool = False
