/* Chart.js 차트 관리 */

let typeChart = null;

function initTypeChart() {
    const canvas = document.getElementById('typeChart');
    if (!canvas || !TYPE_STATS) return;

    const labels = TYPE_STATS.map(s => s.category_kr);
    const data = TYPE_STATS.map(s => s.ship_count);
    const colors = TYPE_STATS.map(s => getShipColor(s.category));

    typeChart = new Chart(canvas, {
        type: 'doughnut',
        data: {
            labels: labels,
            datasets: [{
                data: data,
                backgroundColor: colors,
                borderWidth: 1,
                borderColor: '#fff'
            }]
        },
        options: {
            responsive: true,
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: {
                        font: { size: 10 },
                        boxWidth: 12
                    }
                },
                tooltip: {
                    callbacks: {
                        label: function(context) {
                            return `${context.label}: ${context.parsed}척`;
                        }
                    }
                }
            }
        }
    });
}

// 6대 선종 그룹 색상
const SHIP_GROUP_COLORS = {
    '화물선': '#2196F3',
    '유조선': '#F44336',
    '어선': '#FF9800',
    '여객선': '#4CAF50',
    '예인선': '#9C27B0',
    '기타선': '#9E9E9E'
};

// 월별×선종별 통과척수 스택 바 차트
let monthTypeChartInstance = null;

function renderMonthTypeChart(canvasId, monthTypeStats) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;

    // 기존 차트 파괴
    if (monthTypeChartInstance) {
        monthTypeChartInstance.destroy();
        monthTypeChartInstance = null;
    }

    const mts = monthTypeStats;
    // 총합계 행 제외 (month === 0)
    const dataRows = mts.rows.filter(r => r.month !== 0);
    const labels = dataRows.map(r => `${r.month}월`);
    // 합계 컬럼 제외
    const groups = mts.columns.filter(c => c !== '합계');

    const datasets = groups.map(group => ({
        label: group,
        data: dataRows.map(r => r[group] || 0),
        backgroundColor: SHIP_GROUP_COLORS[group] || '#BDBDBD',
        borderWidth: 1,
        borderColor: '#fff'
    }));

    monthTypeChartInstance = new Chart(canvas, {
        type: 'bar',
        data: { labels, datasets },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: 'top',
                    labels: { font: { size: 11 }, boxWidth: 14 }
                },
                tooltip: {
                    callbacks: {
                        label: ctx => `${ctx.dataset.label}: ${ctx.parsed.y}척`
                    }
                }
            },
            scales: {
                x: {
                    stacked: true,
                    ticks: { font: { size: 11 } }
                },
                y: {
                    stacked: true,
                    beginAtZero: true,
                    title: { display: true, text: '척수', font: { size: 11 } },
                    ticks: {
                        stepSize: 1,
                        font: { size: 11 },
                        callback: v => Number.isInteger(v) ? v : ''
                    }
                }
            }
        }
    });
}

// 통항 분포 (Lateral Distribution) 차트
let lateralChartInstance = null;

function renderLateralDistChart(canvasId, segmentFlow) {
    const canvas = document.getElementById(canvasId);
    if (!canvas || !segmentFlow || !segmentFlow.segments) return;

    if (lateralChartInstance) {
        lateralChartInstance.destroy();
        lateralChartInstance = null;
    }

    const sf = segmentFlow;
    const labels = sf.segments.map((_, i) => {
        const from = i * sf.segment_size;
        return `${from}m`;
    });

    const fwdData = sf.segments.map(s => s.forward);
    const revData = sf.segments.map(s => s.reverse);

    lateralChartInstance = new Chart(canvas, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [
                {
                    label: '정방향',
                    data: fwdData,
                    backgroundColor: 'rgba(33, 150, 243, 0.6)',
                    borderColor: '#2196F3',
                    borderWidth: 1
                },
                {
                    label: '역방향',
                    data: revData,
                    backgroundColor: 'rgba(244, 67, 54, 0.6)',
                    borderColor: '#F44336',
                    borderWidth: 1
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: 'top',
                    labels: { font: { size: 11 }, boxWidth: 14 }
                },
                title: {
                    display: true,
                    text: `Lateral Distribution (${sf.segment_size}m segments)`,
                    font: { size: 13 }
                },
                tooltip: {
                    callbacks: {
                        label: ctx => `${ctx.dataset.label}: ${ctx.parsed.y}회`
                    }
                }
            },
            scales: {
                x: {
                    title: {
                        display: true,
                        text: '게이트라인 위치 (m)',
                        font: { size: 11 }
                    },
                    ticks: {
                        font: { size: 8 },
                        maxRotation: 90,
                        autoSkip: true,
                        maxTicksLimit: 20
                    }
                },
                y: {
                    beginAtZero: true,
                    title: {
                        display: true,
                        text: '통과 횟수',
                        font: { size: 11 }
                    },
                    ticks: {
                        stepSize: 1,
                        font: { size: 11 },
                        callback: v => Number.isInteger(v) ? v : ''
                    }
                }
            }
        }
    });
}

document.addEventListener('DOMContentLoaded', function() {
    if (document.getElementById('typeChart')) {
        initTypeChart();
    }
});
