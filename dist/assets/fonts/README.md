# Fonts

Self-hosted Latin WOFF2 subsets. No font CDN is used at runtime.

| File | Family | Weights | Source |
|---|---|---|---|
| `inter-tight-latin-var.woff2` | Inter Tight | 100–900 (variable) | https://fonts.gstatic.com/s/intertight/v9/NGSwv5HMAFg6IuGlBNMjxLsH8ahuQ2e8.woff2 |
| `inter-latin-var.woff2` | Inter | 100–900 (variable) | https://fonts.gstatic.com/s/inter/v21/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa1ZL7W0Q5nw.woff2 |


The files were requested from the Google Fonts CSS2 API with a desktop Chrome user agent and the Latin `unicode-range` block was downloaded directly from `fonts.gstatic.com`. Inter Tight was added in the visual pass on 2026-12-14.

## Licenses

- **Inter Tight** — Copyright 2021 The Inter Project Authors. SIL Open Font License 1.1. https://github.com/rsms/inter/blob/master/LICENSE.txt
- **Inter** — Copyright 2016 The Inter Project Authors. SIL Open Font License 1.1. https://github.com/rsms/inter/blob/master/LICENSE.txt

The WOFF2 files are unmodified subsets served by Google Fonts. They are redistributed here under the same OFL 1.1 terms. The font names are used only to identify the files; no endorsement is implied.

## Note on variable faces

Inter Tight and Inter are delivered as variable faces. The stylesheet declares `font-weight: 100 900` on both. The browser picks the nearest instance. `font-display: swap` is set on every face.
