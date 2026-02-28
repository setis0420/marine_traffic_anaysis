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

document.addEventListener('DOMContentLoaded', function() {
    if (document.getElementById('typeChart')) {
        initTypeChart();
    }
});
