import { useEffect, useState } from 'react'
// engine.io-client saves `globalThis.WebSocket` when this import is evaluated.
import { io } from 'socket.io-client'

// A host with no server behind it, so passing tests prove the mock.
export const SOCKET_IO_URL = 'https://realtime.example.com'

export function SocketIoPrice () {
  const [status, setStatus] = useState('connecting')
  const [transport, setTransport] = useState('')
  const [price, setPrice] = useState('')
  const [reply, setReply] = useState('')
  const [socket, setSocket] = useState(null)

  useEffect(() => {
    const client = io(SOCKET_IO_URL)

    setSocket(client)
    client.on('connect', () => {
      setStatus('connected')
      setTransport(client.io.engine.transport.name)
      client.emit('subscribe', { symbol: 'CY' })
    })

    client.io.engine.on('upgrade', (t) => setTransport(t.name))
    client.on('price', (message) => setPrice(String(message.value)))

    return () => client.disconnect()
  }, [])

  return (
    <div>
      <p>Status: <span data-cy="status">{status}</span></p>
      <p>Transport: <span data-cy="transport">{transport}</span></p>
      <p>Price: <span data-cy="price">{price}</span></p>
      <p>Reply: <span data-cy="reply">{reply}</span></p>
      <button data-cy="ping" onClick={() => socket.emit('ping-server', setReply)}>Ping</button>
    </div>
  )
}
