// Serves the demo apps, two plain WebSocket endpoints and a socket.io server.
// GET /stats reports what reached this server, so the specs can show whether
// traffic was mocked in the page or passed through. POST /stats resets it.
const fs = require('fs')
const http = require('http')
const path = require('path')
const minimist = require('minimist')
const { Server: SocketIoServer } = require('socket.io')
const { WebSocketServer } = require('ws')

const port = minimist(process.argv.slice(2)).port
const publicDir = path.join(__dirname, 'public')

const emptyStats = () => ({ liveConnections: 0, liveReceived: [], ioConnections: 0 })

let stats = emptyStats()

const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, `http://localhost:${port}`)

  if (pathname === '/stats') {
    if (req.method === 'POST') {
      stats = emptyStats()
    }

    res.writeHead(200, { 'content-type': 'application/json' })

    return res.end(JSON.stringify(stats))
  }

  const filePath = path.join(publicDir, pathname === '/' ? 'index.html' : pathname)

  if (!filePath.startsWith(publicDir) || !fs.existsSync(filePath)) {
    res.writeHead(404)

    return res.end('not found')
  }

  res.writeHead(200, { 'content-type': filePath.endsWith('.js') ? 'text/javascript' : 'text/html' })
  fs.createReadStream(filePath).pipe(res)
})

const live = new WebSocketServer({ noServer: true })
const other = new WebSocketServer({ noServer: true })

live.on('connection', (socket) => {
  stats.liveConnections++
  socket.send(JSON.stringify({ type: 'welcome', from: 'real-server' }))

  socket.on('message', (raw, isBinary) => {
    const message = isBinary ? `<binary ${raw.length}>` : raw.toString()

    stats.liveReceived.push(message)

    if (message === 'subscribe:prices') {
      socket.send(JSON.stringify({ type: 'price', value: 100 }))
    }

    if (message === 'ping') {
      socket.send('pong-from-server')
    }
  })
})

other.on('connection', (socket) => {
  socket.send('hello-from-other')
})

// Default socket.io settings: the client starts on HTTP long-polling, then
// upgrades to a WebSocket. socket.io also serves its browser client at
// /socket.io/socket.io.js.
const io = new SocketIoServer(server)

io.on('connection', (socket) => {
  stats.ioConnections++
  socket.emit('welcome', { from: 'real-server' })

  let ticker

  socket.on('subscribe', () => {
    clearInterval(ticker)
    ticker = setInterval(() => socket.emit('price', { value: 100 }), 100)
  })

  socket.on('ping-server', (ack) => ack('pong-from-server'))
  socket.on('disconnect', () => clearInterval(ticker))
})

server.on('upgrade', (req, socket, head) => {
  const { pathname } = new URL(req.url, `http://localhost:${port}`)

  // socket.io handles its own upgrades.
  if (pathname.startsWith('/socket.io/')) return

  const wss = { '/live': live, '/other': other }[pathname]

  if (!wss) {
    return socket.destroy()
  }

  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req))
})

server.listen(port)
