const express = require('express');
const http = require('http');
const path = require('path');
const socketIo = require('socket.io');
const httpProxy = require('http-proxy');
const net = require('net');

const app = express();

// Serve static frontend from /public
const publicPath = path.join(__dirname, '..', 'public');
app.use(express.static(publicPath));

app.get('/', (req, res) => {
  res.redirect('/dashboard');
});

app.get('/dashboard', (req, res) => {
  res.sendFile(path.join(publicPath, 'dashboard.html'));
});

const proxy = httpProxy.createProxyServer({});

// Track all bytes globally (HTTP + HTTPS)
let globalDataCounter = 0;

proxy.on('error', (err, req, res) => {
  if (res && res.writeHead && !res.headersSent) {
    res.writeHead(502, { 'Content-Type': 'text/plain' });
    res.end('Bad Gateway');
  }
});

// Capture HTTP Response bytes from the proxy
proxy.on('proxyRes', (proxyRes, req, res) => {
  proxyRes.on('data', chunk => {
    globalDataCounter += chunk.length;
  });
});

const server = http.createServer((req, res) => {
  const isProxyRequest = req.url.startsWith('http://');

  let totalSize = 0;
  
  if (isProxyRequest) {
    req.on('data', chunk => {
      totalSize += chunk.length;
      globalDataCounter += chunk.length;
    });

    req.on('end', () => {
      if (io) {
        io.emit('packet', {
          type: 'HTTP',
          method: req.method,
          url: req.url,
          size: totalSize,
          timestamp: Date.now()
        });
      }
    });

    // Proxy the request
    proxy.web(req, res, { target: req.url, changeOrigin: false });
  } else {
    app(req, res);
  }
});

const io = socketIo(server, {
  cors: { origin: '*' },
});

// Periodically send a bandwidth update to save socket overhead
setInterval(() => {
  if (globalDataCounter > 0 && io) {
    io.emit('bandwidth-update', globalDataCounter);
    globalDataCounter = 0;
  }
}, 1000);

io.on('connection', (socket) => {
  console.log(`Dashboard connected: ${socket.id}`);
  socket.on('disconnect', () => {
    console.log(`Dashboard disconnected: ${socket.id}`);
  });
});

server.on('connect', (req, clientSocket, head) => {
  const [hostname, portStr] = (req.url || '').split(':');
  const port = portStr ? parseInt(portStr, 10) : 443;

  if (io) {
    io.emit('packet', {
      type: 'HTTPS',
      method: 'CONNECT',
      host: hostname,
      port: port,
      timestamp: Date.now()
    });
  }

  const serverSocket = net.connect(port, hostname, () => {
    clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    serverSocket.write(head);
    
    // Pipe traffic bilaterally
    serverSocket.pipe(clientSocket);
    clientSocket.pipe(serverSocket);
  });
  
  // Track HTTPS bandwidth
  clientSocket.on('data', chunk => {
    globalDataCounter += chunk.length;
  });
  serverSocket.on('data', chunk => {
    globalDataCounter += chunk.length;
  });

  serverSocket.on('error', (err) => {
    clientSocket.end();
  });

  clientSocket.on('error', (err) => {
    serverSocket.end();
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Proxy Gateway & Dashboard running on http://localhost:${PORT}`);
});

module.exports = { app, server };
