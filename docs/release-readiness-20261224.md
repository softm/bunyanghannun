# Release readiness — 2026-12-24 KST

## Decision

**Hold main merge.** UI, data validation and browser tests passed for e23e532, but the production data publication path for the rolling twelve-month history is not connected. This is not a failed Naver SDK test. The source repository intentionally contains empty trade placeholders; the PR jobs build real snapshots in isolated runners. The current Pages job collects only the three-month trade snapshot before building. It does not generate or restore the twelve-month radius/status snapshots. A merge into main triggers Pages automatically; do not merge merely because the PR checks are green.

The new production-only release gate must pass before the Pages artifact is uploaded. It performs no API calls and writes no data. It intentionally rejects source placeholders and stale/mismatched data. The gate is not a migration or a scheduler; PR previews remain isolated and no deployment or Android changes have been made.

## Verified reference

- PR #1 head e23e532; main 3de60fc567d987ed970826f86e227ed56169ad9e.
- Pages #134 (51409767649), official isolated preview artifact 17694644007: build 3f9bad6aac35, 592 official notices, no rental leakage or audit issues. Actual Naver SDK tiles 53 PC / 33 mobile, Korean marker font true on both.
- Rolling history #21 (51409767349), artifact 17695802477: 533 ready cache keys, 528/1,271 unique applicable months, 743 outstanding, 138,746 valid / 43,226 located transactions, 5,839 cancellations excluded; location quota 59/60 and no new RTMS batch (daily reservation 720).
- Bounded three-month trade #25 (51409767615), artifact 17696420721: actual PC/mobile trade marker and comparison.
- Register review #31 (51409767560) passed as an evidence review; not all ambiguous units were resolved. Do not infer missing official data.
- Verified isolated joined candidate (not uploaded to Pages): all 49 radius notice IDs and reported origins matched the 592-notice snapshot; 98 area groups, 134 usable radius/area percentile combinations, 56 usable three-month trade groups. Run `node scripts/release-readiness.mjs <candidate-dist>` using a current KST date. Old evidence is not a valid future production snapshot.

## Before authorizing a merge

1. Decide and approve how to transfer the PR-scoped monthly cache and quota ledger to a trusted production-scoped collection process. Cache scope is not interchangeable across the PR merge ref and main. Preserve existing keys, cancellation/retry metadata, historical district-code mapping and coordinate verification; fail on missing state, conflict or any unexpected decrease. Do not export raw private cache or provider coordinates into Pages. Confirm provider terms and repository/artifact access before any transfer.
2. Connect the rolling collector to a production-authorized workflow. Keep its existing schedule, daily RTMS cap of 720, per-run cap of 120 and independent geocoder cap of 60; avoid duplicate collection from the old PR automation and the three-month collector, coordinate the quota ledger, and handle retries without inventing a fresh budget. Do not enable or edit a production scheduler as part of this review.
3. Build radius/status from the **same** latest official notices used for the release. Keep the existing three-month trade snapshot for its marker and comparison. Publish only the public, validated aggregate snapshots. The radius and status dates and coverage must agree. The client rejects a radius snapshot older than two KST days; one-time copying of the dated PR artifact is not a sustainable solution.
4. Run a nondestructive isolated full release rehearsal including upload/deploy **disabled**, validate the production candidate with `node scripts/release-readiness.mjs dist` and run the real PC/mobile trade, status, official explorer, Naver and PWA browser checks. A partial verified dataset is acceptable only when incompleteness is visible. The observed 743 missing months and 22 residential notices missing supply area are not to be filled by estimates.
5. Verify main and PR heads again, existing branch protection, Pages environment, old automation shutdown/transition and a rollback artifact. Only then explicitly authorize a merge and deployment. Never bypass the release gate to force a green deployment.

## Rollback (plan only; not executed)

- **Before merge:** leave main, Pages and repository deployment settings unchanged. The PR can remain open/draft, or be revised. The last confirmed main is 3de60fc; ensure it has not moved before using it as a reference.
- **After a future approved deployment:** retain the last-known-good Pages artifact, production notice snapshot and data provenance/collection ledger separately (record workflow run ID and SHA/checksums); confirm the artifact is restorable before deployment. If the release fails, stop the affected publication/collection transition, use a new reviewed revert commit (e.g. `git revert -m 1 <actual_merge_sha>` for a merge commit; revert the actual squash commit if squash-merged), and deploy the known-good artifact or rebuilt reverted release only after explicit authorization. Do not reset/force-push main, delete caches, or reset API budgets. Do not guess the future merge SHA.
- Recheck Pages HTTP/manifest, homepage and official data endpoint, PC/mobile search, map, saved IDs, calendar, share and service worker after restoring. The PWA build version changes with shell contents; activation deletes old shell caches, not localStorage or live-data snapshots. Users may need an online reload. Existing :v1 saved/watch/checklist keys are preserved; retired notice IDs may no longer resolve, and old clients cannot render new share filters.
- No main merge, deploy, production data change, cache transfer or Android change is authorized by this review.
