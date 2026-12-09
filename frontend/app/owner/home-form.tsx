"use client";

import { useState, type FormEvent } from "react";
import type { HomeListing } from "../api";
import { currencies, currencySymbols, type Currency } from "../currency";
import { type supportedLocales } from "../i18n";

type Content = (typeof supportedLocales)[keyof typeof supportedLocales];

export function EditHome({ home, content, busy, onSave, onCancel, registering = false }: {
  home: HomeListing;
  content: Content;
  busy: boolean;
  onSave: (values: object, photos: File[]) => void;
  onCancel: () => void;
  registering?: boolean;
}) {
  const [mode, setMode] = useState(home.mode);
  const [saleCurrency, setSaleCurrency] = useState<Currency>(home.sale_price_currency ?? "JPY");
  const [rentCurrency, setRentCurrency] = useState<Currency>(home.monthly_rent_currency ?? "JPY");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) || "").trim();
    const number = (name: string) => text(name) === "" ? null : Number(text(name));
    const sale = mode !== "rent" ? text("sale_price_amount") : "";
    const rent = mode !== "sale" ? text("monthly_rent_amount") : "";
    const photos = data.getAll("photos").filter((file): file is File => file instanceof File && file.size > 0);
    const input = event.currentTarget.elements.namedItem("photos");
    if (input instanceof HTMLInputElement) {
      input.setCustomValidity(photos.length > 10 || photos.some((photo) => photo.size > 15 * 1024 * 1024) ||
        photos.reduce((total, photo) => total + photo.size, 0) > 50 * 1024 * 1024
        ? content.invalidPhotos : "");
      if (!input.reportValidity()) return;
    }
    onSave({
      title: text("title"), description: String(data.get("description") || ""), mode,
      city: text("city") || null, prefecture: text("prefecture") || null, location: text("location") || null,
      sale_price_amount: sale || null, sale_price_currency: sale ? text("sale_price_currency") : null,
      monthly_rent_amount: rent || null, monthly_rent_currency: rent ? text("monthly_rent_currency") : null,
      construction_year: number("construction_year"), building_size_m2: number("building_size_m2"),
      bedrooms: number("bedrooms"), land_size_m2: number("land_size_m2"),
      garage: data.get("garage") === "on", availability_months: number("availability_months"),
      storage_size_m2: number("storage_size_m2"),
    }, photos);
  }
  return <form className="review-form" onSubmit={submit}>
    <label>{content.title}<input name="title" defaultValue={home.title} required minLength={3} maxLength={160} /></label>
    <label>{content.description}<textarea name="description" defaultValue={home.description} maxLength={5000} /></label>
    <label>{content.mode}<select value={mode} onChange={(event) => {
      const value = event.target.value;
      if (value === "sale" || value === "rent" || value === "both") setMode(value);
    }}><option value="sale">{content.buy}</option><option value="rent">{content.rent}</option><option value="both">{content.allOffers}</option></select></label>
    <label>{content.city}<input name="city" defaultValue={home.city ?? ""} maxLength={120} /></label>
    <label>{content.prefecture}<input name="prefecture" defaultValue={home.prefecture ?? ""} maxLength={80} /></label>
    <label>{content.detailedLocation}<input name="location" defaultValue={home.location ?? ""} maxLength={500} /></label>
    {mode !== "rent" && <>
      <label>{content.salePrice}<input type="number" name="sale_price_amount" min={saleCurrency === "JPY" ? "1" : "0.01"} step={saleCurrency === "JPY" ? "1" : "0.01"} defaultValue={home.sale_price_amount ?? ""} /></label>
      <label>{content.saleCurrency}<select name="sale_price_currency" value={saleCurrency} onChange={(event) => {
        const currency = currencies.find((code) => code === event.target.value);
        if (currency) setSaleCurrency(currency);
      }}>{currencies.map((code) => <option key={code} value={code}>{code} ({currencySymbols[code]})</option>)}</select></label>
    </>}
    {mode !== "sale" && <>
      <label>{content.rentPrice}<input type="number" name="monthly_rent_amount" min={rentCurrency === "JPY" ? "1" : "0.01"} step={rentCurrency === "JPY" ? "1" : "0.01"} defaultValue={home.monthly_rent_amount ?? ""} /></label>
      <label>{content.rentCurrency}<select name="monthly_rent_currency" value={rentCurrency} onChange={(event) => {
        const currency = currencies.find((code) => code === event.target.value);
        if (currency) setRentCurrency(currency);
      }}>{currencies.map((code) => <option key={code} value={code}>{code} ({currencySymbols[code]})</option>)}</select></label>
    </>}
    <label>{content.constructionYear}<input type="number" name="construction_year" min="1800" max="2100" defaultValue={home.construction_year ?? ""} /></label>
    <label>{content.buildingSize}<input type="number" name="building_size_m2" min="0.01" step="any" defaultValue={home.building_size_m2 ?? ""} /></label>
    <label>{content.bedrooms}<input type="number" name="bedrooms" min="0" max="50" defaultValue={home.bedrooms ?? ""} /></label>
    <label>{content.landSize}<input type="number" name="land_size_m2" min="0.01" step="any" defaultValue={home.land_size_m2 ?? ""} /></label>
    <label>{content.availabilityMonths}<input type="number" name="availability_months" min="0" defaultValue={home.availability_months ?? ""} /></label>
    <label>{content.storageSize}<input type="number" name="storage_size_m2" min="0.01" step="any" defaultValue={home.storage_size_m2 ?? ""} /></label>
    <label className="owner-checkbox"><input type="checkbox" name="garage" defaultChecked={home.garage} />{content.garage}</label>
    {registering && <label>{content.homePhotos}<input type="file" name="photos" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => event.target.setCustomValidity("")} /></label>}
    <div className="review-actions"><button className="button" disabled={busy}>{registering ? content.registerHome : content.save}</button>
      <button className="button" type="button" disabled={busy} onClick={onCancel}>{content.cancel}</button></div>
  </form>;
}
