/* 프로젝트 상세 페이지 관리 */

const FILTER_STORAGE_KEY = `filter_${PROJECT_ID}`;

// === 2레벨 선종 필터 ===

function toggleGroup(groupId) {
    const body = document.getElementById(groupId);
    const arrow = document.getElementById('arrow_' + groupId);
    if (!body) return;
    body.classList.toggle('d-none');
    if (arrow) arrow.classList.toggle('collapsed');
}

function toggleGroupCheck(groupCheckbox) {
    const groupId = groupCheckbox.dataset.group;
    const checks = document.querySelectorAll(`.ship-type-check[data-group="${groupId}"]`);
    checks.forEach(cb => { cb.checked = groupCheckbox.checked; });
    applyFilter();
}

function syncGroupCheckboxes() {
    document.querySelectorAll('.ship-group-check').forEach(groupCb => {
        const groupId = groupCb.dataset.group;
        const checks = document.querySelectorAll(`.ship-type-check[data-group="${groupId}"]`);
        const allChecked = Array.from(checks).every(cb => cb.checked);
        const someChecked = Array.from(checks).some(cb => cb.checked);
        groupCb.checked = allChecked;
        groupCb.indeterminate = someChecked && !allChecked;
    });
}

function toggleAllTypes(checkbox) {
    document.querySelectorAll('.ship-type-check').forEach(cb => {
        cb.checked = checkbox.checked;
    });
    document.querySelectorAll('.ship-group-check').forEach(cb => {
        cb.checked = checkbox.checked;
        cb.indeterminate = false;
    });
    applyFilter();
}

// === 필터 적용 ===

function applyFilter() {
    const selected = [];
    document.querySelectorAll('.ship-type-check:checked').forEach(cb => {
        selected.push(cb.value);
    });

    const startDateEl = document.getElementById('filterStartDate');
    const endDateEl = document.getElementById('filterEndDate');
    const startDate = startDateEl ? startDateEl.value : '';
    const endDate = endDateEl ? endDateEl.value : '';

    const minLengthEl = document.getElementById('filterMinLength');
    const maxLengthEl = document.getElementById('filterMaxLength');
    const minLength = minLengthEl && minLengthEl.value ? minLengthEl.value : '';
    const maxLength = maxLengthEl && maxLengthEl.value ? maxLengthEl.value : '';

    loadTracks(selected, startDate, endDate, minLength, maxLength);

    // 전체 선택 체크박스 동기화
    const allCheckboxes = document.querySelectorAll('.ship-type-check');
    const selectAllEl = document.getElementById('selectAll');
    if (selectAllEl) {
        selectAllEl.checked = selected.length === allCheckboxes.length;
        selectAllEl.indeterminate = selected.length > 0 && selected.length < allCheckboxes.length;
    }

    syncGroupCheckboxes();
    saveFilterState();

    // 게이트라인 통계도 필터 반영
    if (document.getElementById('gateLineList') && typeof loadGateLines === 'function') {
        loadGateLines();
    }
}

// === 길이 필터 ===

function setLengthFilter(min, max) {
    const minEl = document.getElementById('filterMinLength');
    const maxEl = document.getElementById('filterMaxLength');
    if (minEl) minEl.value = min;
    if (maxEl) maxEl.value = max;
    applyFilter();
}

// === 표시 설정 ===

function onLineWidthChange(value) {
    const label = document.getElementById('lineWidthLabel');
    if (label) label.textContent = value + 'px';
    setLineWidth(Number(value));
    saveFilterState();
}

function onPointIntervalChange(value) {
    const label = document.getElementById('pointIntervalLabel');
    if (label) label.textContent = value == 1 ? '전체 표시' : value + '개마다';
    setPointInterval(Number(value));
    applyFilter();
}

// === 레이어 설정 ===

function applyS57Wms() {
    const url = document.getElementById('s57WmsUrl').value;
    setS57WmsUrl(url);
    saveFilterState();
}

function onBaseLayerChange(key) {
    switchBaseLayer(key);
    saveFilterState();
}

function onSeamarkChange(checked) {
    toggleSeamarkOverlay(checked);
    saveFilterState();
}

// === 이미지 오버레이 ===

function fillProjectBounds() {
    document.getElementById('imgMinLat').value = PROJECT_BOUNDS.minLat;
    document.getElementById('imgMaxLat').value = PROJECT_BOUNDS.maxLat;
    document.getElementById('imgMinLon').value = PROJECT_BOUNDS.minLon;
    document.getElementById('imgMaxLon').value = PROJECT_BOUNDS.maxLon;
}

function uploadImageOverlay() {
    const fileEl = document.getElementById('imageOverlayFile');
    const file = fileEl.files[0];
    if (!file) { alert('이미지 파일을 선택하세요.'); return; }

    const minLat = parseFloat(document.getElementById('imgMinLat').value);
    const maxLat = parseFloat(document.getElementById('imgMaxLat').value);
    const minLon = parseFloat(document.getElementById('imgMinLon').value);
    const maxLon = parseFloat(document.getElementById('imgMaxLon').value);

    if (isNaN(minLat) || isNaN(maxLat) || isNaN(minLon) || isNaN(maxLon)) {
        alert('위경도 범위를 모두 입력하세요.');
        return;
    }

    const name = document.getElementById('imageOverlayName').value.trim();

    const formData = new FormData();
    formData.append('file', file);
    formData.append('name', name);
    formData.append('min_lat', minLat);
    formData.append('max_lat', maxLat);
    formData.append('min_lon', minLon);
    formData.append('max_lon', maxLon);

    fetch(`/project/${PROJECT_ID}/image-overlay`, { method: 'POST', body: formData })
        .then(r => r.json())
        .then(data => {
            if (data.error) { alert(data.error); return; }
            addImageOverlay(data.id, data.url, data.min_lon, data.min_lat, data.max_lon, data.max_lat, data.opacity, data.visible);
            renderImageOverlayList();
            // 입력 초기화
            fileEl.value = '';
            document.getElementById('imageOverlayName').value = '';
        });
}

function loadImageOverlays() {
    fetch(`/project/${PROJECT_ID}/image-overlays`)
        .then(r => r.json())
        .then(overlays => {
            overlays.forEach(ov => {
                addImageOverlay(ov.id, ov.url, ov.min_lon, ov.min_lat, ov.max_lon, ov.max_lat, ov.opacity, ov.visible);
            });
            renderImageOverlayList();
        });
}

function deleteImageOverlayItem(id) {
    if (!confirm('이미지 오버레이를 삭제하시겠습니까?')) return;
    fetch(`/project/${PROJECT_ID}/image-overlay/${id}`, { method: 'DELETE' })
        .then(r => r.json())
        .then(() => {
            removeImageOverlay(id);
            renderImageOverlayList();
        });
}

function onImageOverlayToggle(id, checked) {
    toggleImageOverlay(id, checked);
    fetch(`/project/${PROJECT_ID}/image-overlay/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visible: checked })
    });
}

function onImageOverlayOpacity(id, value) {
    const opacity = parseFloat(value);
    setImageOverlayOpacity(id, opacity);
    fetch(`/project/${PROJECT_ID}/image-overlay/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ opacity: opacity })
    });
}

function renderImageOverlayList() {
    const listEl = document.getElementById('imageOverlayList');
    if (!listEl) return;

    const ids = Object.keys(imageOverlays);
    if (ids.length === 0) {
        listEl.innerHTML = '';
        return;
    }

    // 서버에서 목록 다시 조회하여 이름 표시
    fetch(`/project/${PROJECT_ID}/image-overlays`)
        .then(r => r.json())
        .then(overlays => {
            listEl.innerHTML = '';
            overlays.forEach(ov => {
                const div = document.createElement('div');
                div.className = 'small d-flex align-items-center gap-1 mb-1 p-1 bg-light rounded';
                const checked = ov.visible ? 'checked' : '';
                const isAdjusting = adjustState && adjustState.id === ov.id;
                div.innerHTML = `
                    <input type="checkbox" ${checked} onchange="onImageOverlayToggle(${ov.id}, this.checked)" title="표시/숨기기">
                    <span class="text-truncate flex-fill" style="max-width:70px;" title="${ov.name}">${ov.name}</span>
                    <input type="range" min="0" max="1" step="0.1" value="${ov.opacity}" style="width:40px;"
                           oninput="onImageOverlayOpacity(${ov.id}, this.value)" title="투명도">
                    <button class="btn btn-sm ${isAdjusting ? 'btn-primary' : 'btn-outline-secondary'} py-0 px-1"
                            onclick="startAdjustImageOverlay(${ov.id})" title="위치 조정">
                        <i class="bi bi-arrows-move"></i>
                    </button>
                    <button class="btn btn-sm btn-outline-danger py-0 px-1" onclick="deleteImageOverlayItem(${ov.id})"><i class="bi bi-x"></i></button>
                `;
                listEl.appendChild(div);
            });
        });
}

// === 기간 필터 초기화 ===

function resetDateFilter() {
    const startDateEl = document.getElementById('filterStartDate');
    const endDateEl = document.getElementById('filterEndDate');
    if (startDateEl) startDateEl.value = startDateEl.min;
    if (endDateEl) endDateEl.value = endDateEl.max;
    applyFilter();
}

// === 필터 상태 저장/복원 (localStorage) ===

function saveFilterState() {
    const state = {};

    // 선종 체크박스
    state.shipTypes = [];
    document.querySelectorAll('.ship-type-check').forEach(cb => {
        if (cb.checked) state.shipTypes.push(cb.value);
    });

    // 기간
    const startEl = document.getElementById('filterStartDate');
    const endEl = document.getElementById('filterEndDate');
    if (startEl) state.startDate = startEl.value;
    if (endEl) state.endDate = endEl.value;

    // 길이
    const minLenEl = document.getElementById('filterMinLength');
    const maxLenEl = document.getElementById('filterMaxLength');
    if (minLenEl) state.minLength = minLenEl.value;
    if (maxLenEl) state.maxLength = maxLenEl.value;

    // 표시 설정
    const lwEl = document.getElementById('lineWidthRange');
    const piEl = document.getElementById('pointIntervalRange');
    if (lwEl) state.lineWidth = lwEl.value;
    if (piEl) state.pointInterval = piEl.value;

    // 레이어 설정
    state.baseLayer = currentBaseLayerKey || 'osm';
    const seamarkEl = document.getElementById('seamarkToggle');
    if (seamarkEl) state.seamarkOn = seamarkEl.checked;
    const s57UrlEl = document.getElementById('s57WmsUrl');
    const s57LayersEl = document.getElementById('s57WmsLayers');
    if (s57UrlEl) state.s57WmsUrl = s57UrlEl.value;
    if (s57LayersEl) state.s57WmsLayers = s57LayersEl.value;

    try {
        localStorage.setItem(FILTER_STORAGE_KEY, JSON.stringify(state));
    } catch (e) {}
}

function restoreFilterState() {
    let state;
    try {
        state = JSON.parse(localStorage.getItem(FILTER_STORAGE_KEY));
    } catch (e) {}
    if (!state) return false;

    // 선종 체크박스
    if (state.shipTypes) {
        document.querySelectorAll('.ship-type-check').forEach(cb => {
            cb.checked = state.shipTypes.includes(cb.value);
        });
        syncGroupCheckboxes();
        const allCheckboxes = document.querySelectorAll('.ship-type-check');
        const selectAllEl = document.getElementById('selectAll');
        if (selectAllEl) {
            const checkedCount = state.shipTypes.length;
            selectAllEl.checked = checkedCount === allCheckboxes.length;
            selectAllEl.indeterminate = checkedCount > 0 && checkedCount < allCheckboxes.length;
        }
    }

    // 기간
    const startEl = document.getElementById('filterStartDate');
    const endEl = document.getElementById('filterEndDate');
    if (state.startDate && startEl) startEl.value = state.startDate;
    if (state.endDate && endEl) endEl.value = state.endDate;

    // 길이
    const minLenEl = document.getElementById('filterMinLength');
    const maxLenEl = document.getElementById('filterMaxLength');
    if (state.minLength && minLenEl) minLenEl.value = state.minLength;
    if (state.maxLength && maxLenEl) maxLenEl.value = state.maxLength;

    // 표시 설정
    if (state.lineWidth) {
        const lwEl = document.getElementById('lineWidthRange');
        if (lwEl) {
            lwEl.value = state.lineWidth;
            onLineWidthChange(state.lineWidth);
        }
    }
    if (state.pointInterval) {
        const piEl = document.getElementById('pointIntervalRange');
        if (piEl) {
            piEl.value = state.pointInterval;
            const label = document.getElementById('pointIntervalLabel');
            if (label) label.textContent = state.pointInterval + '개마다';
            setPointInterval(Number(state.pointInterval));
        }
    }

    // 레이어 설정 복원
    if (state.baseLayer) {
        switchBaseLayer(state.baseLayer);
    }
    if (state.seamarkOn) {
        const seamarkEl = document.getElementById('seamarkToggle');
        if (seamarkEl) {
            seamarkEl.checked = true;
            toggleSeamarkOverlay(true);
        }
    }
    if (state.s57WmsUrl) {
        const s57UrlEl = document.getElementById('s57WmsUrl');
        if (s57UrlEl) s57UrlEl.value = state.s57WmsUrl;
        const s57LayersEl = document.getElementById('s57WmsLayers');
        if (s57LayersEl && state.s57WmsLayers) s57LayersEl.value = state.s57WmsLayers;
        if (state.s57WmsUrl.trim()) {
            setS57WmsUrl(state.s57WmsUrl);
        }
    }

    return true;
}

// === 초기화 ===

document.addEventListener('DOMContentLoaded', function() {
    // 선종 체크박스 변경 시 필터 적용
    document.querySelectorAll('.ship-type-check').forEach(cb => {
        cb.addEventListener('change', applyFilter);
    });

    // 그룹 접기 초기화 (기본 접힌 상태) - Bootstrap d-none 클래스 사용
    document.querySelectorAll('.ship-group-body').forEach(body => {
        body.classList.add('d-none');
    });
    document.querySelectorAll('.ship-group-arrow').forEach(arrow => {
        arrow.classList.add('collapsed');
    });

    // 저장된 필터 복원
    restoreFilterState();

    // 초기 데이터 로드 (필터 상태 반영)
    applyFilter();

    // 이미지 오버레이 로드
    loadImageOverlays();
});
