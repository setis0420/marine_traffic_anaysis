/* 프로젝트 상세 페이지 관리 */

function toggleAllTypes(checkbox) {
    document.querySelectorAll('.ship-type-check').forEach(cb => {
        cb.checked = checkbox.checked;
    });
}

function applyFilter() {
    const selected = [];
    document.querySelectorAll('.ship-type-check:checked').forEach(cb => {
        selected.push(cb.value);
    });
    loadTracks(selected);
    loadShipTable(selected);
}

function loadShipTable(shipTypes) {
    let url = `/api/data/${PROJECT_ID}/ships`;

    fetch(url)
        .then(r => r.json())
        .then(data => {
            const tbody = document.getElementById('shipTableBody');
            tbody.innerHTML = '';

            if (!data.ships) return;

            let ships = data.ships;
            if (shipTypes && shipTypes.length > 0) {
                ships = ships.filter(s => shipTypes.includes(s.category));
            }

            ships.forEach(ship => {
                const tr = document.createElement('tr');
                tr.className = 'ship-row';
                tr.dataset.mmsi = ship.mmsi || '';
                tr.dataset.name = (ship.ship_name || '').toLowerCase();
                tr.innerHTML = `
                    <td>${ship.mmsi || '-'}</td>
                    <td>${ship.ship_name || '-'}</td>
                    <td>
                        <span class="ship-type-dot" data-category="${ship.category || ''}"></span>
                        ${ship.category_kr || '미분류'}
                    </td>
                    <td>${formatNumber(ship.point_count)}</td>
                    <td>${ship.first_seen || '-'}</td>
                    <td>${ship.last_seen || '-'}</td>
                    <td>
                        <button class="btn btn-sm btn-outline-primary py-0 px-1"
                                onclick="focusShip('${ship.mmsi}')" title="지도에서 보기">
                            <i class="bi bi-geo-alt"></i>
                        </button>
                    </td>
                `;
                tbody.appendChild(tr);
            });
        });
}

function filterShipTable() {
    const query = document.getElementById('shipSearch').value.toLowerCase();
    document.querySelectorAll('.ship-row').forEach(row => {
        const mmsi = row.dataset.mmsi;
        const name = row.dataset.name;
        if (mmsi.includes(query) || name.includes(query)) {
            row.style.display = '';
        } else {
            row.style.display = 'none';
        }
    });
}

function focusShip(mmsi) {
    // 해당 선박의 항적을 지도에서 찾아 줌
    const features = trackLayer.getSource().getFeatures();
    const shipFeature = features.find(f => f.get('mmsi') === mmsi);
    if (shipFeature) {
        const extent = shipFeature.getGeometry().getExtent();
        map.getView().fit(extent, { padding: [50, 50, 50, 50], maxZoom: 14 });

        // 하이라이트
        shipFeature.setStyle(new ol.style.Style({
            stroke: new ol.style.Stroke({
                color: '#FFD700',
                width: 4
            })
        }));

        // 3초 후 원래 스타일 복원
        setTimeout(() => {
            shipFeature.setStyle(null);
        }, 3000);
    }
}

// 초기화
document.addEventListener('DOMContentLoaded', function() {
    if (document.getElementById('shipTableBody')) {
        loadShipTable();
    }
});
