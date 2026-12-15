export const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";
import type { Currency } from "./currency";
import { beginLoading } from "./loading-state";

export type Image = { position: number; media_type: string; url: string };
export type ConversationStatus = "inquiry" | "formal_interest" | "negotiation" | "closed" | "sale_failed";
export type HistoricalConversationStatus = ConversationStatus | "visit" | "not_interested";
export type ConversationSummary = {
  id: string; listing_id: string | null; listing_title: string; other_name: string | null;
  status: ConversationStatus | null; created_at: string; updated_at: string; unread: number;
};
export type FavoriteAlerts = {
  items: {
    id: string; listing_id: string; listing_title: string; kind: "price_drop" | "sold" | "unavailable";
    price_kind: "sale_price" | "monthly_rent" | null;
    previous_amount: string | null; previous_currency: Currency | null;
    current_amount: string | null; current_currency: Currency | null;
    created_at: string; read_at: string | null;
  }[];
  unread: number;
  unread_listing_ids: string[];
  unread_reasons: { listing_id: string; kind: "price_drop" | "sold" | "unavailable" }[];
  pending_error: boolean;
};
export type ConversationDetail = {
  id: string; listing_id: string | null; listing_title: string; other_name: string | null;
  status: ConversationStatus | null; can_manage_status: boolean; created_at: string;
  messages: { id: string; body: string; mine: boolean; created_at: string; read_at: string | null }[];
  has_more: boolean;
  status_history: { status: HistoricalConversationStatus; mine: boolean; created_at: string }[];
};
export type HomeListing = {
  id: string;
  seller_name: string | null;
  status: "draft" | "pending_review" | "published" | "archived" | "sold";
  title: string;
  description: string;
  mode: "sale" | "rent" | "both";
  prefecture: string | null;
  city: string | null;
  sale_price_jpy: number | null;
  monthly_rent_jpy: number | null;
  sale_price_amount: string | null;
  sale_price_currency: Currency | null;
  monthly_rent_amount: string | null;
  monthly_rent_currency: Currency | null;
  original_sale_price_amount: string | null;
  original_sale_price_currency: Currency | null;
  original_monthly_rent_amount: string | null;
  original_monthly_rent_currency: Currency | null;
  construction_year: number | null;
  building_size_m2: number | null;
  bedrooms: number | null;
  bathrooms?: number | null;
  land_size_m2: number | null;
  garage: boolean;
  availability_months: number | null;
  storage_size_m2: number | null;
  published_at: string | null;
  location: string | null;
  images: Image[];
};
export type ImportedDraft = {
  import_id: string;
  title: string;
  caption: string;
  account_username: string | null;
  source_url: string | null;
  images: Image[];
  suggested: {
    mode: "sale" | "rent" | "both" | null;
    price_jpy: number | null;
    original_price: string | null;
    sale_price_jpy: number | null;
    monthly_rent_jpy: number | null;
    price_amount: string | null;
    price_currency: Currency | null;
    sale_price_amount: string | null;
    sale_price_currency: Currency | null;
    monthly_rent_amount: string | null;
    monthly_rent_currency: Currency | null;
    city: string | null;
    prefecture: string | null;
    location: string | null;
    construction_year: number | null;
    building_size_m2: number | null;
    bedrooms: number | null;
    land_size_m2: number | null;
    property_kind: "akiya" | "apartment" | null;
    description: string;
  };
};

export class ApiError extends Error {
  constructor(public status: number) {
    super(`API: ${status}`);
  }
}

export async function api<T>(path: string, init?: RequestInit, options?: { background?: boolean }): Promise<T> {
  const endLoading = !options?.background && init?.method && !["GET", "HEAD"].includes(init.method.toUpperCase()) ? beginLoading() : undefined;
  try {
  const headers = new Headers(init?.headers);
  if (!(init?.body instanceof FormData) && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(`${apiUrl}${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });
  if (!response.ok) {
    const authorization = new Headers(init?.headers).get("Authorization");
    if (response.status === 401 && authorization && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("ensonho:unauthorized", { detail: authorization }));
    }
    throw new ApiError(response.status);
  }
  return await response.json() as T;
  } finally {
    endLoading?.();
  }
}
