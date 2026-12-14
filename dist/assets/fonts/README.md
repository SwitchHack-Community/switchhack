# Fonts

Self-hosted Latin WOFF2 subsets. No font CDN is used at runtime.

| File | Family | Weights | Source |
|---|---|---|---|
| `space-grotesk-latin-var.woff2` | Space Grotesk | 300–700 (variable) | https://fonts.gstatic.com/s/spacegrotesk/v22/V8mDoQDjQSkFtoMM3T6r8E7mPbF4C_k3HqU.woff2 |
| `inter-latin-var.woff2` | Inter | 100–900 (variable) | https://fonts.gstatic.com/s/inter/v21/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa1ZL7W0Q5nw.woff2 |
| `ibm-plex-mono-latin-400.woff2` | IBM Plex Mono 400 | 400 | https://fonts.gstatic.com/s/ibmplexmono/v23/-F63fjptAgt5VM-kVkqdyU8n1i8q131nj-o.woff2 |
| `ibm-plex-mono-latin-500.woff2` | IBM Plex Mono 500 | 500 | https://fonts.gstatic.com/s/ibmplexmono/v23/-F6qfjptAgt5VM-kVkqdyU8n3twJwlBFgsAXHNk.woff2 |

The files were requested from the Google Fonts CSS2 API with a desktop Chrome user agent and the Latin `unicode-range` block was downloaded directly from `fonts.gstatic.com`. All four files were fetched successfully on 2026-12-14 (network available).

## Licenses

- **Space Grotesk** — Copyright 2018 The Space Grotesk Project Authors. SIL Open Font License 1.1. https://github.com/floriankarsten/space-grotesk/blob/master/OFL.txt
- **Inter** — Copyright 2016 The Inter Project Authors. SIL Open Font License 1.1. https://github.com/rsms/inter/blob/master/LICENSE.txt
- **IBM Plex Mono** — Copyright 2017 IBM Corp. SIL Open Font License 1.1. https://github.com/IBM/plex/blob/master/LICENSE.txt

The WOFF2 files are unmodified subsets served by Google Fonts. They are redistributed here under the same OFL 1.1 terms. The font names are used only to identify the files; no endorsement is implied.

## Note on variable faces

Space Grotesk and Inter are delivered as variable faces. The stylesheet declares `font-weight: 300 700` and `100 900` respectively and only uses the weights named in the visual spec (Space Grotesk 500/600/700, Inter 400/500/600, IBM Plex Mono 400/500). The browser picks the nearest instance. `font-display: swap` is set on every face.
