const socket = io();

function setYear() {
  const yearEl = document.getElementById('year');
  if (yearEl) {
    yearEl.textContent = new Date().getFullYear();
  }
}

let totalRequests = 0;
let totalBytes = 0;
const domains = {};
const chartData = { time: [], http: [], https: [] };
let chart;

function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

let lastHttpCount = 0;
let lastHttpsCount = 0;

socket.on('packet', (data) => {
  if (data.type === 'HTTP') lastHttpCount++;
  else if (data.type === 'HTTPS') lastHttpsCount++;
});

function initDashboard() {
  const logsEl = document.getElementById('logs');
  const totalRequestsEl = document.getElementById('totalRequests');
  const totalDataEl = document.getElementById('totalData');
  const topDomainsListEl = document.getElementById('topDomainsList');
  
  if (logsEl) logsEl.innerHTML = ''; // clear waiting text

  const ctx = document.getElementById('trafficChart')?.getContext('2d');
  if (ctx) {
    chart = new Chart(ctx, {
      type: 'line',
      data: {
        labels: chartData.time,
        datasets: [
          { label: 'HTTP Req/s', data: chartData.http, borderColor: '#3b82f6', backgroundColor: 'rgba(59, 130, 246, 0.1)', fill: true, tension: 0.3 },
          { label: 'HTTPS Req/s', data: chartData.https, borderColor: '#10b981', backgroundColor: 'rgba(16, 185, 129, 0.1)', fill: true, tension: 0.3 }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 0 },
        scales: {
          x: { display: true },
          y: { beginAtZero: true, suggestedMax: 5 }
        }
      }
    });

    setInterval(() => {
      chartData.time.push(new Date().toLocaleTimeString('en-US', { hour12: false }));
      chartData.http.push(lastHttpCount / 2); // items per ~2s
      chartData.https.push(lastHttpsCount / 2);
      
      lastHttpCount = 0;
      lastHttpsCount = 0;
      
      if (chartData.time.length > 20) {
        chartData.time.shift();
        chartData.http.shift();
        chartData.https.shift();
      }
      chart.update();
    }, 2000);
  }

  socket.on('bandwidth-update', (bytes) => {
    totalBytes += bytes;
    if (totalDataEl) totalDataEl.textContent = formatBytes(totalBytes);
  });

  socket.on('packet', (data) => {
    totalRequests++;
    
    let domainStr = "";
    try {
      if (data.type === 'HTTPS') {
        domainStr = data.host;
      } else if (data.url) {
        let cleanUrl = data.url.startsWith('http') ? data.url : 'http://' + data.url;
        domainStr = new URL(cleanUrl).hostname;
      }
    } catch(e) {}
    
    if (domainStr) {
      domains[domainStr] = (domains[domainStr] || 0) + 1;
    }

    if (totalRequestsEl) totalRequestsEl.textContent = totalRequests;
    if (totalDataEl) totalDataEl.textContent = formatBytes(totalBytes);

    if (logsEl) {
      const log = document.createElement('li');
      log.className = 'log-item';
      
      const methodStr = data.method ? `<span class="badge ${data.method.toLowerCase()}">${data.method}</span>` : '';
      const sizeStr = data.size ? `<span class="size">${formatBytes(data.size)}</span>` : '';
      
      const targetStr = data.url || data.host || 'Unknown';
      const truncatedTarget = targetStr.substring(0, 45) + (targetStr.length > 45 ? '...' : '');

      log.innerHTML = `
        <div class="log-info">
          <span class="type-${data.type.toLowerCase()}">${data.type}</span>
          ${methodStr}
          <strong title="${targetStr}">${truncatedTarget}</strong>
        </div>
        ${sizeStr}
      `;
      logsEl.prepend(log);

      if (logsEl.children.length > 100) {
        logsEl.removeChild(logsEl.lastChild);
      }
    }

    if (topDomainsListEl) updateTopDomains(topDomainsListEl);
  });
}

function updateTopDomains(listEl) {
  const sorted = Object.entries(domains).sort((a,b) => b[1] - a[1]).slice(0, 5);
  if (sorted.length === 0) return;
  listEl.innerHTML = '';
  sorted.forEach(([domain, count]) => {
    const li = document.createElement('li');
    li.innerHTML = `<span>${domain}</span><span class="size">${count} req</span>`;
    listEl.appendChild(li);
  });
}

document.addEventListener('DOMContentLoaded', () => {
  setYear();
  const page = document.body.getAttribute('data-page');
  if (page === 'dashboard') {
    initDashboard();
  }
});
