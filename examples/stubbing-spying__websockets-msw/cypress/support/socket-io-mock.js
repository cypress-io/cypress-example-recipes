// A socket.io server mock built from MSW handlers.
//
// socket.io's default client starts on HTTP long-polling and then upgrades to
// a WebSocket, so the mock answers both: MSW `http` handlers serve polling and
// a `ws` handler serves the upgraded socket. Only the root namespace, text
// payloads and Engine.IO v4 (socket.io 3+) are handled, and it sends no
// heartbeats, so a client disconnects after about 45 seconds.
const RECORD_SEPARATOR = '\x1e'
const TEXT = { headers: { 'content-type': 'text/plain; charset=UTF-8' } }
const HANDSHAKE = { sid: 'mock-engine-id', upgrades: ['websocket'], pingInterval: 25000, pingTimeout: 20000, maxPayload: 1e6 }

export class SocketIoMock {
  constructor () {
    this.received = []
    this._handlers = {}
    this._client = null
    this._toApp = []
    this._pollWaiters = []
    this._state = 'polling'
  }

  // Send an event to the app, as the server would.
  emit (event, ...args) {
    this._sendPacket(`42${JSON.stringify([event, ...args])}`)

    return this
  }

  // Handle an event from the app. An acknowledgement callback, when the app
  // asks for one, is passed as the last argument.
  on (event, handler) {
    this._handlers[event] = (this._handlers[event] || []).concat(handler)

    return this
  }

  // The MSW handlers for a socket.io server at `origin`, such as
  // 'http://localhost:3456'.
  handlers ({ http, ws, HttpResponse }, origin) {
    const url = `${origin}/socket.io/`

    return [
      http.post(url, async ({ request }) => {
        const body = await request.text()

        body.split(RECORD_SEPARATOR).forEach((packet) => this._fromApp(packet))

        return new HttpResponse('ok', TEXT)
      }),
      http.get(url, async ({ request }) => {
        const params = new URL(request.url).searchParams

        if (params.get('transport') !== 'polling') return undefined

        if (!params.get('sid')) return new HttpResponse(`0${JSON.stringify(HANDSHAKE)}`, TEXT)

        return new HttpResponse(await this._nextPoll(), TEXT)
      }),
      // MSW strips the /socket.io/ prefix before matching WebSocket URLs.
      ws.link(`${origin.replace(/^http/, 'ws')}/`).addEventListener('connection', ({ client }) => {
        this._client = client
        client.addEventListener('message', (event) => this._onWebSocketFrame(event.data))
      }),
    ]
  }

  _sendPacket (packet) {
    if (this._state === 'websocket') {
      this._client.send(packet)
    } else {
      this._toApp.push(packet)
      this._releasePolls()
    }
  }

  _fromApp (packet) {
    if (packet === '40' || packet.startsWith('40{')) {
      this._sendPacket(`40${JSON.stringify({ sid: 'mock-socket-id' })}`)

      return
    }

    const event = /^42(\d*)(\[.*)$/s.exec(packet)

    if (!event) return

    const [, ackId, payload] = event
    const [name, ...args] = JSON.parse(payload)

    this.received.push({ event: name, args })

    const ack = ackId ? (...reply) => this._sendPacket(`43${ackId}${JSON.stringify(reply)}`) : undefined

    for (const handler of this._handlers[name] || []) {
      handler(...(ack ? [...args, ack] : args))
    }
  }

  // A long-poll stays open until the server has something to send.
  _nextPoll () {
    return new Promise((resolve) => {
      this._pollWaiters.push(resolve)
      this._releasePolls()
    })
  }

  _releasePolls () {
    if (!this._pollWaiters.length) return

    if (this._state !== 'polling') {
      // A noop releases the pending poll so the client can finish upgrading.
      this._pollWaiters.splice(0).forEach((resolve) => resolve('6'))
    } else if (this._toApp.length) {
      this._pollWaiters.shift()(this._toApp.splice(0).join(RECORD_SEPARATOR))
    }
  }

  _onWebSocketFrame (frame) {
    if (frame === '2probe') {
      this._state = 'upgrading'
      this._client.send('3probe')
      this._releasePolls()
    } else if (frame === '5') {
      this._state = 'websocket'
      this._toApp.splice(0).forEach((packet) => this._client.send(packet))
    } else if (frame !== '3') {
      this._fromApp(frame)
    }
  }
}
