"use client";

import { type FormEvent } from "react";
import { currencySymbols, useCurrency } from "./currency";
import { type Locale, supportedLocales } from "./i18n";
import { parsePagination } from "./search";

type Content = (typeof supportedLocales)[Locale];

export function SearchForm({ content, initialSearch = "" }: {
  content: Content;
  initialSearch?: string;
}) {
  const { currency } = useCurrency();
  const params = new URLSearchParams(initialSearch);

  function clearValidity(event: FormEvent<HTMLFormElement>) {
    const form = event.currentTarget;
    form.querySelectorAll("input, select").forEach((input) =>
      (input as HTMLInputElement | HTMLSelectElement).setCustomValidity(""));
  }

  function validateSearch(event: FormEvent<HTMLFormElement>) {
    const form = event.currentTarget;
    for (const prefix of ["area", "bedrooms", "price"]) {
      const minimum = form.elements.namedItem(`min_${prefix}`) as HTMLInputElement;
      const maximum = form.elements.namedItem(`max_${prefix}`) as HTMLInputElement;
      if (minimum.value && maximum.value && Number(minimum.value) > Number(maximum.value)) {
        maximum.setCustomValidity(content.invalidRange);
        maximum.reportValidity();
        event.preventDefault();
        return;
      }
    }
    const data = new FormData(form);
    if ((data.get("min_price") || data.get("max_price")) && data.get("mode") === "all") {
      const mode = form.elements.namedItem("mode") as HTMLSelectElement;
      mode.setCustomValidity(content.priceModeRequired);
      mode.reportValidity();
      event.preventDefault();
    }
  }

  return <form className="search-bar" action="/homes" method="get" onSubmit={validateSearch} onInput={clearValidity}>
    {params.get("location") && <label>{content.location}<input name="location" defaultValue={params.get("location") || ""} /></label>}
    <label>{content.city}<input name="city" defaultValue={params.get("city") || ""} /></label>
    <label>{content.prefecture}<input name="prefecture" defaultValue={params.get("prefecture") || ""} /></label>
    <label>{content.mode}<select name="mode" defaultValue={params.get("mode") || "all"}>
      <option value="all">{content.allOffers}</option>
      <option value="sale">{content.buy}</option>
      <option value="rent">{content.rent}</option>
    </select></label>
    <fieldset><legend>{content.buildingSize}</legend><div className="search-range">
      <label>{content.minimum}<input name="min_area" type="number" min="0" step="any" defaultValue={params.get("min_area") || ""} /></label>
      <label>{content.maximum}<input name="max_area" type="number" min="0" step="any" defaultValue={params.get("max_area") || ""} /></label>
    </div></fieldset>
    <fieldset><legend>{content.bedrooms}</legend><div className="search-range">
      <label>{content.minimum}<input name="min_bedrooms" type="number" min="0" max="50" step="1" defaultValue={params.get("min_bedrooms") || ""} /></label>
      <label>{content.maximum}<input name="max_bedrooms" type="number" min="0" max="50" step="1" defaultValue={params.get("max_bedrooms") || ""} /></label>
    </div></fieldset>
    <fieldset><legend>{content.priceRange} ({currencySymbols[currency]})</legend><div className="search-range">
      <label>{content.minimum}<input name="min_price" type="number" min="0" step="0.01" defaultValue={params.get("min_price") || ""} /></label>
      <label>{content.maximum}<input name="max_price" type="number" min="0" step="0.01" defaultValue={params.get("max_price") || ""} /></label>
    </div></fieldset>
    <input type="hidden" name="price_currency" value={currency} />
    {initialSearch && <input type="hidden" name="per_page" value={parsePagination(params).pageSize} />}
    <button className="button" type="submit">{content.search}</button>
  </form>;
}
