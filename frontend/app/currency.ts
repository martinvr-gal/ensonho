"use client";

import { useEffect, useState } from "react";

export const currencies = ["JPY", "USD", "EUR"] as const;
export type Currency = (typeof currencies)[number];
export const currencySymbols: Record<Currency, string> = { JPY: "¥", USD: "$", EUR: "€" };
const key = "ensonho-currency";

function savedCurrency(): Currency {
  const saved = localStorage.getItem(key);
  return currencies.find((currency) => currency === saved) || "JPY";
}

export function useCurrency() {
  const [currency, setCurrency] = useState<Currency>("JPY");
  useEffect(() => {
    const update = () => setCurrency(savedCurrency());
    update();
    window.addEventListener("storage", update);
    window.addEventListener("ensonho:currency", update);
    return () => {
      window.removeEventListener("storage", update);
      window.removeEventListener("ensonho:currency", update);
    };
  }, []);
  function changeCurrency(value: Currency) {
    localStorage.setItem(key, value);
    window.dispatchEvent(new Event("ensonho:currency"));
  }
  return { currency, changeCurrency };
}

export type ExchangeRates = { date: string; checked_at: string; base: "EUR"; rates: Record<Currency, number> };

export function formatPrice(amount: number, currency: Currency, locale: string) {
  return new Intl.NumberFormat(locale, { style: "currency", currency })
    .formatToParts(amount)
    .map((part) => part.type === "currency" ? currencySymbols[currency] : part.value)
    .join("");
}

export function selectedPrice(amount: string | null, original: Currency | null, currency: Currency,
  locale: string, rates: ExchangeRates | null) {
  if (!amount || !original) return null;
  const value = Number(amount);
  if (original === currency || !rates) return formatPrice(value, original, locale);
  return formatPrice(value / rates.rates[original] * rates.rates[currency], currency, locale);
}

export function listingPrice(amount: string | null, original: Currency | null, currency: Currency, locale: string,
  rates: ExchangeRates | null, labels: { approximate: string; originalCurrency: string }) {
  if (!amount || !original) return null;
  const value = Number(amount);
  const originalText = formatPrice(value, original, locale);
  if (original === currency || !rates) return originalText;
  const converted = value / rates.rates[original] * rates.rates[currency];
  return `${labels.approximate} ${formatPrice(converted, currency, locale)} (${labels.originalCurrency}: ${originalText})`;
}

export function priceReduction(amount: string | null, currency: Currency | null, originalAmount: string | null,
  originalCurrency: Currency | null, rates: ExchangeRates | null, locale: string): string | null {
  if (!amount || !currency || !originalAmount || !originalCurrency) return null;
  const current = Number(amount);
  const original = Number(originalAmount);
  if (!Number.isFinite(current) || !Number.isFinite(original) || current <= 0 || original <= 0) return null;
  let converted = current;
  if (currency !== originalCurrency) {
    if (!rates || !(rates.rates[currency] > 0) || !(rates.rates[originalCurrency] > 0)) return null;
    converted = current / rates.rates[currency] * rates.rates[originalCurrency];
  }
  const reduction = (1 - converted / original) * 100;
  if (reduction <= 0) return null;
  const formatter = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  return reduction < 0.01 ? `<${formatter.format(0.01)}%` : `${formatter.format(reduction)}%`;
}
