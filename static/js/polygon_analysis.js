/* 다각형 영역 분석 */

let isDrawingPolygon = false;
let polygonDrawPoints = [];
let polygonDrawFeatures = [];
let polygonLayer = null;

function getPolygonLayer() {
    if (!polygonLayer) {
        polygonLayer = new ol.layer.Vector({
            source: new ol.source.Vector(),
            style: function(feature) {
                const type = feature.get('featureType');
                if (type === 'analysis-polygon') {
                    return new ol.style.Style({
                        fill: new ol.style.Fill({ color: 'rgba(255, 87, 34, 0.12)' }),
                        stroke: new ol.style.Stroke({ color: '#FF5722', width: 2, lineDash: [8, 4] })
                    });
                }
                if (type === 'analysis-polygon-label') {
                    return new ol.style.Style({
                        text: new ol.style.Text({
                            text: feature.get('label'),
                            font: 'bold 12px sans-serif',
                            fill: new ol.style.Fill({ color: '#FF5722' }),
                            stroke: new ol.style.Stroke({ color: '#fff', width: 3 }),
                            offsetY: -15
                        })
                    });
                }
                // draw-point
                return new ol.style.Style({
                    image: new ol.style.Circle({
                        radius: 5,
                        fill: new ol.style.Fill({ color: '#FF5722' }),
                        stroke: new ol.style.Stroke({ color: '#fff', width: 2 })
                    })
                });
            }
        });
        map.addLayer(polygonLayer);
    }
    return polygonLayer;
}

function startDrawPolygon() {
    if (isDrawingPolygon) return;
    isDrawingPolygon = true;
    polygonDrawPoints = [];
    polygonDrawFeatures = [];

    const hint = document.createElement('div');
    hint.id = 'polygonDrawHint';
    hint.className = 'gate-draw-hint';
    hint.innerHTML = '<i class="bi bi-cursor"></i> 지도에서 클릭하여 다각형 꼭짓점을 추가하세요. <button class="btn btn-sm btn-warning ms-2" onclick="finishDrawPolygon()">완료</button> <button class="btn btn-sm btn-light ms-1" onclick="cancelDrawPolygon()">취소</button>';
    document.getElementById('mainMap').appendChild(hint);

    map.on('click', onPolygonDrawClick);
    map.getTargetElement().style.cursor = 'crosshair';
}

function onPolygonDrawClick(evt) {
    if (!isDrawingPolygon) return;

    const lonlat = ol.proj.toLonLat(evt.coordinate);
    polygonDrawPoints.push({ lat: lonlat[1], lon: lonlat[0], coord: evt.coordinate });

    const layer = getPolygonLayer();

    // 점 표시
    const pointFeature = new ol.Feature({
        geometry: new ol.geom.Point(evt.coordinate),
        featureType: 'draw-point'
    });
    layer.getSource().addFeature(pointFeature);
    polygonDrawFeatures.push(pointFeature);

    // 2개 이상이면 미리보기 라인 업데이트
    if (polygonDrawPoints.length >= 2) {
        // 기존 미리보기 삭제
        layer.getSource().getFeatures()
            .filter(f => f.get('featureType') === 'draw-preview')
            .forEach(f => layer.getSource().removeFeature(f));

        const coords = polygonDrawPoints.map(p => p.coord);
        // 3개 이상이면 다각형 미리보기 (닫힌)
        if (coords.length >= 3) {
            const closedCoords = [...coords, coords[0]];
            const previewFeature = new ol.Feature({
                geometry: new ol.geom.Polygon([closedCoords]),
                featureType: 'draw-preview'
            });
            previewFeature.setStyle(new ol.style.Style({
                fill: new ol.style.Fill({ color: 'rgba(255, 87, 34, 0.1)' }),
                stroke: new ol.style.Stroke({ color: '#FF5722', width: 2, lineDash: [4, 4] })
            }));
            layer.getSource().addFeature(previewFeature);
        } else {
            const previewFeature = new ol.Feature({
                geometry: new ol.geom.LineString(coords),
                featureType: 'draw-preview'
            });
            previewFeature.setStyle(new ol.style.Style({
                stroke: new ol.style.Stroke({ color: '#FF5722', width: 2, lineDash: [4, 4] })
            }));
            layer.getSource().addFeature(previewFeature);
        }
    }
}

function finishDrawPolygon() {
    if (polygonDrawPoints.length < 3) {
        alert('다각형은 최소 3개의 꼭짓점이 필요합니다.');
        return;
    }

    isDrawingPolygon = false;
    map.un('click', onPolygonDrawClick);
    map.getTargetElement().style.cursor = '';

    const hint = document.getElementById('polygonDrawHint');
    if (hint) hint.remove();

    // 미리보기/점 삭제
    const layer = getPolygonLayer();
    layer.getSource().getFeatures()
        .filter(f => f.get('featureType') === 'draw-point' || f.get('featureType') === 'draw-preview')
        .forEach(f => layer.getSource().removeFeature(f));

    // 이름 입력 모달 표시
    const modal = new bootstrap.Modal(document.getElementById('polygonNameModal'));
    const existingCount = document.querySelectorAll('.polygon-info-card').length;
    document.getElementById('polygonNameInput').value = `영역 ${existingCount + 1}`;
    modal.show();
}

function cancelDrawPolygon() {
    isDrawingPolygon = false;
    map.un('click', onPolygonDrawClick);
    map.getTargetElement().style.cursor = '';
    polygonDrawPoints = [];

    const hint = document.getElementById('polygonDrawHint');
    if (hint) hint.remove();

    // 미리보기/점 삭제
    const layer = getPolygonLayer();
    layer.getSource().getFeatures()
        .filter(f => f.get('featureType') === 'draw-point' || f.get('featureType') === 'draw-preview')
        .forEach(f => layer.getSource().removeFeature(f));
}

function saveAnalysisPolygon() {
    const name = document.getElementById('polygonNameInput').value || '영역';
    const coords = polygonDrawPoints.map(p => ({ lat: p.lat, lon: p.lon }));

    fetch('/api/analysis/polygon', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            project_id: PROJECT_ID,
            name: name,
            coordinates: coords
        })
    })
    .then(r => r.json())
    .then(result => {
        bootstrap.Modal.getInstance(document.getElementById('polygonNameModal')).hide();
        polygonDrawPoints = [];
        loadAnalysisPolygons();
    });
}

// 좌표 입력 또는 지도 그리기로 다각형 영역 분석
function addAndAnalyzePolygon() {
    const coordText = document.getElementById('drawCoordInput').value.trim();
    const shapeName = document.getElementById('drawShapeName').value.trim() || '영역';
    let coords = [];

    // 1) 지도에서 그린 다각형이 있으면 우선 사용
    if (typeof drawLayer !== 'undefined') {
        const drawnPolygons = drawLayer.getSource().getFeatures()
            .filter(f => f.get('type') === 'user-draw' && f.getGeometry().getType() === 'Polygon');
        if (drawnPolygons.length > 0) {
            const lastPoly = drawnPolygons[drawnPolygons.length - 1];
            const ring = lastPoly.getGeometry().getCoordinates()[0];
            // 마지막 점(닫힌 점) 제외
            for (let i = 0; i < ring.length - 1; i++) {
                const lonlat = ol.proj.toLonLat(ring[i]);
                coords.push({ lat: lonlat[1], lon: lonlat[0] });
            }
        }
    }

    // 2) 그린 다각형이 없으면 좌표 입력에서 읽기
    if (coords.length === 0 && coordText) {
        const lines = coordText.split('\n').map(l => l.trim()).filter(l => l);
        for (const line of lines) {
            const parts = line.split(/[\s,]+/);
            if (parts.length >= 2) {
                const lat = parseFloat(parts[0]);
                const lon = parseFloat(parts[1]);
                if (!isNaN(lat) && !isNaN(lon)) {
                    coords.push({ lat, lon });
                }
            }
        }
    }

    if (coords.length < 3) {
        alert('다각형 영역 분석은 최소 3개의 좌표가 필요합니다.\n지도에서 다각형을 그리거나 좌표를 입력하세요.');
        return;
    }

    fetch('/api/analysis/polygon', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            project_id: PROJECT_ID,
            name: shapeName,
            coordinates: coords
        })
    })
    .then(r => r.json())
    .then(result => {
        document.getElementById('drawCoordInput').value = '';
        document.getElementById('drawShapeName').value = '';
        // 그린 다각형 삭제 (분석 영역으로 이전됨)
        if (typeof drawLayer !== 'undefined') {
            const drawnPolygons = drawLayer.getSource().getFeatures()
                .filter(f => f.get('type') === 'user-draw' && f.getGeometry().getType() === 'Polygon');
            if (drawnPolygons.length > 0) {
                const lastPoly = drawnPolygons[drawnPolygons.length - 1];
                const name = lastPoly.get('name');
                drawLayer.getSource().removeFeature(lastPoly);
                drawLayer.getSource().getFeatures()
                    .filter(f => f.get('type') === 'user-draw-label' && f.get('name') === name)
                    .forEach(f => drawLayer.getSource().removeFeature(f));
                updateDrawList();
            }
        }
        loadAnalysisPolygons();
    });
}

function loadAnalysisPolygons() {
    fetch(`/api/analysis/polygons/${PROJECT_ID}`)
        .then(r => r.json())
        .then(data => {
            const listEl = document.getElementById('analysisPolygonList');
            listEl.innerHTML = '';

            const layer = getPolygonLayer();
            // 기존 분석 다각형 삭제
            layer.getSource().getFeatures()
                .filter(f => f.get('featureType') === 'analysis-polygon' || f.get('featureType') === 'analysis-polygon-label')
                .forEach(f => layer.getSource().removeFeature(f));

            if (!data.polygons || data.polygons.length === 0) {
                listEl.innerHTML = '<p class="text-muted small">분석 영역이 없습니다.</p>';
                return;
            }

            data.polygons.forEach(poly => {
                const coords = poly.coordinates;
                const stats = poly.stats;

                // 지도에 다각형 표시
                const mapCoords = coords.map(c => ol.proj.fromLonLat([c.lon, c.lat]));
                mapCoords.push(mapCoords[0]); // 닫기
                const polyFeature = new ol.Feature({
                    geometry: new ol.geom.Polygon([mapCoords]),
                    featureType: 'analysis-polygon',
                    polygon_id: poly.id
                });
                layer.getSource().addFeature(polyFeature);

                // 라벨
                const center = ol.extent.getCenter(polyFeature.getGeometry().getExtent());
                const labelFeature = new ol.Feature({
                    geometry: new ol.geom.Point(center),
                    featureType: 'analysis-polygon-label',
                    polygon_id: poly.id,
                    label: `${poly.name} (${stats.unique_ships}척)`
                });
                layer.getSource().addFeature(labelFeature);

                // 선종별 통계 HTML
                let typeHtml = '';
                if (stats.type_stats && stats.type_stats.length > 0) {
                    typeHtml = '<div class="mt-1"><strong class="small">선종별:</strong>';
                    stats.type_stats.forEach(t => {
                        typeHtml += `<div class="small ps-2">
                            <span class="ship-type-dot" data-category="${t.category}"></span>
                            ${t.category_kr}: ${t.ship_count}척 / ${t.point_count}건
                        </div>`;
                    });
                    typeHtml += '</div>';
                }

                // 시간대별 통계 (바 차트)
                let hourHtml = '';
                if (stats.hour_stats && stats.total_points > 0) {
                    const maxCnt = Math.max(...stats.hour_stats.map(h => h.cnt), 1);
                    hourHtml = '<div class="mt-1"><strong class="small">시간대별:</strong>';
                    hourHtml += '<div class="hour-chart">';
                    stats.hour_stats.forEach(h => {
                        const pct = (h.cnt / maxCnt * 100).toFixed(0);
                        const barTitle = `${h.hour}시: ${h.cnt}건`;
                        hourHtml += `<div class="hour-bar" title="${barTitle}"><div class="hour-bar-fill" style="height:${pct}%"></div><span>${h.hour}</span></div>`;
                    });
                    hourHtml += '</div></div>';
                }

                // 속력별 통계 (수평 바)
                let speedHtml = '';
                if (stats.speed_stats && stats.speed_stats.length > 0) {
                    const maxSpd = Math.max(...stats.speed_stats.map(s => s.point_count), 1);
                    speedHtml = '<div class="mt-1"><strong class="small">속력별:</strong>';
                    stats.speed_stats.forEach(s => {
                        const pct = (s.point_count / maxSpd * 100).toFixed(0);
                        speedHtml += `<div class="speed-bar-row">
                            <span class="speed-label">${s.range}</span>
                            <div class="speed-bar-bg"><div class="speed-bar-fill" style="width:${pct}%"></div></div>
                            <span class="speed-count">${s.ship_count}척</span>
                        </div>`;
                    });
                    speedHtml += '</div>';
                }

                // 월별×선종별 통과척수 (간략 요약)
                let monthTypeHtml = '';
                if (stats.month_type_stats && stats.month_type_stats.rows && stats.month_type_stats.rows.length > 0) {
                    monthTypeHtml = '<div class="mt-1"><strong class="small">월별 선종별 통과척수:</strong> <span class="text-muted small">(상세보기 클릭)</span></div>';
                }

                const card = document.createElement('div');
                card.className = 'polygon-info-card';
                card.innerHTML = `
                    <div class="d-flex justify-content-between align-items-center">
                        <div class="d-flex align-items-center gap-1">
                            <input type="checkbox" checked onchange="togglePolygonVisibility(${poly.id}, this.checked)" title="지도에 표시/숨기기">
                            <span class="polygon-name">${poly.name}</span>
                        </div>
                        <div>
                            <button class="btn btn-sm btn-outline-secondary py-0 px-1" onclick="zoomToPolygon(${poly.id})" title="영역으로 이동">
                                <i class="bi bi-geo-alt"></i>
                            </button>
                            <button class="btn btn-sm btn-outline-info py-0 px-1" onclick="showPolygonDetail(${poly.id})" title="상세 보기">
                                <i class="bi bi-eye"></i>
                            </button>
                            <button class="btn btn-sm btn-outline-danger py-0 px-1" onclick="deletePolygon(${poly.id})" title="삭제">
                                <i class="bi bi-x"></i>
                            </button>
                        </div>
                    </div>
                    <div class="mt-1">
                        항적: <strong>${stats.total_points.toLocaleString()}</strong>건 /
                        선박: <strong>${stats.unique_ships}</strong>척
                    </div>
                    ${typeHtml}
                    ${hourHtml}
                    ${speedHtml}
                    ${monthTypeHtml}
                    <button class="btn btn-sm btn-outline-primary mt-1 w-100 py-0" onclick="reanalyzePolygon(${poly.id})">
                        <i class="bi bi-arrow-clockwise"></i> 재분석
                    </button>
                `;
                listEl.appendChild(card);
            });
        });
}

function togglePolygonVisibility(polygonId, visible) {
    const layer = getPolygonLayer();
    layer.getSource().getFeatures().forEach(f => {
        if (f.get('polygon_id') === polygonId) {
            f.setStyle(visible ? null : new ol.style.Style({}));
        }
    });
}

function zoomToPolygon(polygonId) {
    const layer = getPolygonLayer();
    const feature = layer.getSource().getFeatures().find(
        f => f.get('featureType') === 'analysis-polygon' && f.get('polygon_id') === polygonId
    );
    if (feature) {
        map.getView().fit(feature.getGeometry().getExtent(), { padding: [50, 50, 50, 50], maxZoom: 15, duration: 500 });
    }
}

function deletePolygon(polygonId) {
    if (!confirm('이 분석 영역을 삭제하시겠습니까?')) return;
    fetch(`/api/analysis/polygon/${polygonId}`, { method: 'DELETE' })
        .then(r => r.json())
        .then(() => loadAnalysisPolygons());
}

function reanalyzePolygon(polygonId) {
    fetch(`/api/analysis/polygon/${polygonId}/analyze`, { method: 'POST' })
        .then(r => r.json())
        .then(result => {
            alert(`분석 완료: ${result.unique_ships}척, ${result.total_points}건`);
            loadAnalysisPolygons();
        });
}

function showPolygonDetail(polygonId) {
    fetch(`/api/analysis/polygon/${polygonId}/analyze`, { method: 'POST' })
        .then(r => r.json())
        .then(stats => {
            document.getElementById('polygonStatsTitle').textContent = `${stats.polygon_name} - 분석 결과`;

            let html = `
                <div class="mb-3">
                    <h6>기본 정보</h6>
                    <div>총 항적 데이터: <strong>${stats.total_points.toLocaleString()}</strong>건</div>
                    <div>고유 선박 수: <strong>${stats.unique_ships}</strong>척</div>
                </div>
            `;

            // 선종별 테이블
            if (stats.type_stats && stats.type_stats.length > 0) {
                html += '<h6>선종별 통계</h6><table class="table table-sm table-bordered"><thead><tr><th>선종</th><th>선박 수</th><th>데이터 건수</th></tr></thead><tbody>';
                stats.type_stats.forEach(t => {
                    html += `<tr><td><span class="ship-type-dot" data-category="${t.category}"></span> ${t.category_kr}</td><td>${t.ship_count}</td><td>${t.point_count.toLocaleString()}</td></tr>`;
                });
                html += '</tbody></table>';
            }

            // 속력별 테이블
            if (stats.speed_stats && stats.speed_stats.length > 0) {
                html += '<h6>속력별 통계</h6><table class="table table-sm table-bordered"><thead><tr><th>속력 범위</th><th>선박 수</th><th>데이터 건수</th></tr></thead><tbody>';
                stats.speed_stats.forEach(s => {
                    html += `<tr><td>${s.range}</td><td>${s.ship_count}</td><td>${s.point_count.toLocaleString()}</td></tr>`;
                });
                html += '</tbody></table>';
            }

            // 시간대별 차트
            if (stats.hour_stats) {
                const maxCnt = Math.max(...stats.hour_stats.map(h => h.cnt), 1);
                html += '<h6>시간대별 통계</h6><div class="hour-chart" style="height:60px;">';
                stats.hour_stats.forEach(h => {
                    const pct = (h.cnt / maxCnt * 100).toFixed(0);
                    html += `<div class="hour-bar" title="${h.hour}시: ${h.cnt}건"><div class="hour-bar-fill" style="height:${pct}%"></div><span>${h.hour}</span></div>`;
                });
                html += '</div>';
            }

            // 월별×선종별 통과척수 차트 + 테이블
            let hasMonthTypeChart = false;
            if (stats.month_type_stats && stats.month_type_stats.rows && stats.month_type_stats.rows.length > 0) {
                hasMonthTypeChart = true;
                const mts = stats.month_type_stats;
                html += '<h6 class="mt-3">월별 선종별 통과척수</h6>';
                html += '<div style="height:280px;"><canvas id="monthTypeChart"></canvas></div>';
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

            document.getElementById('polygonStatsBody').innerHTML = html;
            const modal = new bootstrap.Modal(document.getElementById('polygonStatsModal'));
            modal.show();

            // Chart.js 바 차트 렌더링
            if (hasMonthTypeChart) {
                setTimeout(() => renderMonthTypeChart('monthTypeChart', stats.month_type_stats), 300);
            }
        });
}

// 초기화
document.addEventListener('DOMContentLoaded', function() {
    if (document.getElementById('analysisPolygonList')) {
        setTimeout(loadAnalysisPolygons, 500);
    }
});
