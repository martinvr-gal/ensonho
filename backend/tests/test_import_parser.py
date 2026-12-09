from app.import_parser import parse_candidate


def test_extracts_structured_english_listing_without_confusing_land_or_fees():
    result = parse_candidate("""
House for sale
💰 Price: $5,700 USD (¥900,000)
📍 Katakai-machi, Ojiya City, Niigata
📐 Building: 260.19㎡ (2,801 sq ft)
📐 Land: 585.13㎡
🔨 Built: April 1961
💳 Monthly Fees: ¥19,030
""")
    assert result.mode == "sale"
    assert result.sale_price_jpy == 900000
    assert result.monthly_rent_jpy is None
    assert (result.city, result.prefecture) == ("Ojiya", "Niigata")
    assert (result.construction_year, result.building_size_m2) == (1961, 260.19)
    assert result.land_size_m2 == 585.13


def test_extracts_spanish_formats_and_does_not_convert_euros():
    result = parse_candidate("""
Casa en venta
💴 Precio: 8.800.000 ¥ (aprox. 49.500 €)
📐 Superficie construida: 78,97 m²
🌿 Superficie del terreno: 400 m²
🏗️ Año de construcción: 1980
📍 Sonobe, ciudad de Wakayama, prefectura de Wakayama
""")
    assert result.mode == "sale"
    assert result.sale_price_jpy == 8800000
    assert (result.city, result.prefecture) == ("Wakayama", "Wakayama")
    assert (result.construction_year, result.building_size_m2) == (1980, 78.97)
    assert result.land_size_m2 == 400


def test_parses_rent_and_both_offers_without_guessing_other_currency():
    rent = parse_candidate("For rent\nMonthly rent: ¥120,000 / month\n📐 Size: 69.56m²")
    assert (rent.mode, rent.monthly_rent_jpy, rent.building_size_m2) == ("rent", 120000, 69.56)
    both = parse_candidate("For sale and for rent\nSale price: ¥8,000,000\nMonthly rent: ¥80,000")
    assert (both.mode, both.sale_price_jpy, both.monthly_rent_jpy) == ("both", 8000000, 80000)
    foreign = parse_candidate("For sale\nPrice: $25,000 USD")
    assert foreign.sale_price_jpy is None
    assert foreign.original_price == "$25,000 USD"


def test_leaves_unknown_and_conflicting_information_blank():
    result = parse_candidate("Price: ¥1,000,000\nLand Size: 500㎡\nA historic town since 1901.")
    assert result.mode is None
    assert result.price_jpy == 1000000
    assert result.sale_price_jpy is None
    assert result.building_size_m2 is None
    assert result.construction_year is None
    assert result.city is None and result.prefecture is None
    assert parse_candidate("Built: 1950\nBuilt: 1960").construction_year is None
    assert parse_candidate("Not for sale").mode is None


def test_parses_property_pair_before_prefecture_and_house_size():
    result = parse_candidate("""
Located in Sakata City, Yamagata Prefecture.
📍 Location: Sakata, Yamagata, Japan
📐 House Size: 238.70㎡
🌳 Land Size: 763.70㎡
📅 Built: 1988
""")
    assert (result.city, result.prefecture) == ("Sakata", "Yamagata")
    assert result.building_size_m2 == 238.7
    assert result.construction_year == 1988
    assert result.land_size_m2 == 763.7


def test_cleans_extracted_fields_but_preserves_original_details():
    caption = """A lovely akiya with a garden.
💰 Price: $5,700 USD (¥900,000)
📍 Katakai-machi, Ojiya City, Niigata
📐 Building: 260.19㎡ (2,801 sq ft)
🌳 Land Size: 585.13㎡
📅 Built: April 1961, wooden 2 story
💳 Monthly Fees: ¥19,030
"""
    result = parse_candidate(caption)
    assert result.property_kind == "akiya"
    assert result.location == "Katakai-machi, Ojiya City, Niigata"
    assert result.description == "A lovely akiya with a garden.\nwooden 2 story\n💳 Monthly Fees: ¥19,030"


def test_keeps_ambiguous_values_and_narrative_details_in_description():
    caption = """House for sale
Price: $25,000 USD
Building: 90 m² with a large balcony
Land: 1,416㎡
Land: 1,500㎡
The home was built in 1979 and has a garden.
"""
    result = parse_candidate(caption)
    assert result.sale_price_jpy is None
    assert result.land_size_m2 is None
    assert result.property_kind is None
    assert "Price: $25,000 USD" not in result.description
    assert (result.sale_price_amount, result.sale_price_currency) == (25000, "USD")
    assert "Building: 90 m² with a large balcony" in result.description
    assert "Land: 1,416㎡" in result.description and "Land: 1,500㎡" in result.description
    assert "The home was built in 1979 and has a garden." in result.description


def test_land_and_building_labels_on_same_line_and_apartment_type():
    result = parse_candidate("Apartment for sale\nBuilding: 69.56m² | Land: 1.109,96m²")
    assert result.property_kind == "apartment"
    assert (result.building_size_m2, result.land_size_m2) == (69.56, 1109.96)
    assert "Building:" in result.description


def test_removes_standalone_offer_but_keeps_description_and_negation():
    assert parse_candidate("House for sale\nA quiet home.").description == "House\nA quiet home."
    assert parse_candidate("For rent\nA quiet home.").description == "A quiet home."
    assert parse_candidate("Not for sale").description == "Not for sale"


def test_extracts_actual_import_formats_in_original_currency():
    cases = [
        ("💰 Price: $12,600 USD", 12600, "USD"),
        ("💴 Price: Approx. **$28,500 USD**", 28500, "USD"),
        ("💰 $5,700 USD (¥900,000)\nAt this price it is under $10K.", 900000, "JPY"),
        ("💴 ¥1,800,000 JPY / ≈ $11,400 USD", 1800000, "JPY"),
        ("💴 Precio: ¥8.800.000 | aproximadamente €49.500", 8800000, "JPY"),
        ("Price: €1.234,56", 1234.56, "EUR"),
        ("Price: $1,234.56 USD", 1234.56, "USD"),
        ("Price: $1,000 USD (approx. ¥150,000)", 1000, "USD"),
        ("Esta casa cuesta 8,5 millones de yenes.", 8500000, "JPY"),
    ]
    from decimal import Decimal
    for caption, amount, currency in cases:
        result = parse_candidate(caption)
        assert (result.price_amount, result.price_currency) == (Decimal(str(amount)), currency)


def test_rejects_ambiguous_prices_and_keeps_different_offer_currencies():
    result = parse_candidate("For sale and for rent\nSale price: $25,000 USD | Monthly rent: €600")
    assert (result.sale_price_amount, result.sale_price_currency) == (25000, "USD")
    assert (result.monthly_rent_amount, result.monthly_rent_currency) == (600, "EUR")
    assert parse_candidate("Price: $25,000 USD\nPrice: $30,000 USD").price_amount is None
    assert parse_candidate("Price: $10K").price_amount is None
    assert parse_candidate("Price: $25,000 CAD").price_amount is None


def test_extracts_only_explicit_unambiguous_bedroom_counts():
    assert parse_candidate("A 5 bedroom house in Otaru").bedrooms == 5
    assert parse_candidate("With two bedrooms and a wooden deck").bedrooms == 2
    assert parse_candidate("Four bedrooms\nBedrooms: 4").bedrooms == 4
    assert parse_candidate("cuatro dormitorios y un LDK").bedrooms == 4
    assert parse_candidate("Bedrooms: 0").bedrooms == 0
    assert parse_candidate("5LDK with five rooms").bedrooms is None
    assert parse_candidate("Price $10,000\n6 habitaciones").bedrooms is None
    assert parse_candidate("5 bedrooms\nBedrooms: 3").bedrooms is None
    assert parse_candidate("3-4 bedrooms").bedrooms is None
    assert parse_candidate("at least 3 bedrooms").bedrooms is None
    assert parse_candidate("2 to 4 bedrooms").bedrooms is None
    assert parse_candidate("not 3 bedrooms").bedrooms is None
