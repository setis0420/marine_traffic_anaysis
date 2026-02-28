/* 공통 유틸리티 */

// 선종별 색상 맵
const SHIP_TYPE_COLORS = {
    'Cargo': '#2196F3',
    'Tanker': '#F44336',
    'Passenger': '#4CAF50',
    'Fishing': '#FF9800',
    'Tug': '#9C27B0',
    'Towing': '#9C27B0',
    'HSC': '#00BCD4',
    'Pilot': '#607D8B',
    'SAR': '#E91E63',
    'Military': '#795548',
    'Sailing': '#8BC34A',
    'Pleasure': '#CDDC39',
    'Dredging': '#FF5722',
    'WIG': '#3F51B5',
    'Other': '#9E9E9E',
    'Unknown': '#BDBDBD'
};

function getShipColor(category) {
    return SHIP_TYPE_COLORS[category] || '#9E9E9E';
}

// 숫자 포맷
function formatNumber(num) {
    return num ? num.toLocaleString() : '0';
}

// API 호출 헬퍼
async function apiCall(url, options = {}) {
    try {
        const response = await fetch(url, options);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('API Error:', error);
        return null;
    }
}
