/* 게이트라인 그리기 및 분석 */

let drawInteraction = null;
let gateDrawPoints = [];
let isDrawingGate = false;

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
    fetch(`/api/analysis/gate-lines/${PROJECT_ID}`)
        .then(r => r.json())
        .then(data => {
            const listEl = document.getElementById('gateLineList');
            listEl.innerHTML = '';

            // 지도에서 기존 게이트라인 삭제
            const source = gateLayer.getSource();
            source.getFeatures()
                .filter(f => f.get('type') === 'gate-line')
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
                        type: 'gate-line'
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
                    type: 'gate-line'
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

                // 목록 UI
                const stats = gate.stats;
                const card = document.createElement('div');
                card.className = 'gate-info-card';
                card.innerHTML = `
                    <div class="d-flex justify-content-between align-items-center">
                        <span class="gate-name">${gate.name}</span>
                        <button class="btn btn-sm btn-outline-danger py-0 px-1" onclick="deleteGate(${gate.id})">
                            <i class="bi bi-x"></i>
                        </button>
                    </div>
                    <div class="mt-1">
                        통과: <strong>${stats.total_crossings}</strong>회 /
                        선박: <strong>${stats.unique_ships}</strong>척
                    </div>
                    ${stats.direction_stats.map(d => `<div>${d.direction}: ${d.cnt}회</div>`).join('')}
                    <button class="btn btn-sm btn-outline-primary mt-1 w-100 py-0" onclick="reanalyzeGate(${gate.id})">
                        <i class="bi bi-arrow-clockwise"></i> 재분석
                    </button>
                `;
                listEl.appendChild(card);
            });
        });
}

function deleteGate(gateId) {
    if (!confirm('이 게이트라인을 삭제하시겠습니까?')) return;
    fetch(`/api/analysis/gate-line/${gateId}`, { method: 'DELETE' })
        .then(r => r.json())
        .then(() => loadGateLines());
}

function reanalyzeGate(gateId) {
    fetch(`/api/analysis/gate-line/${gateId}/analyze`, { method: 'POST' })
        .then(r => r.json())
        .then(result => {
            alert(`분석 완료: ${result.total_crossings}회 통과`);
            loadGateLines();
        });
}

// 초기화
document.addEventListener('DOMContentLoaded', function() {
    if (document.getElementById('gateLineList')) {
        setTimeout(loadGateLines, 500);
    }
});
