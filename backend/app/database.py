from pathlib import Path

from sqlalchemy import create_engine, inspect, text
from sqlalchemy.engine import URL
from sqlalchemy.orm import DeclarativeBase, sessionmaker


class Base(DeclarativeBase):
    pass


def build_engine(database_url: str | URL):
    is_sqlite = (
        database_url.startswith("sqlite")
        if isinstance(database_url, str)
        else database_url.drivername.startswith("sqlite")
    )
    connect_args = {"check_same_thread": False} if is_sqlite else {}
    return create_engine(database_url, connect_args=connect_args, pool_pre_ping=True)


def ensure_sqlite_directory(database_url: str | URL) -> None:
    if not isinstance(database_url, str):
        return
    if not database_url.startswith("sqlite:///") or database_url == "sqlite:///:memory:":
        return
    database_path = Path(database_url.removeprefix("sqlite:///"))
    database_path.parent.mkdir(parents=True, exist_ok=True)


def build_session_factory(database_url: str | URL):
    ensure_sqlite_directory(database_url)
    engine = build_engine(database_url)
    return engine, sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def migrate_sqlite_compatibility(engine) -> None:
    if engine.dialect.name != "sqlite":
        return
    if "user_profiles" in inspect(engine).get_table_names():
        profile_columns = {column["name"] for column in inspect(engine).get_columns("user_profiles")}
        if "instagram_username" not in profile_columns:
            with engine.begin() as connection:
                connection.execute(text("alter table user_profiles add column instagram_username varchar(30)"))
        if "username" not in profile_columns:
            with engine.begin() as connection:
                connection.execute(text("alter table user_profiles add column username varchar(30)"))
        with engine.begin() as connection:
            connection.execute(text("create unique index if not exists user_profiles_username_lower_idx on user_profiles (lower(username))"))
        if "subscription_plan" not in profile_columns:
            with engine.begin() as connection:
                connection.execute(text("alter table user_profiles add column subscription_plan varchar(20) not null default 'free'"))
                if {"message_templates", "user_roles", "roles"}.issubset(inspect(engine).get_table_names()):
                    connection.execute(text(
                        "delete from message_templates where owner_id in "
                        "(select ur.user_id from user_roles ur join roles r on r.id = ur.role_id where r.name = 'owner')"
                    ))
        with engine.begin() as connection:
            for name in ("extra_agents", "extra_mega_promotions"):
                if name not in profile_columns:
                    connection.execute(text(f"alter table user_profiles add column {name} integer not null default 0"))
    if "listing_imports" in inspect(engine).get_table_names():
        import_columns = {column["name"] for column in inspect(engine).get_columns("listing_imports")}
        if "review_deferred_at" not in import_columns:
            with engine.begin() as connection:
                connection.execute(text("alter table listing_imports add column review_deferred_at datetime"))
        if "source_owner_id" not in import_columns:
            with engine.begin() as connection:
                connection.execute(text("alter table listing_imports add column source_owner_id varchar(36) references user_profiles(id)"))
    if "conversations" in inspect(engine).get_table_names():
        with engine.begin() as connection:
            connection.execute(text(
                "update conversations set status = 'inquiry' where status in ('visit', 'not_interested')"
            ))
    if "message_templates" in inspect(engine).get_table_names():
        columns = {column["name"] for column in inspect(engine).get_columns("message_templates")}
        with engine.begin() as connection:
            if "default_key" not in columns:
                connection.execute(text("alter table message_templates add column default_key varchar(20)"))
            if "enabled" not in columns:
                connection.execute(text("alter table message_templates add column enabled boolean not null default true"))
            connection.execute(text("create unique index if not exists uq_message_template_default_idx on message_templates (owner_id, default_key)"))
    if "listings" not in inspect(engine).get_table_names():
        return

    columns = {column["name"] for column in inspect(engine).get_columns("listings")}
    new_columns = {
        "owner_id": "varchar(120) not null default 'legacy'",
        "location": "text",
        "offer_type_id": "integer",
        "house_type_id": "integer",
        "published_at": "datetime",
        "sold_at": "datetime",
        "construction_year": "integer",
        "garage": "boolean not null default 0",
        "building_size_m2": "float",
        "bedrooms": "integer",
        "land_size_m2": "float",
        "availability_months": "integer",
        "storage_size_m2": "float",
        "updated_at": "datetime",
        "sale_price_amount": "numeric(18, 2)",
        "sale_price_currency": "varchar(3)",
        "monthly_rent_amount": "numeric(18, 2)",
        "monthly_rent_currency": "varchar(3)",
        "original_sale_price_amount": "numeric(18, 2)",
        "original_sale_price_currency": "varchar(3)",
        "original_monthly_rent_amount": "numeric(18, 2)",
        "original_monthly_rent_currency": "varchar(3)",
    }

    with engine.begin() as connection:
        for name, column_type in new_columns.items():
            if name not in columns:
                connection.execute(text(f"alter table listings add column {name} {column_type}"))

        connection.execute(text("update listings set sale_price_amount = sale_price_jpy, sale_price_currency = 'JPY' where sale_price_amount is null and sale_price_jpy is not null"))
        connection.execute(text("update listings set monthly_rent_amount = monthly_rent_jpy, monthly_rent_currency = 'JPY' where monthly_rent_amount is null and monthly_rent_jpy is not null"))
        if "original_sale_price_amount" not in columns:
            connection.execute(text("update listings set original_sale_price_amount = sale_price_amount, original_sale_price_currency = sale_price_currency, original_monthly_rent_amount = monthly_rent_amount, original_monthly_rent_currency = monthly_rent_currency where status in ('published', 'archived')"))
        connection.execute(
            text("insert or ignore into offer_types (name) values ('sale'), ('rent'), ('both')")
        )
        connection.execute(
            text("insert or ignore into house_types (name) values ('Unclassified')")
        )
        connection.execute(
            text(
                "update listings set offer_type_id = "
                "(select id from offer_types where offer_types.name = listings.mode) "
                "where offer_type_id is null"
            )
        )
        connection.execute(
            text(
                "update listings set house_type_id = "
                "(select id from house_types where name = 'Unclassified') "
                "where house_type_id is null"
            )
        )
