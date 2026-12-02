# Athena Monitor Companion

Unpacked Chrome extension for local product-family extraction on Bonobo, Bréal, and Cache Cache.

Load this directory:

`/Users/laurentcohen/Athena/athena-v3-monitor-2/prototype/monitor/chrome-companion`

The extension detects the retailer from the open tab. Bonobo, Bréal, and Cache Cache share one SFRA parser. Family identity, color and pattern counts, and size and length exclusion stay in that parser.

## Install

1. Open Chrome.
2. Go to `chrome://extensions`.
3. Turn on **Developer mode**.
4. Click **Load unpacked**.
5. Select the directory above.
6. Open a product or category page on `https://www.bonoboplanet.com/`, `https://www.breal.net/`, or `https://www.cache-cache.fr/`.
7. Reload that page if it was already open before installation.
8. Click the Athena Monitor Companion icon.

Chrome asks for access only after you click the icon, and only for the tab you are on. Permissions stay `activeTab`, `storage`, and `scripting`. The extension stores observations on this computer. It does not request browsing history, passwords, the cookies API, or other websites.

## Use

- On a product page, choose **Extract current product**. That observation stays on its own product scope.
- On a category page, choose **Collect category sample**. Links come from the product listing grid. Navigation, recommendation blocks, promotional banners, and gift-card links are left out.
- A sample belongs to that retailer and that category URL. Families saved earlier, including another category or retailer, stay stored and stay out of this sample.
- Collection stops at 20 distinct families in this sample, after 40 page reads, or when a page denies access or shows a challenge.
- The result is a partial sample. It is not complete category coverage.
- Choose **Export JSON**. The file includes `sourceCategoryUrl`, `collectedAt`, and `completeCategoryCoverage: false`.
- Export filenames are `bonobo-product-families.json`, `breal-product-families.json`, and `cache-cache-product-families.json`.
- **Clear saved results** clears the open collection only.

Sizes and lengths are not counted as colors or patterns. Families with at least 4 colors or patterns are marked as matches. Pages without a reliable family identifier are kept separate and are not given an invented identifier.

## Reload after this update

1. Open `chrome://extensions`.
2. Click **Reload** on Athena Monitor Companion.
3. Reload the Bonobo, Bréal, or Cache Cache tab.
4. Open the companion again.

The unpacked directory is already built. Rebuild only after changing `src/`. From `/Users/laurentcohen/Athena/athena-v3-monitor-2`, install dependencies once with `npm install`, then:

```
node prototype/monitor/chrome-companion/build.mjs
```

## Athena collection

A Full Athena account connects the companion from the Monitor workspace. Athena issues a companion credential and sends it to this extension only from https://athena-v2.getoblic.com, or from localhost or 127.0.0.1 during development. The credential is scoped to collection, expires, and can be revoked. The extension does not receive a Supabase service key or an Athena session cookie.

1. Create a Monitor for Bonobo, Bréal, or Cache Cache.
2. Open the retailer in Chrome and choose **Discover categories**.
3. Select those categories in the Monitor workspace and save the existing color criterion.
4. Choose **Connect companion**, then **Run search**.
5. On the retailer tab, choose **Collect selected categories**.

That collection follows ordinary category pagination. It stops on an access denial, a challenge, cancellation, or a safety bound. A sample and a stopped collection stay partial. Complete coverage is recorded only when every selected category reaches a verified end: the last page of ordinary pagination, or a listing count that matches the enumerated product links on the visited pages. A missing next link or load-more control does not establish that end, and a listing count is not treated as a unique product-family count. Observations are submitted to Athena in batches. JSON export remains available for diagnostics.
