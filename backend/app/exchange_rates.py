from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from xml.etree import ElementTree

import httpx

ECB_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml"


def is_price_drop_for_alert(
    previous: Decimal,
    previous_currency: str,
    current: Decimal,
    current_currency: str,
    rates: dict[str, float] | None,
) -> bool | None:
    if previous_currency == current_currency:
        return current < previous
    if rates is None or previous_currency not in rates or current_currency not in rates:
        return None
    previous_rate = Decimal(str(rates[previous_currency]))
    current_rate = Decimal(str(rates[current_currency]))
    if previous_rate <= 0 or current_rate <= 0:
        return None
    return current * previous_rate * 100 < previous * current_rate * 95


def get_exchange_rates() -> dict:
    response = httpx.get(ECB_URL, timeout=10, follow_redirects=False)
    response.raise_for_status()
    root = ElementTree.fromstring(response.content)
    day = next(node for node in root.iter() if "time" in node.attrib)
    published = date.fromisoformat(day.attrib["time"])
    checked_at = datetime.now(timezone.utc)
    if not checked_at.date() - timedelta(days=7) <= published <= checked_at.date():
        raise ValueError("ECB rates are out of date")
    rates = {"EUR": 1.0}
    for node in day:
        if node.get("currency") in {"USD", "JPY"}:
            rates[node.get("currency")] = float(node.attrib["rate"])
    if set(rates) != {"EUR", "USD", "JPY"} or not all(0 < value < 10000 for value in rates.values()):
        raise ValueError("ECB rates are incomplete or invalid")
    return {"date": published.isoformat(), "checked_at": checked_at.isoformat(), "base": "EUR", "rates": rates}
