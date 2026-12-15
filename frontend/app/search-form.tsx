"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import japan from "@svg-maps/japan";
import { currencySymbols, useCurrency } from "./currency";
import { type Locale, supportedLocales } from "./i18n";
import { parsePagination } from "./search";
import { PrefectureMap } from "./prefecture-map";

type Content = (typeof supportedLocales)[Locale];
const prefectures: { id: string; name: string }[] = japan.locations;

export function SearchForm({ content, initialSearch = "", showMap = false, action = "/homes#resultados" }: {
  content: Content;
  initialSearch?: string;
  showMap?: boolean;
  action?: string;
}) {
  const { currency } = useCurrency();
  const params = new URLSearchParams(initialSearch);
  const prefectureListId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const prefectureRef = useRef<HTMLInputElement>(null);
  const [prefecture, setPrefecture] = useState(params.get("prefecture") || "");
  const suggestions = prefectures.filter((location) => location.name.toLowerCase().startsWith(prefecture.trim().toLowerCase()));

  function searchPrefecture(value: string) {
    if (!prefectureRef.current || !formRef.current) return;
    prefectureRef.current.value = value;
    setPrefecture(value);
    formRef.current.requestSubmit();
  }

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

  return <form ref={formRef} className={`search-bar${showMap ? " search-bar--map" : ""}`} action={action} method="get" onSubmit={validateSearch} onInput={clearValidity}>
    {showMap && <PrefectureMap content={content} selected={prefecture} initialPrefectureView={!!initialSearch && !!params.get("prefecture")} onSelect={searchPrefecture} />}
    <div className="search-fields">
    {params.get("location") && <label>{content.location}<input name="location" defaultValue={params.get("location") || ""} /></label>}
    <label>{content.city}<input name="city" defaultValue={params.get("city") || ""} /></label>
    <label>{content.prefecture}<input ref={prefectureRef} name="prefecture" list={prefectureListId} defaultValue={params.get("prefecture") || ""} onChange={(event) => setPrefecture(event.target.value)} />
      <datalist id={prefectureListId}>{suggestions.map((location) => <option key={location.id} value={location.name} />)}</datalist>
    </label>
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
    </div>
  </form>;
}
