/* OpenLayers 지도 관리 */

let map, trackLayer, gateLayer, drawLayer, popupOverlay;
let currentLineWidth = 2;
let currentPointInterval = 1;
let currentDrawInteraction = null;

// === 베이스 레이어 정의 ===
let baseLayers = {};
let seamarkOverlay = null;
let s57Layer = null;
let currentBaseLayerKey = 'osm';
let imageOverlays = {};
let imageOverlayMeta = {};  // id -> {url, minLon, minLat, maxLon, maxLat, opacity}
let adjustState = null;     // 현재 조정 중인 오버레이 상태

function createBaseLayers() {
    baseLayers = {
        osm: new ol.layer.Tile({
            title: '기본 지도',
            source: new ol.source.OSM(),
            visible: true
        }),
        satellite: new ol.layer.Tile({
            title: '위성 지도',
            source: new ol.source.XYZ({
                url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
                attributions: 'Tiles &copy; Esri',
                maxZoom: 19
            }),
            visible: false
        }),
        dark: new ol.layer.Tile({
            title: '다크 모드',
            source: new ol.source.XYZ({
                url: 'https://{a-d}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png',
                attributions: '&copy; CartoDB',
                maxZoom: 19
            }),
            visible: false
        })
    };

    // OpenSeaMap 해도 오버레이 (항상 위에 표시)
    seamarkOverlay = new ol.layer.Tile({
        title: '해도 오버레이',
        source: new ol.source.XYZ({
            url: 'https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png',
            maxZoom: 18
        }),
        visible: false,
        opacity: 0.9
    });

    // S-57 WMS 레이어 (설정된 경우에만 사용)
    s57Layer = null;
}

function switchBaseLayer(key) {
    // 모든 베이스 레이어 숨기기
    Object.keys(baseLayers).forEach(k => {
        baseLayers[k].setVisible(false);
    });

    // 선택한 레이어 표시
    if (baseLayers[key]) {
        baseLayers[key].setVisible(true);
        currentBaseLayerKey = key;
    }

    // 버튼 활성 상태 업데이트
    document.querySelectorAll('.layer-btn').forEach(btn => {
        btn.classList.remove('active');
        if (btn.dataset.layer === key) btn.classList.add('active');
    });
}

function toggleSeamarkOverlay(show) {
    if (seamarkOverlay) {
        seamarkOverlay.setVisible(show);
    }
}

function setS57WmsUrl(url) {
    if (!url || !url.trim()) {
        // S-57 레이어 제거
        if (s57Layer) {
            map.removeLayer(s57Layer);
            s57Layer = null;
        }
        return;
    }

    // 기존 레이어 제거
    if (s57Layer) {
        map.removeLayer(s57Layer);
    }

    // 새 WMS 레이어 생성
    s57Layer = new ol.layer.Tile({
        title: 'S-57 전자해도',
        source: new ol.source.TileWMS({
            url: url.trim(),
            params: {
                'LAYERS': document.getElementById('s57WmsLayers')?.value || 'enc',
                'TILED': true,
                'FORMAT': 'image/png',
                'TRANSPARENT': true
            },
            serverType: 'geoserver'
        }),
        opacity: 0.85
    });

    // 항적 레이어 아래에 삽입
    const trackIdx = map.getLayers().getArray().indexOf(trackLayer);
    map.getLayers().insertAt(trackIdx, s57Layer);
}

// === 이미지 오버레이 ===

function addImageOverlay(id, url, minLon, minLat, maxLon, maxLat, opacity, visible) {
    // 기존 레이어가 있으면 제거
    if (imageOverlays[id]) {
        map.removeLayer(imageOverlays[id]);
    }

    const extent = ol.proj.transformExtent(
        [minLon, minLat, maxLon, maxLat],
        'EPSG:4326', 'EPSG:3857'
    );

    const imageLayer = new ol.layer.Image({
        source: new ol.source.ImageStatic({
            url: url,
            imageExtent: extent,
            projection: 'EPSG:3857'
        }),
        opacity: opacity !== undefined ? opacity : 0.7,
        visible: visible !== undefined ? !!visible : true
    });

    imageOverlays[id] = imageLayer;
    imageOverlayMeta[id] = { url, minLon, minLat, maxLon, maxLat, opacity: opacity || 0.7 };

    // 항적 레이어 아래에 삽입
    const trackIdx = map.getLayers().getArray().indexOf(trackLayer);
    map.getLayers().insertAt(trackIdx, imageLayer);
}

function removeImageOverlay(id) {
    if (imageOverlays[id]) {
        map.removeLayer(imageOverlays[id]);
        delete imageOverlays[id];
        delete imageOverlayMeta[id];
    }
}

function toggleImageOverlay(id, visible) {
    if (imageOverlays[id]) {
        imageOverlays[id].setVisible(visible);
    }
}

function setImageOverlayOpacity(id, opacity) {
    if (imageOverlays[id]) {
        imageOverlays[id].setOpacity(opacity);
    }
}

// === 이미지 오버레이 위치 조정 ===

function startAdjustImageOverlay(id) {
    if (adjustState) cancelAdjustImageOverlay();

    const meta = imageOverlayMeta[id];
    if (!meta) {
        console.warn('이미지 오버레이 메타 없음, id=', id, 'available:', Object.keys(imageOverlayMeta));
        alert('이미지 오버레이 정보를 찾을 수 없습니다. 페이지를 새로고침 해주세요.');
        return;
    }

    const extent3857 = ol.proj.transformExtent(
        [meta.minLon, meta.minLat, meta.maxLon, meta.maxLat],
        'EPSG:4326', 'EPSG:3857'
    );

    // 사각형 Feature 생성 - 꼭짓점에 원형 핸들 표시
    const boxFeature = new ol.Feature({
        geometry: ol.geom.Polygon.fromExtent(extent3857),
        type: 'image-adjust',
        overlay_id: id
    });
    boxFeature.setStyle(new ol.style.Style({
        fill: new ol.style.Fill({ color: 'rgba(33, 150, 243, 0.08)' }),
        stroke: new ol.style.Stroke({ color: '#2196F3', width: 2.5, lineDash: [8, 4] })
    }));

    // 꼭짓점 포인트 Features (드래그 핸들 시각화용)
    const coords = boxFeature.getGeometry().getCoordinates()[0];
    const cornerFeatures = [];
    for (let i = 0; i < 4; i++) {
        const cf = new ol.Feature({
            geometry: new ol.geom.Point(coords[i]),
            type: 'image-adjust-corner',
            cornerIdx: i
        });
        cf.setStyle(new ol.style.Style({
            image: new ol.style.Circle({
                radius: 7,
                fill: new ol.style.Fill({ color: '#2196F3' }),
                stroke: new ol.style.Stroke({ color: '#fff', width: 2 })
            })
        }));
        cornerFeatures.push(cf);
    }

    const adjustSource = new ol.source.Vector({ features: [boxFeature, ...cornerFeatures] });
    const adjustLayer = new ol.layer.Vector({ source: adjustSource, zIndex: 999 });
    map.addLayer(adjustLayer);

    // Translate: 전체 이동 (먼저 추가 → 낮은 우선순위)
    const translate = new ol.interaction.Translate({
        features: new ol.Collection([boxFeature])
    });
    map.addInteraction(translate);

    // Modify: 꼭짓점 드래그로 리사이즈 (나중 추가 → 높은 우선순위, 꼭짓점 드래그 우선)
    const modify = new ol.interaction.Modify({
        source: new ol.source.Vector({ features: [boxFeature] }),
        style: new ol.style.Style({
            image: new ol.style.Circle({
                radius: 8,
                fill: new ol.style.Fill({ color: '#FF5722' }),
                stroke: new ol.style.Stroke({ color: '#fff', width: 2 })
            })
        })
    });
    map.addInteraction(modify);

    // 실시간 미리보기 + 꼭짓점 핸들 동기화
    const updatePreview = () => {
        const newExtent3857 = boxFeature.getGeometry().getExtent();

        // 꼭짓점 핸들 위치 업데이트
        const newCoords = boxFeature.getGeometry().getCoordinates()[0];
        cornerFeatures.forEach((cf, i) => {
            cf.getGeometry().setCoordinates(newCoords[i]);
        });

        // 이미지 레이어 재생성 (ImageStatic은 extent 변경 불가)
        if (imageOverlays[id]) {
            map.removeLayer(imageOverlays[id]);
        }
        const imageLayer = new ol.layer.Image({
            source: new ol.source.ImageStatic({
                url: meta.url,
                imageExtent: newExtent3857,
                projection: 'EPSG:3857'
            }),
            opacity: meta.opacity
        });
        imageOverlays[id] = imageLayer;
        const trackIdx = map.getLayers().getArray().indexOf(trackLayer);
        map.getLayers().insertAt(trackIdx, imageLayer);
    };

    modify.on('modifyend', updatePreview);
    translate.on('translateend', updatePreview);

    adjustState = {
        id: id,
        layer: adjustLayer,
        feature: boxFeature,
        cornerFeatures: cornerFeatures,
        modify: modify,
        translate: translate,
        originalMeta: { ...meta }
    };

    // 해당 오버레이 영역으로 줌
    map.getView().fit(extent3857, { padding: [80, 80, 80, 80], maxZoom: 16, duration: 500 });

    // 힌트 표시
    const hint = document.createElement('div');
    hint.id = 'imageAdjustHint';
    hint.className = 'gate-draw-hint';
    hint.style.cssText = 'background:rgba(33,150,243,0.9); color:#fff;';
    hint.innerHTML = '<i class="bi bi-arrows-move"></i> 사각형 드래그: 이동 / 꼭짓점 드래그: 크기 조정 &nbsp;' +
        '<button class="btn btn-sm btn-light ms-2" onclick="finishAdjustImageOverlay()"><i class="bi bi-check-lg"></i> 완료</button>' +
        '<button class="btn btn-sm btn-outline-light ms-1" onclick="cancelAdjustImageOverlay()">취소</button>';
    document.getElementById('mainMap').appendChild(hint);
}

function finishAdjustImageOverlay() {
    if (!adjustState) return;

    try {
        const id = adjustState.id;
        const newExtent3857 = adjustState.feature.getGeometry().getExtent();
        const [minLon, minLat, maxLon, maxLat] = ol.proj.transformExtent(newExtent3857, 'EPSG:3857', 'EPSG:4326');

        // 메타 업데이트
        if (imageOverlayMeta[id]) {
            imageOverlayMeta[id].minLon = minLon;
            imageOverlayMeta[id].minLat = minLat;
            imageOverlayMeta[id].maxLon = maxLon;
            imageOverlayMeta[id].maxLat = maxLat;
        }

        // 서버에 저장
        fetch(`/project/${PROJECT_ID}/image-overlay/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ min_lat: minLat, max_lat: maxLat, min_lon: minLon, max_lon: maxLon })
        });
    } finally {
        cleanupAdjust();
    }
}

function cancelAdjustImageOverlay() {
    if (!adjustState) return;

    try {
        const id = adjustState.id;
        const orig = adjustState.originalMeta;

        // 원래 위치로 이미지 레이어 복원
        addImageOverlay(id, orig.url, orig.minLon, orig.minLat, orig.maxLon, orig.maxLat, orig.opacity, true);
    } finally {
        cleanupAdjust();
    }
}

function cleanupAdjust() {
    if (!adjustState) return;

    // 인터랙션 제거
    try { map.removeInteraction(adjustState.modify); } catch(e) {}
    try { map.removeInteraction(adjustState.translate); } catch(e) {}

    // 레이어의 모든 피처 제거 후 레이어 제거
    try {
        const src = adjustState.layer.getSource();
        if (src) src.clear();
        map.removeLayer(adjustState.layer);
    } catch(e) {}

    adjustState = null;

    // 힌트 바 제거
    const hint = document.getElementById('imageAdjustHint');
    if (hint) hint.remove();

    // UI 버튼 복원
    if (typeof renderImageOverlayList === 'function') renderImageOverlayList();
}

// === 지도 초기화 ===

function initMap() {
    // 팝업 엘리먼트
    const popupEl = document.createElement('div');
    popupEl.className = 'ol-popup';
    popupEl.innerHTML = '<a class="ol-popup-closer" onclick="closePopup()">&times;</a><div id="popup-content"></div>';
    document.getElementById('mainMap').appendChild(popupEl);

    popupOverlay = new ol.Overlay({
        element: popupEl,
        autoPan: true,
        autoPanAnimation: { duration: 250 }
    });

    // 마우스 좌표 표시 엘리먼트
    const coordEl = document.createElement('div');
    coordEl.id = 'mouseCoords';
    coordEl.className = 'mouse-coords';
    coordEl.textContent = '위도: -, 경도: -';
    document.getElementById('mainMap').appendChild(coordEl);

    // 베이스 레이어 생성
    createBaseLayers();

    // 항적 레이어
    trackLayer = new ol.layer.Vector({
        source: new ol.source.Vector(),
        style: function(feature) {
            const color = feature.get('color') || '#2196F3';
            return new ol.style.Style({
                stroke: new ol.style.Stroke({
                    color: color,
                    width: currentLineWidth
                })
            });
        }
    });

    // 게이트라인 레이어
    gateLayer = new ol.layer.Vector({
        source: new ol.source.Vector(),
        style: new ol.style.Style({
            stroke: new ol.style.Stroke({
                color: '#FF5722',
                width: 3,
                lineDash: [8, 4]
            }),
            image: new ol.style.Circle({
                radius: 5,
                fill: new ol.style.Fill({ color: '#FF5722' })
            })
        })
    });

    // 사용자 도형 레이어 (선/다각형)
    drawLayer = new ol.layer.Vector({
        source: new ol.source.Vector(),
        style: function(feature) {
            const geomType = feature.getGeometry().getType();
            if (geomType === 'Polygon') {
                return new ol.style.Style({
                    fill: new ol.style.Fill({ color: 'rgba(0, 200, 0, 0.15)' }),
                    stroke: new ol.style.Stroke({ color: '#00C853', width: 2 })
                });
            }
            return new ol.style.Style({
                stroke: new ol.style.Stroke({ color: '#00C853', width: 2 })
            });
        }
    });

    // 프로젝트 범위 중심점 계산
    const centerLon = (PROJECT_BOUNDS.minLon + PROJECT_BOUNDS.maxLon) / 2;
    const centerLat = (PROJECT_BOUNDS.minLat + PROJECT_BOUNDS.maxLat) / 2;

    map = new ol.Map({
        target: 'mainMap',
        layers: [
            baseLayers.osm,
            baseLayers.satellite,
            baseLayers.dark,
            seamarkOverlay,
            trackLayer,
            drawLayer,
            gateLayer
        ],
        overlays: [popupOverlay],
        view: new ol.View({
            center: ol.proj.fromLonLat([centerLon, centerLat]),
            zoom: 10
        })
    });

    // 분석 범위 표시
    const extent = ol.proj.transformExtent(
        [PROJECT_BOUNDS.minLon, PROJECT_BOUNDS.minLat, PROJECT_BOUNDS.maxLon, PROJECT_BOUNDS.maxLat],
        'EPSG:4326', 'EPSG:3857'
    );
    const boundsFeature = new ol.Feature({
        geometry: ol.geom.Polygon.fromExtent(extent)
    });
    boundsFeature.setStyle(new ol.style.Style({
        fill: new ol.style.Fill({ color: 'rgba(0, 123, 255, 0.05)' }),
        stroke: new ol.style.Stroke({ color: '#007bff', width: 1, lineDash: [10, 5] })
    }));
    trackLayer.getSource().addFeature(boundsFeature);

    // 범위에 맞춰 줌
    map.getView().fit(extent, { padding: [30, 30, 30, 30] });

    // 클릭 이벤트 (항적 정보 팝업)
    map.on('click', function(evt) {
        const feature = map.forEachFeatureAtPixel(evt.pixel, f => f);
        if (feature && feature.get('type') === 'track') {
            const props = feature.getProperties();
            const lengthInfo = props.ship_length ? `<br>길이: ${props.ship_length}m` : '';
            document.getElementById('popup-content').innerHTML = `
                <strong>${props.ship_name || 'N/A'}</strong><br>
                MMSI: ${props.mmsi || 'N/A'}<br>
                선종: ${props.category_kr || '미분류'}${lengthInfo}
            `;
            popupOverlay.setPosition(evt.coordinate);
        } else {
            closePopup();
        }
    });

    // 마우스 좌표 표시 + 커서 변경
    map.on('pointermove', function(evt) {
        const hit = map.hasFeatureAtPixel(evt.pixel);
        map.getTargetElement().style.cursor = hit ? 'pointer' : '';

        const lonlat = ol.proj.toLonLat(evt.coordinate);
        const coordDisplay = document.getElementById('mouseCoords');
        if (coordDisplay) {
            coordDisplay.textContent = `위도: ${lonlat[1].toFixed(6)}, 경도: ${lonlat[0].toFixed(6)}`;
        }
    });
}

function closePopup() {
    popupOverlay.setPosition(undefined);
}

function loadTracks(shipTypes, startDate, endDate, minLength, maxLength) {
    // 선종 필터가 빈 배열이면 모든 트랙 제거 (아무것도 표시 안 함)
    if (Array.isArray(shipTypes) && shipTypes.length === 0) {
        const source = trackLayer.getSource();
        source.getFeatures().forEach(f => {
            if (f.get('type') === 'track') source.removeFeature(f);
        });
        return;
    }

    let url = `/api/data/${PROJECT_ID}/tracks`;
    const params = [];

    if (shipTypes && shipTypes.length > 0) {
        params.push(`ship_types=${shipTypes.join(',')}`);
    }
    if (startDate) params.push(`start_date=${startDate}`);
    if (endDate) params.push(`end_date=${endDate}`);
    if (minLength) params.push(`min_length=${minLength}`);
    if (maxLength) params.push(`max_length=${maxLength}`);
    if (params.length > 0) url += '?' + params.join('&');

    fetch(url)
        .then(r => r.json())
        .then(data => {
            const source = trackLayer.getSource();
            source.getFeatures().forEach(f => {
                if (f.get('type') === 'track') source.removeFeature(f);
            });

            if (!data.tracks) return;

            const interval = currentPointInterval || 1;

            data.tracks.forEach(track => {
                if (track.points.length < 2) return;

                let points = track.points;
                if (interval > 1) {
                    const filtered = [points[0]];
                    for (let i = interval; i < points.length; i += interval) {
                        filtered.push(points[i]);
                    }
                    if (filtered[filtered.length - 1] !== points[points.length - 1]) {
                        filtered.push(points[points.length - 1]);
                    }
                    points = filtered;
                }

                if (points.length < 2) return;

                const coords = points.map(p =>
                    ol.proj.fromLonLat([p.lon, p.lat])
                );

                const feature = new ol.Feature({
                    geometry: new ol.geom.LineString(coords),
                    type: 'track',
                    mmsi: track.mmsi,
                    ship_name: track.ship_name,
                    category: track.category,
                    category_kr: track.category_kr,
                    ship_length: track.ship_length,
                    color: getShipColor(track.category)
                });

                source.addFeature(feature);
            });
        });
}

function setLineWidth(width) {
    currentLineWidth = width;
    trackLayer.changed();
}

function setPointInterval(interval) {
    currentPointInterval = interval;
}

// === 지도에서 클릭으로 도형 그리기 (OpenLayers Draw) ===

function startMapDraw(geomType) {
    stopMapDraw();

    const shapeName = document.getElementById('drawShapeName').value.trim() || '도형';

    const hint = document.createElement('div');
    hint.id = 'mapDrawHint';
    hint.className = 'gate-draw-hint';
    const typeLabel = geomType === 'Polygon' ? '다각형' : '선';
    hint.innerHTML = `<i class="bi bi-cursor"></i> 지도에서 클릭하여 ${typeLabel}을 그리세요. 더블클릭으로 완료. <button class="btn btn-sm btn-light ms-2" onclick="stopMapDraw()">취소</button>`;
    document.getElementById('mainMap').appendChild(hint);

    currentDrawInteraction = new ol.interaction.Draw({
        source: drawLayer.getSource(),
        type: geomType
    });

    currentDrawInteraction.on('drawend', function(evt) {
        const feature = evt.feature;
        feature.set('type', 'user-draw');
        feature.set('name', shapeName);

        // 라벨 추가
        const geom = feature.getGeometry();
        let center;
        if (geomType === 'Polygon') {
            center = ol.extent.getCenter(geom.getExtent());
        } else {
            const coords = geom.getCoordinates();
            center = coords[Math.floor(coords.length / 2)];
        }

        const labelFeature = new ol.Feature({
            geometry: new ol.geom.Point(center),
            type: 'user-draw-label',
            name: shapeName
        });
        labelFeature.setStyle(new ol.style.Style({
            text: new ol.style.Text({
                text: shapeName,
                font: 'bold 12px sans-serif',
                fill: new ol.style.Fill({ color: '#00C853' }),
                stroke: new ol.style.Stroke({ color: '#fff', width: 3 }),
                offsetY: -12
            })
        }));
        drawLayer.getSource().addFeature(labelFeature);

        setTimeout(() => {
            stopMapDraw();
            updateDrawList();
        }, 100);
    });

    map.addInteraction(currentDrawInteraction);
}

function stopMapDraw() {
    if (currentDrawInteraction) {
        map.removeInteraction(currentDrawInteraction);
        currentDrawInteraction = null;
    }
    const hint = document.getElementById('mapDrawHint');
    if (hint) hint.remove();
}

// === 좌표 입력으로 선/다각형 그리기 ===

function addDrawShape() {
    const coordText = document.getElementById('drawCoordInput').value.trim();
    const shapeType = document.getElementById('drawShapeType').value;
    const shapeName = document.getElementById('drawShapeName').value.trim() || '도형';

    if (!coordText) {
        alert('좌표를 입력하세요.\n형식: 위도,경도 (줄바꿈으로 구분)');
        return;
    }

    const lines = coordText.split('\n').map(l => l.trim()).filter(l => l);
    const coords = [];
    for (const line of lines) {
        const parts = line.split(/[\s,]+/);
        if (parts.length >= 2) {
            const lat = parseFloat(parts[0]);
            const lon = parseFloat(parts[1]);
            if (!isNaN(lat) && !isNaN(lon)) {
                coords.push(ol.proj.fromLonLat([lon, lat]));
            }
        }
    }

    if (coords.length < 2) {
        alert('최소 2개의 유효한 좌표가 필요합니다.');
        return;
    }

    let feature;
    if (shapeType === 'polygon') {
        if (coords.length < 3) {
            alert('다각형은 최소 3개의 좌표가 필요합니다.');
            return;
        }
        coords.push(coords[0]);
        feature = new ol.Feature({
            geometry: new ol.geom.Polygon([coords]),
            type: 'user-draw',
            name: shapeName
        });
    } else {
        feature = new ol.Feature({
            geometry: new ol.geom.LineString(coords),
            type: 'user-draw',
            name: shapeName
        });
    }

    drawLayer.getSource().addFeature(feature);

    const center = shapeType === 'polygon'
        ? ol.extent.getCenter(feature.getGeometry().getExtent())
        : coords[Math.floor(coords.length / 2)];

    const labelFeature = new ol.Feature({
        geometry: new ol.geom.Point(center),
        type: 'user-draw-label',
        name: shapeName
    });
    labelFeature.setStyle(new ol.style.Style({
        text: new ol.style.Text({
            text: shapeName,
            font: 'bold 12px sans-serif',
            fill: new ol.style.Fill({ color: '#00C853' }),
            stroke: new ol.style.Stroke({ color: '#fff', width: 3 }),
            offsetY: -12
        })
    }));
    drawLayer.getSource().addFeature(labelFeature);

    map.getView().fit(feature.getGeometry().getExtent(), { padding: [50, 50, 50, 50], maxZoom: 15 });

    document.getElementById('drawCoordInput').value = '';
    document.getElementById('drawShapeName').value = '';
    updateDrawList();
}

function clearAllDrawings() {
    drawLayer.getSource().clear();
    updateDrawList();
}

function updateDrawList() {
    const listEl = document.getElementById('drawShapeList');
    if (!listEl) return;

    const features = drawLayer.getSource().getFeatures().filter(f => f.get('type') === 'user-draw');
    if (features.length === 0) {
        listEl.innerHTML = '<span class="text-muted small">도형이 없습니다.</span>';
        return;
    }

    listEl.innerHTML = '';
    features.forEach((f, idx) => {
        const name = f.get('name') || `도형 ${idx + 1}`;
        const geomType = f.getGeometry().getType() === 'Polygon' ? '다각형' : '선';
        const div = document.createElement('div');
        div.className = 'small d-flex justify-content-between align-items-center mb-1';
        div.innerHTML = `
            <span><i class="bi bi-${geomType === '다각형' ? 'pentagon' : 'dash-lg'}" style="color:#00C853"></i> ${name} (${geomType})</span>
            <button class="btn btn-sm btn-outline-danger py-0 px-1" onclick="removeDrawShape(${idx})"><i class="bi bi-x"></i></button>
        `;
        listEl.appendChild(div);
    });
}

function removeDrawShape(idx) {
    const features = drawLayer.getSource().getFeatures().filter(f => f.get('type') === 'user-draw');
    if (features[idx]) {
        const name = features[idx].get('name');
        drawLayer.getSource().removeFeature(features[idx]);
        drawLayer.getSource().getFeatures()
            .filter(f => f.get('type') === 'user-draw-label' && f.get('name') === name)
            .forEach(f => drawLayer.getSource().removeFeature(f));
        updateDrawList();
    }
}

// 초기화
document.addEventListener('DOMContentLoaded', function() {
    if (document.getElementById('mainMap')) {
        initMap();
        // loadTracks는 project.js의 applyFilter()에서 호출
    }
});
