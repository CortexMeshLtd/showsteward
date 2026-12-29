/** Where an animation's pictures, videos, sounds and fonts are. */

/** Where an asset's file is served from. Null: not available, so it is left out. */
export type AssetResolver = (asset: string) => string | null;

/** Default for the overlay page: the Core serves the asset store under /assets/. */
export const pageAssets: AssetResolver = (asset) => `/assets/${encodeURIComponent(asset)}`;
