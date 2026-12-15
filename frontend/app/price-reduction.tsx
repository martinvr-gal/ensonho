import { priceReduction, type Currency, type ExchangeRates } from "./currency";

export function PriceReduction({ amount, currency, originalAmount, originalCurrency, rates, locale, label }: {
  amount: string | null; currency: Currency | null; originalAmount: string | null;
  originalCurrency: Currency | null; rates: ExchangeRates | null; locale: string; label: string;
}) {
  const reduction = priceReduction(amount, currency, originalAmount, originalCurrency, rates, locale);
  return reduction ? <span className="price-reduction">{label}: {reduction}</span> : null;
}
