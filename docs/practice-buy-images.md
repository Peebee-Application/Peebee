# Practice Buy catalogue photos

Practice mode uses 52 original AI-generated product photographs and 10 fictional Entebbe shop photographs. The product photos show the physical item in a real retail setting; the shop photos show photographic shop interiors. The previous emoji tiles are no longer used for the Entebbe Buy catalogue.

The generated, compressed WebP files are served locally from `apps/customer/public/practice-buy/products/` and `apps/customer/public/practice-buy/shops/`. Their public paths are also recorded in the shared practice catalogue. The API overlays these images only inside practice requests, so existing seeded practice data updates without resetting any practice orders, and live merchant photos are not replaced.

Practice product amounts are illustrative sample prices in Ugandan shillings (UGX), formatted as UGX throughout Buy, product detail, and cart flows. They are demonstration values, not current merchant quotes. The pharmacy images use blank generic packaging and carry no instructions or medical claims. Shop names and photos are fictional.

The full per-image ImageGen prompt set, item IDs, paths, and sample prices are in [practice-buy-image-prompts.json](practice-buy-image-prompts.json). These assets were generated with the built-in OpenAI ImageGen tool. No database migration is required.
