/** The currency donations start in, before the streamer has chosen one: their country's, where it is one of those offered. */
const CURRENCY_COUNTRIES = {
  USD: "US PR GU VI AS MP",
  CAD: "CA",
  AUD: "AU",
  EUR: "AD AT BE BG CY DE EE ES FI FR GR HR IE IT LT LU LV MC ME MT NL PT SI SK SM VA XK",
};

/** `country`: two letters, as the computer's region settings have it. */
export const currencyOf = (country: string | undefined): string =>
  Object.entries(CURRENCY_COUNTRIES).find(([, countries]) => country && countries.split(" ").includes(country.toUpperCase()))?.[0] ?? "GBP";
