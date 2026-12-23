# 출시 후보 데이터 이전과 수집 소유권

이 브랜치의 PR 검증에서는 운영 설정, main, Pages, Android를 변경하지 않는다.
기준: f55dca3 / rolling trade #22 (533 ready, 528/1,271 unique applicable, 720/720 reserved, 743 missing, 44,366/138,746 located).
부분 수집은 그대로 표시하며, 전체 수집 완료를 의미하지 않는다.

## 구조와 격리 시험

- 원본 PR cache의 months.json, locations.json, district-codes.json, ledger.json을 동일 체크포인트로 검증한다.
- 533개 하한, ledger floor/ready key subset, 일별 720·batch 120, 공식 코드 출처·날짜를 검사한다.
- 32바이트 일회용 키 AES-256-GCM + nonce + SHA-256으로 암호화한 정확한 원본 bytes만 이전한다. 파일명 고정, 임시 디렉터리 검증 후 rename, 기존 대상 덮어쓰기 거부.
- PR 검증은 runner 내부 일회용 키/임시 영역에서만 수행하고 암호화 파일도 폐기한다. 실제 이전 artifact는 명시적 handoff 모드에서만 1일 보존한다. 비밀 키/원장/원본 월별 데이터는 Pages·커밋에 포함하지 않는다.
- 하나의 공고 파일 + 하나의 체크포인트에서 12개월 반경 데이터, 상태, 최근 3개월 동일 법정동 데이터를 생성한다. 3개월 모두 최신이고 검증된 지역만 기존 비교에 노출한다. 기존 비교용 독립 RTMS 호출은 폐지한다.
- release-provenance.json은 생성일, 4개 input checksum, 4개 output checksum, ready count만 담는다. 배포 전 데이터 일치·가격·표본·좌표·커버리지/날짜 및 digest gate를 통과해야 한다. 입력 변경/누락 시 배포 금지.
- PWA shell은 데이터 캐시 금지 정책 유지. 격리 빌드의 업그레이드와 이전 버전으로 복귀, 관심 단지 localStorage 보존을 검사.

## 향후 운영 전환 (별도 명시 승인 필요, 이번에는 실행 금지)

1. 기존 PR 예약 실행(외부 스케줄러 포함), 기존 legacy 및 main 기반 수집의 현재/대기 작업을 확인하고 중지/완료한다. 구버전 workflow를 rerun하지 않는다. PR cache 만료 여부 확인; source run/attempt 및 533 이상 개수를 기록한다.
2. 새 브랜치의 안전성 검증 완료 후 운영 변경에 대한 별도 승인. PR을 닫기 전에 handoff-export를 실행한다. 새 workflow의 기본값은 운영 비활성이다.
3. 운영자만 GitHub secret BUNYANG_HANDOFF_KEY (32-byte random base64) 설정. BUNYANG_COLLECTION_OWNER=handoff 상태에서 새 PR event로 handoff-export만 실행. source branch/run이 성공했는지와 출력 SHA 기록. 키는 artifact와 분리 보관. 기존 지오코딩 및 RTMS도 멈춘 상태 유지.
4. 암호화 artifact 및 SHA를 확인한 뒤 별도 승인으로 main에 병합한다. BUNYANG_COLLECTION_OWNER=bootstrap으로 변경 후 main의 trade-production workflow를 수동 실행하여 해당 run ID와 SHA 입력. 기존 production checkpoint가 있으면 중단. Import는 API 호출·배포하지 않으며 exact cache 저장 확인. GitHub cache의 retention/eviction 가능성이 있으므로 암호화된 승인 백업과 키를 별도 안전 보관.
5. BUNYANG_COLLECTION_OWNER=production으로 변경 (이 단계부터 기존 PR rolling job 비활성). 공통 concurrency group으로 수집/운영 빌드의 겹침 차단. Production daily schedule 03:00 KST, 단일 120 HTTP reservation per execution, 720/day cap, 좌표 60/run. 기존 상태가 없거나 마지막 실행에 해당하는 cache checkpoint가 없으면 fail closed, 운영자 조사 필요. PR의 같은 날짜 예약 720을 그대로 이어받아 추가 RTMS 호출하지 않는다.
6. Pages 작업은 운영 공고를 수집한 뒤 production cache를 읽기만 하며 신규 RTMS 호출 없이 동일 스냅샷을 생성한다. 출시 가드까지 성공해야 Pages 업로드가 가능하다. 운영 배포를 승인하기 전에는 owner=production 으로 전환하지 않는다.

## 롤백

- Import 실패/키 오류/해시 오류: 목적지 생성하지 않음, PR 원본 체크포인트 유지.
- 후보 빌드 실패/데이터 혼합: Pages 업로드 금지. 이전 정상 Pages artifact 유지.
- 실제 출시 후 UI 롤백이 필요한 경우: 수집 소유권은 production 유지 또는 freeze(모든 수집 및 예약 중지); 마지막 정상 **빌드 artifact**만 복구한다. 이전 커밋의 Pages workflow 재실행 금지 (독립 API 수집이 다시 실행될 수 있음).
- 수집을 PR로 되돌려야 하는 경우: 모든 작업 freeze 및 최신 production state/ledger를 같은 암호화 방식으로 별도 이전·검증 후 다시 승인. **과거 PR ledger로 되돌리면 안 된다.** 자동 reverse handoff는 이번 변경에 포함하지 않았다.
- cache 손실/취소된 작업의 마지막 checkpoint 불확실: API 호출 금지, 현재 날짜의 원장을 임의 초기화하지 말고 승인된 최신 백업으로 복구. 단순 branch revert로 수집 상태를 되돌리지 않는다.

## 최종 출시 차단 개선 (faa81a0 이후)

- #23 run 51414382948 attempt 1의 **정확한 두 키 및 네 파일 SHA-256**을 최초 이전 기준으로 고정했다. 이후 preview는 cache+ledger를 한 archive key로 저장한다. 이전 keys prefix fallback은 없다. Actions job 완료 시각으로 최신 writer를 결정하며, 오래된 run의 재시도나 실패한 최신 작업도 고려한다. 저장 기록이나 exact cache가 없으면 다음 RTMS 호출을 금지한다.
- 운영 수집·Pages 모두 동일한 metadata resolver로 최신 정확한 production checkpoint를 복원한다. Bootstrap도 이전 production 실행 기록이 있으면 cache eviction 여부와 무관하게 중복 초기화를 거부한다. 원장 최신성 검증은 **모든 이전 구버전 workflow/외부 예약 동결**을 전제로 한다. 구버전 commit 재실행 금지.
- 최초 통합 시험은 #136 (run 51414383204)의 617개 공식 공고 artifact를 사용한다. 이후에는 성공한 최신 공식 공고 artifact를 조회한다. 원본 cache/ledger는 암호화 임시 복원 후 같은 snapshot에서 빌드한다. 720회 예약 원장에서는 모의 운영 reserve가 0 batch임을 확인하고 실제 API를 호출하지 않는다.
- 생산 Pages 업로드 전 최신 성공 deploy의 실제 기존 Pages artifact/rollback archive를 검증하고, 새 배포 후보도 ZIP 및 파일별 SHA-256 manifest로 90일 보존한다. 최초 이전 시 기존 배포 artifact가 만료되면 PR에서 보존한 `bunyang-production-baseline-rollback`의 run ID 및 manifest archiveSha256을 별도 승인 후 `BUNYANG_ROLLBACK_BASELINE_RUN`, `BUNYANG_ROLLBACK_BASELINE_SHA256`에 설정한다. 현재 배포 run과 source.json이 일치하지 않으면 출시 금지. 기존 Pages artifact를 확보할 수 없다면 운영 출시를 중단한다.
- 복구는 `python scripts/rollback-build.py restore <archive-directory> <new-target> --sha <approved-hash>`로 파일별 해시 검증 후 기존 정상 artifact를 복원한다. 기존 수집 workflow/원장을 되돌리지 않는다. 90일 이후 별도 백업은 운영자 책임이며, 실제 운영 적용과 설정 변경은 별도 승인 사항이다.
