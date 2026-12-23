# Official address verification and enrichment (2026-12-23)

## NAVER Maps usage
- [Maps pricing](https://m.ncloud.com/charge/price/ko) and [application usage limits](https://guide.ncloud-docs.com/release-20261124/docs/en/application-maps-app-vpc): general Geocoding default limit is 3 million; account-specific remaining quota is not available to this app. No promise of free usage.
- [Maps terms](https://xv-ncloud.pstatic.net/images/provision/%5B%EB%AF%BC%EA%B0%84%5DMaps%EC%84%9C%EB%B9%84%EC%8A%A4%EC%9D%B4%EC%9A%A9%EC%95%BD%EA%B4%80_v0.4_%28CLEAN%29_1742433558704.pdf), Article 7(11): separate storage, database and reuse of API result coordinates are disallowed. Use immediately in the map; no persisted NAVER response, no repository seed of such responses. Existing official agency coordinates are separate. Browser session deduplication only; clear historical v1-v4 coordinate storage. Audit report records categories and official input address, not responses/coordinates.
- App cap 60 calls per loaded page, 500 ms between calls, stop on API error/timeout. Dedicated PR QA cap 400, 50-call stages, stop on error/timeout/auth/quota. Existing snapshot run 88 artifact expires 2026-12-30; after expiry supply a newly authorized snapshot and rerun (never production deployment). QA shows address-level match, not surveyed building coordinate.

## LH and SH
| official source | available fields | use constraint |
|---|---|---|
| [LH notice list API](https://www.data.go.kr/data/15058530/openapi.do) | notice identity, location region, dates, official detail URL | not full price/area/move-in |
| [LH official detail example](https://apply.lh.or.kr/lhapply/apply/wt/wrtanc/selectWrtancInfo.do?aisTpCd=05&ccrCnntSysDsCd=02&mi=1027&panId=0000060706&uppAisTpCd=05) | supply address, exclusive area range, move-in month, per-model **average** sales price in KRW | parse by notice ID and supply block, label average distinctly; do not blend with ApplyHome highest price |
| [LH supply plan file](https://www.data.go.kr/data/15155433/fileData.do) | development name, exclusive area, planned supply time | supply time is not move-in; match plan and actual notice independently |
| [LH price announcement file](https://www.data.go.kr/data/15119323/fileData.do) | notice name, site, price | older snapshot; no fuzzy matching or historic price backfill |
| [SH supply plan file](https://www.data.go.kr/data/15008820/fileData.do) | name, model area, units, scheduled supply | not confirmed price or move-in; match identity before display |

These are investigated candidates, not imported into current notices. For LH/SH live enrichment, use verified per-notice official detail/PDF only; preserve source URL, publication/revision date and price basis; no guess from planned supply month or similarly named complex.
