import re
import unicodedata
from decimal import Decimal

from .schemas import CandidateSuggestions, ListingMode

PREFECTURES = (
    "Hokkaido", "Aomori", "Iwate", "Miyagi", "Akita", "Yamagata", "Fukushima",
    "Ibaraki", "Tochigi", "Gunma", "Saitama", "Chiba", "Tokyo", "Kanagawa",
    "Niigata", "Toyama", "Ishikawa", "Fukui", "Yamanashi", "Nagano", "Gifu",
    "Shizuoka", "Aichi", "Mie", "Shiga", "Kyoto", "Osaka", "Hyogo", "Nara",
    "Wakayama", "Tottori", "Shimane", "Okayama", "Hiroshima", "Yamaguchi",
    "Tokushima", "Kagawa", "Ehime", "Kochi", "Fukuoka", "Saga", "Nagasaki",
    "Kumamoto", "Oita", "Miyazaki", "Kagoshima", "Okinawa",
)
PREFECTURE_NAMES = {name.casefold(): name for name in PREFECTURES}
PREFECTURE_NAMES.update({"kioto": "Kyoto", "tokio": "Tokyo"})
PREF_PATTERN = "|".join(sorted(PREFECTURE_NAMES, key=len, reverse=True))
SALE = re.compile(r"\b(?:for[ -]?sale|sale price|se vende|en venta|en venda|precio de venta|prezo de venda|asking(?: price|\s+[¥\d]))\b|#\w*forsale\w*|売買|売却", re.I)
RENT = re.compile(r"\b(?:for[ -]?rent|en alquiler|en aluguer|monthly rent|alquiler mensual|aluguer mensual)\b|賃貸", re.I)
YEN = re.compile(r"(?:[¥￥]\s*(\d[\d,.]*)|(\d[\d,.]*)\s*(?:[¥￥円]|jpy\b|yen\b))", re.I)
MONEY = re.compile(
    r"(?<!\w)(?:(?P<prefix>US\$|\$|€|¥|USD\b|EUR\b|JPY\b)\s*(?P<before>\d[\d,.]*)(?![\w.,])"
    r"(?:\s*(?:USD|EUR|JPY|yen)\b)?|(?P<after>\d[\d,.]*)\s*(?P<suffix>USD\b|EUR\b|JPY\b|yen\b|円|€|¥))",
    re.I,
)
YEAR = re.compile(r"\b(?:year\s+built|built|construid[ao]|año de construcción|ano de construción|construction year)\b[^\d\n]{0,30}((?:18|19|20|21)\d{2})", re.I)
AREA_LABEL = re.compile(r"\b(?:building(?:\s+area)?|house\s+size|floor\s+area|living\s+area|size|superficie\s+construida|superficie\s+construída|área\s+construída)\s*[:：]", re.I)
LAND_LABEL = re.compile(r"\b(?:land(?:\s+(?:size|area))?|plot\s+(?:size|area)|lot\s+(?:size|area)|terreno|superficie\s+(?:(?:del|do)\s+)?terreno)\s*[:：]", re.I)
AREA = re.compile(r"(?<![\d.,])(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{1,3}(?:\.\d{3})+,\d+|\d+(?:[.,]\d+)?)\s*(?:m2|m²|㎡)", re.I)
BEDROOM_NUMBERS = {
    "zero": 0, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5,
    "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
    "cero": 0, "un": 1, "uno": 1, "dos": 2, "tres": 3, "cuatro": 4,
    "catro": 4, "cinco": 5, "seis": 6, "siete": 7, "sete": 7,
    "ocho": 8, "oito": 8, "nueve": 9, "nove": 9, "diez": 10, "dez": 10,
}
BEDROOM_VALUE = r"(?:\d{1,2}|" + "|".join(BEDROOM_NUMBERS) + r")"
BEDROOMS = re.compile(
    rf"(?<![\w-])({BEDROOM_VALUE})\s*[- ]\s*(?:bedrooms?|dormitorios?)\b"
    rf"|\b(?:bedrooms?|dormitorios?)\s*[:：]\s*({BEDROOM_VALUE})\b",
    re.I,
)


def _unique(values):
    values = set(values)
    return next(iter(values)) if len(values) == 1 else None


def _yen_value(match: re.Match) -> int | None:
    value = (match.group(1) or match.group(2)).rstrip(".,")
    if not re.fullmatch(r"\d+|\d{1,3}(?:[.,]\d{3})+", value):
        return None
    amount = int(value.replace(",", "").replace(".", ""))
    return amount if 0 < amount <= 9_223_372_036_854_775_807 else None


def _money_values(text: str) -> list[tuple[Decimal, str]]:
    if re.search(r"\b(?:CAD|AUD|NZD|HKD|SGD)\b|(?:CA|AU|NZ|HK|SG)\$", text, re.I):
        return []
    values = []
    for match in MONEY.finditer(text):
        symbol = (match.group("prefix") or match.group("suffix")).upper()
        currency = "JPY" if symbol in {"¥", "円", "JPY", "YEN"} else "EUR" if symbol in {"€", "EUR"} else "USD"
        number = (match.group("before") or match.group("after")).rstrip(".,")
        if re.fullmatch(r"\d{1,3}(?:[.,]\d{3})+", number):
            number = number.replace(",", "").replace(".", "")
        elif "," in number and "." in number:
            decimal = "," if number.rfind(",") > number.rfind(".") else "."
            grouping = "." if decimal == "," else ","
            number = number.replace(grouping, "").replace(decimal, ".")
        else:
            number = number.replace(",", ".")
        if not re.fullmatch(r"\d+(?:\.\d{1,2})?", number):
            continue
        amount = Decimal(number)
        if 0 < amount < Decimal("10000000000000000") and (currency != "JPY" or amount == amount.to_integral_value()):
            values.append((amount, currency))
    return values


def _area_value(match: re.Match) -> float | None:
    value = match.group(1)
    if "," in value and "." in value:
        value = value.replace(",", "") if value.rfind(".") > value.rfind(",") else value.replace(".", "").replace(",", ".")
    elif re.fullmatch(r"\d{1,3}(?:,\d{3})+", value):
        value = value.replace(",", "")
    else:
        value = value.replace(",", ".")
    area = Decimal(value)
    return float(area) if 0 < area <= 99_999_999 else None


def _address(lines: list[str], city: str | None, prefecture: str | None) -> str | None:
    for line in lines:
        if "📍" not in line:
            continue
        location = re.sub(r"^.*?📍\s*(?:location|ubicación|localización)?\s*[:：]?\s*", "", line, flags=re.I).strip()
        if 0 < len(location) <= 500 and any(name and name.casefold() in location.casefold() for name in (city, prefecture)):
            return location
    return None


def _property_kind(text: str, lines: list[str]) -> str | None:
    first_line = next((line for line in lines if line.strip()), "")
    type_lines = "\n".join(line for line in lines if re.search(r"\b(?:type|tipo)\s*[:：]", line, re.I))
    if re.search(r"\b(?:apartment|condo|flat|piso)\b|マンション", first_line + "\n" + type_lines, re.I):
        return "apartment"
    if re.search(r"(?<!\w)akiya\b", text, re.I):
        return "akiya"
    return None


def _bedrooms(lines: list[str]) -> int | None:
    values = []
    for line in lines:
        for match in BEDROOMS.finditer(line):
            prefix = line[max(0, match.start() - 24):match.start()]
            if re.search(r"\b(?:at least|more than|up to|from|entre|hasta|máis de|mas de|not)\s*$", prefix, re.I):
                continue
            if re.search(rf"\b{BEDROOM_VALUE}\s+(?:to|or|a|o)\s*$", prefix, re.I):
                continue
            number = (match.group(1) or match.group(2)).casefold()
            value = int(number) if number.isdigit() else BEDROOM_NUMBERS[number]
            if value <= 50:
                values.append(value)
    return _unique(values)


def _clean_description(caption: str, suggestions: CandidateSuggestions) -> str:
    cleaned = []
    for line in caption.splitlines():
        normalized = unicodedata.normalize("NFKC", line).replace("**", "")
        stripped = normalized.strip()
        label = re.sub(r"^[^\w¥￥$€]+", "", stripped).strip()
        if re.fullmatch(r"[━─_=―—-]{3,}", stripped):
            continue
        if suggestions.mode:
            offer = r"(?:for sale|for rent|en venta|en venda|en alquiler|en aluguer)"
            if re.fullmatch(rf"{offer}(?:\s+(?:and|y|e)\s+{offer})?[.!]?", label, re.I):
                continue
            short_heading = re.fullmatch(rf"(house|home|apartment|piso|casa|vivenda)\s+{offer}[.!]?", label, re.I)
            if short_heading:
                cleaned.append(short_heading.group(1))
                continue
        if suggestions.location and "📍" in normalized and normalized.split("📍", 1)[1].strip().casefold() in {
            suggestions.location.casefold(), f"location: {suggestions.location}".casefold(),
            f"ubicación: {suggestions.location}".casefold(), f"localización: {suggestions.location}".casefold(),
        }:
            continue
        money = r"(?:[¥￥$€]\s*\d[\d,.]*(?:\s*(?:USD|EUR|JPY|yen))?|\d[\d,.]*\s*(?:[¥￥円€]|USD|EUR|JPY|yen))"
        price_line = re.fullmatch(
            rf"(?:(?:price|precio|prezo|sale price|monthly rent|alquiler mensual|aluguer mensual)\s*[:：]\s*)?"
            rf"{money}(?:\s*\(\s*(?:aprox\.?|approx\.?)?\s*{money}\s*\))?\s*[.!]?",
            label, re.I,
        )
        saved_prices = {(suggestions.sale_price_amount, suggestions.sale_price_currency),
                        (suggestions.monthly_rent_amount, suggestions.monthly_rent_currency)}
        if suggestions.mode is None:
            saved_prices.add((suggestions.price_amount, suggestions.price_currency))
        if price_line and any(value in saved_prices for value in _money_values(label)):
            continue
        if suggestions.bedrooms is not None and BEDROOMS.fullmatch(label) and _bedrooms([label]) == suggestions.bedrooms:
            continue
        field = LAND_LABEL.match(label) or AREA_LABEL.match(label)
        value_start = field.end() if field else 0
        value_start += len(label[value_start:]) - len(label[value_start:].lstrip())
        area = AREA.match(label, value_start) if field or stripped.startswith("📐") else None
        if area:
            expected = suggestions.land_size_m2 if field and LAND_LABEL.match(label) else suggestions.building_size_m2
            suffix = label[area.end():]
            if expected == _area_value(area) and re.fullmatch(r"\s*(?:\([\d,.]+\s*(?:sq\s*ft|ft2)\))?\s*[.!]?\s*", suffix, re.I):
                continue
        year = YEAR.match(label)
        if suggestions.construction_year and year and int(year.group(1)) == suggestions.construction_year:
            remainder = label[year.end():].strip(" ,.:;—-")
            remainder = re.sub(r"^\(\d+\s+years?\s+old\)\s*", "", remainder, flags=re.I).strip()
            if remainder:
                cleaned.append(remainder)
            continue
        cleaned.append(line.rstrip())
    return re.sub(r"\n{3,}", "\n\n", "\n".join(cleaned)).strip()


def _location(lines: list[str]) -> tuple[str | None, str | None]:
    for line in lines:
        if "📍" not in line:
            continue
        location = re.sub(r"^.*?📍\s*(?:location|ubicación|localización)?\s*[:：]?\s*", "", line, flags=re.I)
        parts = [part.strip().strip("* .") for part in location.split(",")]
        for index, part in enumerate(parts):
            name = re.sub(r"^(?:prefectura\s+de|prefecture\s+of)\s+|\s+(?:prefecture|prefectura)$", "", part, flags=re.I)
            prefecture = PREFECTURE_NAMES.get(name.casefold())
            if not prefecture:
                continue
            preceding = parts[:index]
            city = None
            for candidate in reversed(preceding):
                marked = re.fullmatch(r"(?:ciudad de\s+)?(.+?)\s+(?:city|town|village)", candidate, re.I)
                spanish = re.fullmatch(r"ciudad de\s+(.+)", candidate, re.I)
                if marked or spanish:
                    city = (marked or spanish).group(1).strip()
                    break
            if not city and preceding and len(preceding) == 1:
                city = preceding[0]
            if city and re.search(r"\b(?:district|ward|prefecture)\b", city, re.I):
                city = None
            return city, prefecture

    text = "\n".join(lines)
    pair = re.search(
        rf"\b([A-Z][\w'’-]*(?:[ -][A-Z][\w'’-]*){{0,2}})\s+(?:City|Town|Village)\s*,\s*((?i:{PREF_PATTERN}))\s+Prefecture\b",
        text,
    )
    if pair:
        return pair.group(1), PREFECTURE_NAMES[pair.group(2).casefold()]
    spanish = re.search(rf"\b(?:situad[ao]|ubicad[ao])\s+en\s+([A-Z][\w'’-]+),\s+en\s+la\s+prefectura\s+de\s+({PREF_PATTERN})\b", text, re.I)
    if spanish:
        return spanish.group(1), PREFECTURE_NAMES[spanish.group(2).casefold()]
    for line in lines:
        pair = re.match(rf"^\s*([A-Z][\w'’-]+),\s*({PREF_PATTERN})[.\s,]", line, re.I)
        if pair:
            return pair.group(1), PREFECTURE_NAMES[pair.group(2).casefold()]
    prefectures = []
    cities = []
    for line in lines:
        for match in re.finditer(rf"\b((?i:{PREF_PATTERN}))\s+(?i:Prefecture)\b|\b(?i:prefectura de)\s+((?i:{PREF_PATTERN}))\b", line):
            prefectures.append(PREFECTURE_NAMES[(match.group(1) or match.group(2)).casefold()])
        if "📍" in line:
            match = re.search(r"\b([A-Z][\w'’-]+)\s+(?:City|Town|Village)\b|\bciudad de\s+([A-Z][\w'’-]+)", line)
            if match:
                cities.append(match.group(1) or match.group(2))
    return _unique(cities), _unique(prefectures)


def parse_candidate(caption: str) -> CandidateSuggestions:
    text = unicodedata.normalize("NFKC", caption).replace("**", "")
    lines = text.splitlines()
    mode_text = re.sub(r"\b(?:not|no|non)\s+(?:for sale|for rent|en venta|en venda|en alquiler|en aluguer)\b", "", text, flags=re.I)
    sale = bool(SALE.search(mode_text))
    rent = bool(RENT.search(mode_text))
    mode = ListingMode.BOTH if sale and rent else ListingMode.SALE if sale else ListingMode.RENT if rent else None

    prices: dict[str, list[tuple[Decimal, str]]] = {"sale": [], "rent": [], "general": []}
    original_prices = []
    for line in lines:
        if not re.search(r"(?:💰|💴|\bprice\b|\bprecio\b|\bprezo\b|\basking\b|\brent\b|aluguer|alquiler|賃料|価格)", line, re.I):
            continue
        if re.search(r"\b(?:fees?|tax|management|repair|deposit|gastos|tasas)\b", line, re.I):
            continue
        if not YEN.search(line):
            foreign = re.search(r"(?:[$€]\s*\d[\d,.]*(?:\s*(?:USD|EUR))?|\d[\d,.]*\s*(?:USD|EUR|€))", line, re.I)
            if foreign:
                original_prices.append(foreign.group().strip())
        for segment in re.split(r";|\|(?=\s*(?:sale|rent|monthly rent|venta|alquiler|aluguer)\b)", line, flags=re.I):
            values = _money_values(segment)
            approximate = {
                value
                for match in MONEY.finditer(segment)
                if re.search(r"(?:\bapprox(?:imately)?|\baprox(?:imadamente)?|≈|~)\.?\s*\(?\s*$", segment[:match.start()], re.I)
                for value in _money_values(match.group())
            }
            exact = [value for value in values if value not in approximate]
            if exact and approximate:
                values = exact
            elif any(currency == "JPY" for _, currency in values):
                # When neither is marked as approximate, prefer the yen price.
                values = [value for value in values if value[1] == "JPY"]
            kind = "rent" if RENT.search(segment) or re.search(r"(?:/\s*(?:month|mo)|per month|/月)", segment, re.I) else "sale" if SALE.search(segment) else "general"
            prices[kind].extend(values)
    if not any(prices.values()):
        millions = re.findall(r"\b(?:cuesta|precio(?:\s+de\s+venta)?\s*[:：])\s*(\d+(?:[.,]\d+)?)\s+millones?\s+de\s+yenes\b", text, re.I)
        for number in millions:
            amount = Decimal(number.replace(",", ".")) * 1_000_000
            if amount == amount.to_integral_value() and 0 < amount < Decimal("10000000000000000"):
                prices["general"].append((amount, "JPY"))
    sale_price = _unique(prices["sale"])
    rent_price = _unique(prices["rent"])
    general_price = _unique(prices["general"])
    if mode == ListingMode.SALE and sale_price is None:
        sale_price = general_price
    elif mode == ListingMode.RENT and rent_price is None:
        rent_price = general_price

    years = [int(match.group(1)) for match in YEAR.finditer(text)]
    year = _unique(value for value in years if 1800 <= value <= 2100)
    areas = []
    land_areas = []
    for line in lines:
        labels = sorted(
            [(match, land_areas) for match in LAND_LABEL.finditer(line)]
            + [(match, areas) for match in AREA_LABEL.finditer(line)],
            key=lambda item: item[0].start(),
        )
        labels = [item for index, item in enumerate(labels)
                  if index == 0 or item[0].start() >= labels[index - 1][0].end()]
        for index, (label, values) in enumerate(labels):
            end = labels[index + 1][0].start() if index + 1 < len(labels) else len(line)
            match = AREA.search(line, label.end(), end)
            if match and (area := _area_value(match)) is not None:
                values.append(area)
        if not labels:
            land = "🌿" in line and re.search(r"\b(?:land|terreno|plot|lot)\b", line, re.I)
            building = "📐" in line and not re.search(r"\b(?:land|terreno|plot|lot)\b", line, re.I)
            match = AREA.search(line) if land or building else None
            if match and (area := _area_value(match)) is not None:
                (land_areas if land else areas).append(area)
    city, prefecture = _location(lines)
    suggestions = CandidateSuggestions(
        mode=mode,
        price_jpy=int(general_price[0]) if general_price and general_price[1] == "JPY" else None,
        sale_price_jpy=int(sale_price[0]) if sale_price and sale_price[1] == "JPY" else None,
        original_price=_unique(original_prices),
        monthly_rent_jpy=int(rent_price[0]) if rent_price and rent_price[1] == "JPY" else None,
        price_amount=general_price[0] if general_price else None,
        price_currency=general_price[1] if general_price else None,
        sale_price_amount=sale_price[0] if sale_price else None,
        sale_price_currency=sale_price[1] if sale_price else None,
        monthly_rent_amount=rent_price[0] if rent_price else None,
        monthly_rent_currency=rent_price[1] if rent_price else None,
        city=city, prefecture=prefecture,
        location=_address(lines, city, prefecture), construction_year=year,
        building_size_m2=_unique(areas), land_size_m2=_unique(land_areas),
        bedrooms=_bedrooms(lines),
        property_kind=_property_kind(text, lines),
    )
    suggestions.description = _clean_description(caption, suggestions)
    return suggestions
