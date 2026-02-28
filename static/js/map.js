/* OpenLayers 지도 관리 */

let map, trackLayer, gateLayer, popupOverlay;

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

    // 항적 레이어
    trackLayer = new ol.layer.Vector({
        source: new ol.source.Vector(),
        style: function(feature) {
            const color = feature.get('color') || '#2196F3';
            return new ol.style.Style({
                stroke: new ol.style.Stroke({
                    color: color,
                    width: 2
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

    // 프로젝트 범위 중심점 계산
    const centerLon = (PROJECT_BOUNDS.minLon + PROJECT_BOUNDS.maxLon) / 2;
    const centerLat = (PROJECT_BOUNDS.minLat + PROJECT_BOUNDS.maxLat) / 2;

    map = new ol.Map({
        target: 'mainMap',
        layers: [
            new ol.layer.Tile({ source: new ol.source.OSM() }),
            trackLayer,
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
            document.getElementById('popup-content').innerHTML = `
                <strong>${props.ship_name || 'N/A'}</strong><br>
                MMSI: ${props.mmsi || 'N/A'}<br>
                선종: ${props.category_kr || '미분류'}
            `;
            popupOverlay.setPosition(evt.coordinate);
        } else {
            closePopup();
        }
    });

    // 커서 변경
    map.on('pointermove', function(evt) {
        const hit = map.hasFeatureAtPixel(evt.pixel);
        map.getTargetElement().style.cursor = hit ? 'pointer' : '';
    });
}

function closePopup() {
    popupOverlay.setPosition(undefined);
}

function loadTracks(shipTypes) {
    let url = `/api/data/${PROJECT_ID}/tracks`;
    if (shipTypes && shipTypes.length > 0) {
        url += `?ship_types=${shipTypes.join(',')}`;
    }

    fetch(url)
        .then(r => r.json())
        .then(data => {
            const source = trackLayer.getSource();
            // 범위 피처만 남기고 삭제
            const features = source.getFeatures().filter(f => !f.get('type'));
            source.getFeatures().forEach(f => {
                if (f.get('type') === 'track') source.removeFeature(f);
            });

            if (!data.tracks) return;

            data.tracks.forEach(track => {
                if (track.points.length < 2) return;

                const coords = track.points.map(p =>
                    ol.proj.fromLonLat([p.lon, p.lat])
                );

                const feature = new ol.Feature({
                    geometry: new ol.geom.LineString(coords),
                    type: 'track',
                    mmsi: track.mmsi,
                    ship_name: track.ship_name,
                    category: track.category,
                    category_kr: track.category_kr,
                    color: getShipColor(track.category)
                });

                source.addFeature(feature);
            });
        });
}

// 초기화
document.addEventListener('DOMContentLoaded', function() {
    if (document.getElementById('mainMap')) {
        initMap();
        loadTracks();
    }
});
