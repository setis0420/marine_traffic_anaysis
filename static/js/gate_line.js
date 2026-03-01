/* 게이트라인 그리기 및 분석 */

let drawInteraction = null;
let gateDrawPoints = [];
let isDrawingGate = false;

let currentSegmentSize = 100; // 기본 구간 크기(m)

// 현재 선종 필터 상태를 쿼리 파라미터로 반환
function getGateQueryParams() {
    const params = [];
    // 선종 필터
    const checks = document.querySelectorAll('.ship-type-check:checked');
    const all = document.querySelectorAll('.ship-type-check');
    if (checks.length > 0 && checks.length < all.length) {
        const types = Array.from(checks).map(cb => cb.value);
        params.push('ship_types=' + encodeURIComponent(types.join(',')));
    }
    // 구간 크기
    if (currentSegmentSize !== 100) {
        params.push('segment_size=' + currentSegmentSize);
    }
    return params.length > 0 ? '?' + params.join('&') : '';
}

// 하위 호환
function getShipTypeQueryParam() {
    return getGateQueryParams();
}

function startDrawGate() {
    if (isDrawingGate) return;
    isDrawingGate = true;
    gateDrawPoints = [];

    // 안내 표시
    const hint = document.createElement('div');
    hint.id = 'gateDrawHint';
    hint.className = 'gate-draw-hint';
    hint.innerHTML = '<i class="bi bi-cursor"></i> 지도에서 두 점을 클릭하여 게이트라인을 그리세요. <button class="btn btn-sm btn-light ms-2" onclick="cancelDrawGate()">취소</button>';
    document.getElementById('mainMap').appendChild(hint);

    // 클릭으로 점 추가
    map.on('click', onGateClick);
    map.getTargetElement().style.cursor = 'crosshair';
}

function onGateClick(evt) {
    if (!isDrawingGate) return;

    const lonlat = ol.proj.toLonLat(evt.coordinate);
    gateDrawPoints.push({ lat: lonlat[1], lon: lonlat[0], coord: evt.coordinate });

    // 점 표시
    const pointFeature = new ol.Feature({
        geometry: new ol.geom.Point(evt.coordinate),
        type: 'gate-point'
    });
    pointFeature.setStyle(new ol.style.Style({
        image: new ol.style.Circle({
            radius: 6,
            fill: new ol.style.Fill({ color: '#FF5722' }),
            stroke: new ol.style.Stroke({ color: '#fff', width: 2 })
        })
    }));
    gateLayer.getSource().addFeature(pointFeature);

    if (gateDrawPoints.length === 2) {
        // 게이트라인 미리보기
        const lineFeature = new ol.Feature({
            geometry: new ol.geom.LineString([gateDrawPoints[0].coord, gateDrawPoints[1].coord]),
            type: 'gate-preview'
        });
        gateLayer.getSource().addFeature(lineFeature);

        finishDrawGate();
    }
}

function finishDrawGate() {
    isDrawingGate = false;
    map.un('click', onGateClick);
    map.getTargetElement().style.cursor = '';

    const hint = document.getElementById('gateDrawHint');
    if (hint) hint.remove();

    // 이름 입력 모달 표시
    const modal = new bootstrap.Modal(document.getElementById('gateNameModal'));
    document.getElementById('gateNameInput').value = `게이트 ${document.querySelectorAll('.gate-info-card').length + 1}`;
    modal.show();
}

function cancelDrawGate() {
    isDrawingGate = false;
    map.un('click', onGateClick);
    map.getTargetElement().style.cursor = '';
    gateDrawPoints = [];

    const hint = document.getElementById('gateDrawHint');
    if (hint) hint.remove();

    // 미리보기 피처 삭제
    const source = gateLayer.getSource();
    source.getFeatures()
        .filter(f => f.get('type') === 'gate-point' || f.get('type') === 'gate-preview')
        .forEach(f => source.removeFeature(f));
}

function saveGateLine() {
    const name = document.getElementById('gateNameInput').value || '게이트';

    const data = {
        project_id: PROJECT_ID,
        name: name,
        start_lat: gateDrawPoints[0].lat,
        start_lon: gateDrawPoints[0].lon,
        end_lat: gateDrawPoints[1].lat,
        end_lon: gateDrawPoints[1].lon
    };

    fetch('/api/analysis/gate-line', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
    })
    .then(r => r.json())
    .then(result => {
        bootstrap.Modal.getInstance(document.getElementById('gateNameModal')).hide();

        // 미리보기 피처 삭제
        const source = gateLayer.getSource();
        source.getFeatures()
            .filter(f => f.get('type') === 'gate-point' || f.get('type') === 'gate-preview')
            .forEach(f => source.removeFeature(f));

        gateDrawPoints = [];
        loadGateLines();
    });
}

function loadGateLines() {
    const typeParam = getShipTypeQueryParam();
    fetch(`/api/analysis/gate-lines/${PROJECT_ID}${typeParam}`)
        .then(r => r.json())
        .then(data => {
            const listEl = document.getElementById('gateLineList');
            listEl.innerHTML = '';

            // 지도에서 기존 게이트라인 및 흐름 화살표 삭제
            const source = gateLayer.getSource();
            source.getFeatures()
                .filter(f => f.get('type') === 'gate-line' || f.get('type') === 'gate-flow')
                .forEach(f => source.removeFeature(f));

            if (!data.gate_lines || data.gate_lines.length === 0) {
                listEl.innerHTML = '<p class="text-muted small">게이트라인이 없습니다.</p>';
                return;
            }

            data.gate_lines.forEach(gate => {
                // 지도에 게이트라인 표시
                const coords = [
                    ol.proj.fromLonLat([gate.start_lon, gate.start_lat]),
                    ol.proj.fromLonLat([gate.end_lon, gate.end_lat])
                ];
                const feature = new ol.Feature({
                    geometry: new ol.geom.LineString(coords),
                    type: 'gate-line',
                    gate_id: gate.id,
                    gate_name: gate.name
                });
                source.addFeature(feature);

                // 시작/끝점 표시
                [0, 1].forEach(i => {
                    const pf = new ol.Feature({
                        geometry: new ol.geom.Point(coords[i]),
                        type: 'gate-line',
                        gate_id: gate.id
                    });
                    pf.setStyle(new ol.style.Style({
                        image: new ol.style.Circle({
                            radius: 5,
                            fill: new ol.style.Fill({ color: '#FF5722' }),
                            stroke: new ol.style.Stroke({ color: '#fff', width: 2 })
                        })
                    }));
                    source.addFeature(pf);
                });

                // 라벨
                const midCoord = [(coords[0][0]+coords[1][0])/2, (coords[0][1]+coords[1][1])/2];
                const labelFeature = new ol.Feature({
                    geometry: new ol.geom.Point(midCoord),
                    type: 'gate-line',
                    gate_id: gate.id
                });
                labelFeature.setStyle(new ol.style.Style({
                    text: new ol.style.Text({
                        text: `${gate.name} (${gate.stats.total_crossings})`,
                        font: 'bold 12px sans-serif',
                        fill: new ol.style.Fill({ color: '#FF5722' }),
                        stroke: new ol.style.Stroke({ color: '#fff', width: 3 }),
                        offsetY: -15
                    })
                }));
                source.addFeature(labelFeature);

                // 구간별 교통 흐름 화살표
                if (gate.stats.segment_flow && gate.stats.segment_flow.segments) {
                    renderSegmentFlow(gate.id, gate.stats.segment_flow);
                }

                // 목록 UI - 선종별/시간대별 통계 포함
                const stats = gate.stats;

                // 선종별 통계 HTML
                let typeHtml = '';
                if (stats.type_stats && stats.type_stats.length > 0) {
                    typeHtml = '<div class="mt-1"><strong class="small">선종별:</strong>';
                    stats.type_stats.forEach(t => {
                        typeHtml += `<div class="small ps-2">${t.category_kr}: ${t.ship_count}척 / ${t.crossing_count}회</div>`;
                    });
                    typeHtml += '</div>';
                }

                // 시간대별 통계 (간단한 바 차트)
                let hourHtml = '';
                if (stats.hour_stats && stats.total_crossings > 0) {
                    const maxCnt = Math.max(...stats.hour_stats.map(h => h.cnt), 1);
                    hourHtml = '<div class="mt-1"><strong class="small">시간대별:</strong>';
                    hourHtml += '<div class="hour-chart">';
                    stats.hour_stats.forEach(h => {
                        const pct = (h.cnt / maxCnt * 100).toFixed(0);
                        const barTitle = `${h.hour}시: ${h.cnt}회`;
                        hourHtml += `<div class="hour-bar" title="${barTitle}"><div class="hour-bar-fill" style="height:${pct}%"></div><span>${h.hour}</span></div>`;
                    });
                    hourHtml += '</div></div>';
                }

                // 월별×선종별 간략 표시
                let monthTypeHtml = '';
                if (stats.month_type_stats && stats.month_type_stats.rows && stats.month_type_stats.rows.length > 0) {
                    monthTypeHtml = '<div class="mt-1"><strong class="small">월별 선종별 통과척수:</strong> <span class="text-muted small">(상세보기 클릭)</span></div>';
                }

                const card = document.createElement('div');
                card.className = 'gate-info-card';
                card.innerHTML = `
                    <div class="d-flex justify-content-between align-items-center">
                        <div class="d-flex align-items-center gap-1">
                            <input type="checkbox" checked onchange="toggleGateVisibility(${gate.id}, this.checked)" title="지도에 표시/숨기기">
                            <span class="gate-name">${gate.name}</span>
                        </div>
                        <div>
                            <button class="btn btn-sm btn-outline-secondary py-0 px-1" onclick="zoomToGate(${gate.id})" title="게이트로 이동">
                                <i class="bi bi-geo-alt"></i>
                            </button>
                            <button class="btn btn-sm btn-outline-info py-0 px-1" onclick="showGateDetail(${gate.id})" title="상세 보기">
                                <i class="bi bi-eye"></i>
                            </button>
                            <button class="btn btn-sm btn-outline-danger py-0 px-1" onclick="deleteGate(${gate.id})" title="삭제">
                                <i class="bi bi-x"></i>
                            </button>
                        </div>
                    </div>
                    <div class="mt-1">
                        통과: <strong>${stats.total_crossings}</strong>회 /
                        선박: <strong>${stats.unique_ships}</strong>척
                    </div>
                    ${stats.direction_stats.map(d => `<div class="small">${d.direction}: ${d.cnt}회</div>`).join('')}
                    ${typeHtml}
                    ${hourHtml}
                    ${monthTypeHtml}
                    <div class="d-flex gap-1 mt-1">
                        <button class="btn btn-sm btn-outline-primary flex-fill py-0" onclick="reanalyzeGate(${gate.id})">
                            <i class="bi bi-arrow-clockwise"></i> 재분석
                        </button>
                        <button class="btn btn-sm btn-outline-success flex-fill py-0" id="flowBtn_${gate.id}" onclick="toggleFlowArrows(${gate.id})" title="통항분포 표시/숨기기">
                            <i class="bi bi-bar-chart"></i> 통항분포
                        </button>
                    </div>
                `;
                listEl.appendChild(card);
            });
        });
}

function toggleGateVisibility(gateId, visible) {
    const source = gateLayer.getSource();
    // gate_id가 설정된 feature들의 스타일 저장/복원 (gate-line, gate-flow 포함)
    source.getFeatures().forEach(f => {
        if (f.get('gate_id') === gateId && (f.get('type') === 'gate-line' || f.get('type') === 'gate-flow')) {
            if (visible) {
                // 저장된 원래 스타일 복원
                const origStyle = f.get('_origStyle');
                f.setStyle(origStyle !== undefined ? origStyle : null);
            } else {
                // 원래 스타일 저장 후 숨기기
                f.set('_origStyle', f.getStyle());
                f.setStyle(new ol.style.Style({}));
            }
        }
    });
}

function zoomToGate(gateId) {
    const source = gateLayer.getSource();
    const feature = source.getFeatures().find(
        f => f.get('type') === 'gate-line' && f.get('gate_id') === gateId && f.getGeometry().getType() === 'LineString'
    );
    if (feature) {
        map.getView().fit(feature.getGeometry().getExtent(), { padding: [100, 100, 100, 100], maxZoom: 15, duration: 500 });
    }
}

function deleteGate(gateId) {
    if (!confirm('이 게이트라인을 삭제하시겠습니까?')) return;
    fetch(`/api/analysis/gate-line/${gateId}`, { method: 'DELETE' })
        .then(r => r.json())
        .then(() => loadGateLines());
}

function showGateDetail(gateId) {
    const typeParam = getShipTypeQueryParam();
    fetch(`/api/analysis/gate-lines/${PROJECT_ID}${typeParam}`)
        .then(r => r.json())
        .then(data => {
            const gate = data.gate_lines.find(g => g.id === gateId);
            if (!gate) return;
            const stats = gate.stats;

            document.getElementById('gateStatsTitle').textContent = `${gate.name} - 분석 결과`;

            let html = `
                <div class="mb-3">
                    <h6>기본 정보</h6>
                    <div>총 통과 횟수: <strong>${stats.total_crossings}</strong>회</div>
                    <div>고유 선박 수: <strong>${stats.unique_ships}</strong>척</div>
                </div>
            `;

            // 방향별 통계
            if (stats.direction_stats && stats.direction_stats.length > 0) {
                html += '<h6>방향별 통계</h6><ul class="list-unstyled ms-2">';
                stats.direction_stats.forEach(d => {
                    html += `<li>${d.direction}: ${d.cnt}회</li>`;
                });
                html += '</ul>';
            }

            // 선종별 테이블
            if (stats.type_stats && stats.type_stats.length > 0) {
                html += '<h6>선종별 통계</h6><table class="table table-sm table-bordered"><thead><tr><th>선종</th><th>선박 수</th><th>통과 횟수</th></tr></thead><tbody>';
                stats.type_stats.forEach(t => {
                    html += `<tr><td>${t.category_kr}</td><td>${t.ship_count}</td><td>${t.crossing_count}</td></tr>`;
                });
                html += '</tbody></table>';
            }

            // 시간대별 차트
            if (stats.hour_stats) {
                const maxCnt = Math.max(...stats.hour_stats.map(h => h.cnt), 1);
                html += '<h6>시간대별 통계</h6><div class="hour-chart" style="height:60px;">';
                stats.hour_stats.forEach(h => {
                    const pct = (h.cnt / maxCnt * 100).toFixed(0);
                    html += `<div class="hour-bar" title="${h.hour}시: ${h.cnt}회"><div class="hour-bar-fill" style="height:${pct}%"></div><span>${h.hour}</span></div>`;
                });
                html += '</div>';
            }

            // 월별×선종별 통과척수 차트 + 테이블
            let hasMonthTypeChart = false;
            if (stats.month_type_stats && stats.month_type_stats.rows && stats.month_type_stats.rows.length > 0) {
                hasMonthTypeChart = true;
                const mts = stats.month_type_stats;
                html += '<h6 class="mt-3">월별 선종별 통과척수</h6>';
                html += '<div style="height:280px;"><canvas id="gateMonthTypeChart"></canvas></div>';
                html += '<div class="text-end small text-muted mb-1 mt-2">[단위 : 척]</div>';
                html += '<table class="table table-sm table-bordered text-center" style="font-size:12px;">';
                html += '<thead class="table-light"><tr><th>구분</th>';
                mts.columns.forEach(col => { html += `<th>${col}</th>`; });
                html += '</tr></thead><tbody>';
                mts.rows.forEach(row => {
                    const label = row.month === 0 ? '<strong>총합계</strong>' : `${row.month}월`;
                    const rowClass = row.month === 0 ? ' class="table-warning fw-bold"' : '';
                    html += `<tr${rowClass}><td>${label}</td>`;
                    mts.columns.forEach(col => {
                        html += `<td>${row[col] || 0}</td>`;
                    });
                    html += '</tr>';
                });
                html += '</tbody></table>';
            }

            // 구간별 교통 흐름 (Lateral Distribution)
            let hasLateralChart = false;
            if (stats.segment_flow && stats.segment_flow.segments && stats.segment_flow.segments.length > 0) {
                hasLateralChart = true;
                const sf = stats.segment_flow;
                html += `<h6 class="mt-3">통항 분포 (Lateral Distribution)</h6>`;
                html += `<div class="d-flex align-items-center gap-2 mb-1">`;
                html += `<span class="small text-muted">게이트라인 총 길이: ${sf.gate_length}m</span>`;
                html += `<select class="form-select form-select-sm" style="width:auto;font-size:11px;" onchange="changeSegmentSize(${gateId}, this.value)">`;
                [10, 25, 50, 100, 200, 500].forEach(sz => {
                    const sel = sz === sf.segment_size ? ' selected' : '';
                    html += `<option value="${sz}"${sel}>${sz}m</option>`;
                });
                html += `</select>`;
                html += `<span class="small text-muted">단위 / ${sf.num_segments}구간</span>`;
                html += `</div>`;
                html += '<div style="height:300px;"><canvas id="gateLateralChart"></canvas></div>';
                html += '<div class="d-flex align-items-center justify-content-center gap-3 mt-1 small">';
                html += '<span><span style="display:inline-block;width:12px;height:12px;background:rgba(33,150,243,0.6);border:1px solid #2196F3;"></span> 정방향</span>';
                html += '<span><span style="display:inline-block;width:12px;height:12px;background:rgba(244,67,54,0.6);border:1px solid #F44336;"></span> 역방향</span>';
                html += '</div>';

                // 테이블 (통과 데이터가 있는 구간만 표시)
                html += '<table class="table table-sm table-bordered text-center mt-2" style="font-size:11px;">';
                html += '<thead class="table-light"><tr><th>구간</th><th>위치(m)</th><th style="color:#2196F3">정방향</th><th style="color:#F44336">역방향</th><th>합계</th></tr></thead><tbody>';
                sf.segments.forEach((seg, i) => {
                    if (seg.forward === 0 && seg.reverse === 0) return;
                    const from = i * sf.segment_size;
                    const to = Math.min((i + 1) * sf.segment_size, sf.gate_length);
                    html += `<tr><td>${i + 1}</td><td>${from}~${Math.round(to)}</td><td>${seg.forward}</td><td>${seg.reverse}</td><td><strong>${seg.forward + seg.reverse}</strong></td></tr>`;
                });
                const totalFwd = sf.segments.reduce((s, seg) => s + seg.forward, 0);
                const totalRev = sf.segments.reduce((s, seg) => s + seg.reverse, 0);
                html += `<tr class="table-warning fw-bold"><td colspan="2">합계</td><td>${totalFwd}</td><td>${totalRev}</td><td>${totalFwd + totalRev}</td></tr>`;
                html += '</tbody></table>';
            }

            document.getElementById('gateStatsBody').innerHTML = html;
            const modal = new bootstrap.Modal(document.getElementById('gateStatsModal'));
            modal.show();

            // Chart.js 렌더링
            if (hasMonthTypeChart) {
                setTimeout(() => renderMonthTypeChart('gateMonthTypeChart', stats.month_type_stats), 300);
            }
            if (hasLateralChart) {
                setTimeout(() => renderLateralDistChart('gateLateralChart', stats.segment_flow), 300);
            }
        });
}

function changeSegmentSize(gateId, size) {
    currentSegmentSize = Number(size);
    // 사이드바 드롭다운도 동기화
    const sel = document.getElementById('segmentSizeSelect');
    if (sel) sel.value = currentSegmentSize;
    showGateDetail(gateId);
}

function onSegmentSizeChange(value) {
    currentSegmentSize = Number(value);
    loadGateLines();
}

function reanalyzeGate(gateId) {
    fetch(`/api/analysis/gate-line/${gateId}/analyze`, { method: 'POST' })
        .then(r => r.json())
        .then(result => {
            alert(`분석 완료: ${result.total_crossings}회 통과`);
            loadGateLines();
        });
}

function toggleFlowArrows(gateId) {
    const btn = document.getElementById('flowBtn_' + gateId);
    const source = gateLayer.getSource();
    const flowFeatures = source.getFeatures().filter(
        f => f.get('type') === 'gate-flow' && f.get('gate_id') === gateId
    );

    if (flowFeatures.length > 0) {
        // 흐름 바가 있으면 숨기기/보이기 토글
        const isHidden = flowFeatures[0].get('_hidden');
        flowFeatures.forEach(f => {
            if (isHidden) {
                const origStyle = f.get('_origStyle');
                f.setStyle(origStyle !== undefined ? origStyle : null);
                f.set('_hidden', false);
            } else {
                f.set('_origStyle', f.getStyle());
                f.setStyle(new ol.style.Style({}));
                f.set('_hidden', true);
            }
        });
        if (btn) btn.classList.toggle('active');
    } else {
        // 흐름 데이터가 없으면 재분석 후 표시
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = '<i class="bi bi-hourglass-split"></i> 분석중...';
        }
        console.log('통항분포: 재분석 시작 gate_id=', gateId);
        fetch('/api/analysis/gate-line/' + gateId + '/analyze', { method: 'POST' })
            .then(r => {
                console.log('재분석 응답:', r.status);
                return r.json();
            })
            .then(result => {
                console.log('재분석 결과:', result);
                loadGateLines();
            })
            .catch(err => {
                console.error('재분석 오류:', err);
                if (btn) {
                    btn.disabled = false;
                    btn.innerHTML = '<i class="bi bi-bar-chart"></i> 통항분포';
                }
                alert('통항분포 분석 중 오류가 발생했습니다.');
            });
    }
}

function renderSegmentFlow(gateId, segmentFlow) {
    if (!segmentFlow || !segmentFlow.segments || segmentFlow.segments.length === 0) return;

    // 실제 통과 데이터가 있는지 확인
    const totalCrossings = segmentFlow.segments.reduce((s, seg) => s + seg.forward + seg.reverse, 0);
    if (totalCrossings === 0) return;

    const source = gateLayer.getSource();

    // 기존 흐름 피처 삭제
    source.getFeatures()
        .filter(f => f.get('type') === 'gate-flow' && f.get('gate_id') === gateId)
        .forEach(f => source.removeFeature(f));

    const sf = segmentFlow;
    const startCoord = ol.proj.fromLonLat([sf.start_lon, sf.start_lat]);
    const endCoord = ol.proj.fromLonLat([sf.end_lon, sf.end_lat]);

    // 게이트라인 방향 벡터
    const dx = endCoord[0] - startCoord[0];
    const dy = endCoord[1] - startCoord[1];
    const lineLen = Math.sqrt(dx * dx + dy * dy);
    if (lineLen === 0) return;

    // 단위 벡터 (게이트라인 방향)
    const ux = dx / lineLen;
    const uy = dy / lineLen;
    // 수직 벡터 (정방향 = 왼쪽, 역방향 = 오른쪽)
    const nx = -uy;
    const ny = ux;

    const maxCnt = Math.max(...sf.segments.map(s => Math.max(s.forward, s.reverse)), 1);
    const maxBarLen = lineLen * 0.25;  // 최대 바 길이
    const segWidth = lineLen / sf.num_segments;  // 각 구간의 폭 (게이트라인 방향)

    sf.segments.forEach((seg, i) => {
        // 구간 시작/끝 위치
        const t0 = i / sf.num_segments;
        const t1 = (i + 1) / sf.num_segments;
        const tMid = (t0 + t1) / 2;

        // 구간의 4개 꼭짓점 (게이트라인 위의 시작/끝점)
        const p0 = [startCoord[0] + dx * t0, startCoord[1] + dy * t0];
        const p1 = [startCoord[0] + dx * t1, startCoord[1] + dy * t1];
        const midPt = [startCoord[0] + dx * tMid, startCoord[1] + dy * tMid];

        // 정방향 히스토그램 바 (왼쪽으로 뻗는 사각형)
        if (seg.forward > 0) {
            const barLen = maxBarLen * (seg.forward / maxCnt);
            const poly = [
                p0,
                p1,
                [p1[0] + nx * barLen, p1[1] + ny * barLen],
                [p0[0] + nx * barLen, p0[1] + ny * barLen],
                p0
            ];
            const barFeature = new ol.Feature({
                geometry: new ol.geom.Polygon([poly]),
                type: 'gate-flow',
                gate_id: gateId
            });
            barFeature.setStyle(new ol.style.Style({
                fill: new ol.style.Fill({ color: 'rgba(33, 150, 243, 0.4)' }),
                stroke: new ol.style.Stroke({ color: 'rgba(33, 150, 243, 0.8)', width: 1 })
            }));
            source.addFeature(barFeature);

            // 숫자 라벨
            const labelPt = [midPt[0] + nx * barLen * 0.5, midPt[1] + ny * barLen * 0.5];
            const labelFeature = new ol.Feature({
                geometry: new ol.geom.Point(labelPt),
                type: 'gate-flow',
                gate_id: gateId
            });
            labelFeature.setStyle(new ol.style.Style({
                text: new ol.style.Text({
                    text: `${seg.forward}`,
                    font: 'bold 10px sans-serif',
                    fill: new ol.style.Fill({ color: '#0D47A1' }),
                    stroke: new ol.style.Stroke({ color: '#fff', width: 2 })
                })
            }));
            source.addFeature(labelFeature);
        }

        // 역방향 히스토그램 바 (오른쪽으로 뻗는 사각형)
        if (seg.reverse > 0) {
            const barLen = maxBarLen * (seg.reverse / maxCnt);
            const poly = [
                p0,
                p1,
                [p1[0] - nx * barLen, p1[1] - ny * barLen],
                [p0[0] - nx * barLen, p0[1] - ny * barLen],
                p0
            ];
            const barFeature = new ol.Feature({
                geometry: new ol.geom.Polygon([poly]),
                type: 'gate-flow',
                gate_id: gateId
            });
            barFeature.setStyle(new ol.style.Style({
                fill: new ol.style.Fill({ color: 'rgba(244, 67, 54, 0.4)' }),
                stroke: new ol.style.Stroke({ color: 'rgba(244, 67, 54, 0.8)', width: 1 })
            }));
            source.addFeature(barFeature);

            // 숫자 라벨
            const labelPt = [midPt[0] - nx * barLen * 0.5, midPt[1] - ny * barLen * 0.5];
            const labelFeature = new ol.Feature({
                geometry: new ol.geom.Point(labelPt),
                type: 'gate-flow',
                gate_id: gateId
            });
            labelFeature.setStyle(new ol.style.Style({
                text: new ol.style.Text({
                    text: `${seg.reverse}`,
                    font: 'bold 10px sans-serif',
                    fill: new ol.style.Fill({ color: '#B71C1C' }),
                    stroke: new ol.style.Stroke({ color: '#fff', width: 2 })
                })
            }));
            source.addFeature(labelFeature);
        }
    });

    // 방향 범례 라벨 (게이트라인 중심 양쪽)
    const midX = (startCoord[0] + endCoord[0]) / 2;
    const midY = (startCoord[1] + endCoord[1]) / 2;
    const legendOffset = maxBarLen * 1.2;

    const fwdLabel = new ol.Feature({
        geometry: new ol.geom.Point([midX + nx * legendOffset, midY + ny * legendOffset]),
        type: 'gate-flow',
        gate_id: gateId
    });
    fwdLabel.setStyle(new ol.style.Style({
        text: new ol.style.Text({
            text: '정방향 →',
            font: 'bold 11px sans-serif',
            fill: new ol.style.Fill({ color: '#1565C0' }),
            stroke: new ol.style.Stroke({ color: '#fff', width: 3 }),
            rotation: -Math.atan2(dy, dx)
        })
    }));
    source.addFeature(fwdLabel);

    const revLabel = new ol.Feature({
        geometry: new ol.geom.Point([midX - nx * legendOffset, midY - ny * legendOffset]),
        type: 'gate-flow',
        gate_id: gateId
    });
    revLabel.setStyle(new ol.style.Style({
        text: new ol.style.Text({
            text: '← 역방향',
            font: 'bold 11px sans-serif',
            fill: new ol.style.Fill({ color: '#C62828' }),
            stroke: new ol.style.Stroke({ color: '#fff', width: 3 }),
            rotation: -Math.atan2(dy, dx)
        })
    }));
    source.addFeature(revLabel);
}

// 초기화
document.addEventListener('DOMContentLoaded', function() {
    if (document.getElementById('gateLineList')) {
        setTimeout(loadGateLines, 500);
    }
});
