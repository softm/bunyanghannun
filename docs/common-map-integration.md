# 분양한눈 공통 지도 0.4.32 전환
- Base: 8e534661440312e97baabdccd7957829342d303f
- Vendor: softm/hannun-map-web 39ed7d2287d40dc8963ccc7b9c53f5ea102149a9; exact release manifest + bytes, SHA-256, Git blob and 90 exports validation at build. Node >=22.
- Shared SDK, Naver adapter, marker object lifecycle, location, queue, icons, filter dialog and comparison overlay; host retains the existing PC grid and mobile three-level sheet, business filters, comparison data, selection, sharing and analysis.
- Deliberately not using generic marker clustering / geocoding result selection: same-coordinate exact, representative and regional groups must remain distinct. Existing 60-call / 500ms sequential lookup, official parcel/admin validation and ephemeral cache remain. Map area searches stay explicit.
- Production SDK key unchanged. Preview configuration is exact-origin guarded and changes only the public SDK ID in a copied build. Auth failure retains list fallback. Actual tile decoding requires authorized isolated Preview testing; mock tests cannot prove live authorization.
- UI only; do not run collection, change production owner, API ledger, schedule or publish until separately approved. Preserve published data snapshot through existing UI-only path. Confirm the first scheduled collection after #152, PC/mobile real tile test, offline refresh and six-file snapshot hash parity before release. Roll back via the existing retained production build/checkpoint without replaying a stale ledger.
- The shared 1000px UI breakpoint is not used for the host's three-panel layout (850px); the common overlay is hosted inside the map with service-specific safe-area and detail visibility rules. No sync/account integration.

조건 표시 템플릿 고정 커밋 56bb9548f167fdb4af7efb72837d875e696f8f4d
