# 독립 좌표 관리 설계

공식 데이터: [행정안전부 도로명주소 위치정보 요약DB (15050410)](https://www.data.go.kr/data/15050410/fileData.do). 도로명주소와 주출입구 X/Y 좌표, 시도별 전체분 및 변동분을 제공한다. 공공누리 1유형(출처표시). 이용목적 심사, 신청 및 본인 확인이 선행되어야 한다. 실제 원본/좌표계 명세를 확보하지 못한 상태에서는 전국 DB를 가져오거나 좌표값을 추측하지 않는다.

## 저장 및 갱신
- 원본은 별도 비공개 저장소에 시도·배포일별로 보존, SHA-256과 스키마/좌표계 명세를 기록한다. 승인 조건 및 재배포 허용 범위를 먼저 검토한다.
- 정규화 테이블: building_id, road_address, jibun_address(공식 매핑 존재 시), source_x, source_y, source_crs, lat, lng, dataset_version, active, source_url. 좌표계 명세 확인 후 검증된 변환 도구로 EPSG:4326으로 변환한다. 변동분은 건물 식별자에 따라 upsert/삭제 후 원자적 버전 교체, 이전 버전 rollback.
- 별도 매핑 테이블: notice_id, official_supply_address, building_id, dataset_version, matched_at, match_status, coordinate_role, evidence. 원본 공급 주소는 덮어쓰지 않는다. 조회 인덱스는 주소 및 건물 식별자 기준.
- 정확히 일치하는 유일한 주소만 주출입구 위치로 인정. 주출입구 좌표는 단지 중심 또는 전체 경계가 아니다. 복수 필지·블록·개발예정지·시군구 불일치 등은 자동 매핑하지 않으며 공식 LH/SH 공급 위치가 있다면 별도로 제공. 행정구역 대표 핀은 단지 정위치와 구분.
- 네이버 지오코딩은 표시 시에만 사용하며 결과를 독립 DB에 복제하지 않는다. 지도 공급자 교체와 데이터 갱신은 독립적으로 가능하다.
- `scripts/mois-coordinate-index.mjs`는 승인받은 정규화 데이터만 받는 시험용 계약이다. 현재 수집 및 지도 렌더링에 연결하지 않는다. 실제 DB 승인·표본 대조·좌표 변환 검증 후 활성화한다.
