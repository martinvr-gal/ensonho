from datetime import datetime, timedelta, timezone
import os

import httpx
import pytest
from pydantic import ValidationError

os.environ["DATABASE_URL"] = "sqlite:///./data/test.db"
os.environ["SUPABASE_DB_PASSWORD"] = ""

from app import exchange_rates, main
from app.schemas import ListingCreate


def test_ecb_rates_are_validated_and_checked_on_every_request(monkeypatch):
    day = datetime.now(timezone.utc).date().isoformat()
    xml = f"""<Envelope><Cube><Cube time="{day}">
        <Cube currency="USD" rate="1.1"/><Cube currency="JPY" rate="160"/>
    </Cube></Cube></Envelope>"""
    calls = []

    def get(url, **kwargs):
        calls.append(url)
        return httpx.Response(200, content=xml, request=httpx.Request("GET", url))

    monkeypatch.setattr(exchange_rates.httpx, "get", get)
    result = exchange_rates.get_exchange_rates()
    assert result["date"] == day
    assert result["base"] == "EUR"
    assert result["rates"] == {"EUR": 1.0, "USD": 1.1, "JPY": 160.0}
    assert datetime.fromisoformat(result["checked_at"]).tzinfo is not None
    exchange_rates.get_exchange_rates()
    assert calls == [exchange_rates.ECB_URL, exchange_rates.ECB_URL]


def test_ecb_unavailable_or_outdated_never_returns_fabricated_rates(monkeypatch):
    day = (datetime.now(timezone.utc).date() - timedelta(days=8)).isoformat()
    xml = f'<Envelope><Cube time="{day}"><Cube currency="USD" rate="1.1"/><Cube currency="JPY" rate="160"/></Cube></Envelope>'
    monkeypatch.setattr(exchange_rates.httpx, "get", lambda url, **kwargs: httpx.Response(
        200, content=xml, request=httpx.Request("GET", url),
    ))
    with pytest.raises(ValueError):
        exchange_rates.get_exchange_rates()
    with pytest.raises(main.HTTPException) as error:
        main.exchange_rates()
    assert error.value.status_code == 503


@pytest.mark.parametrize("price", [
    {"sale_price_amount": "120", "sale_price_currency": None},
    {"sale_price_amount": None, "sale_price_currency": "USD"},
    {"sale_price_amount": "1.50", "sale_price_currency": "JPY"},
    {"sale_price_amount": "100", "sale_price_currency": "USD", "sale_price_jpy": 100},
    {"monthly_rent_amount": "100", "monthly_rent_currency": "EUR"},
])
def test_invalid_original_prices_are_rejected(price):
    with pytest.raises(ValidationError):
        ListingCreate(title="Test listing", mode="sale", **price)
