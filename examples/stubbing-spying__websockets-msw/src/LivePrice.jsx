import { useEffect, useRef, useState } from 'react'

// Connects to a host with no server behind it, so passing tests prove the mock.
export const LIVE_URL = 'wss://prices.example.com/live'

export function LivePrice () {
  const socket = useRef(null)
  const [status, setStatus] = useState('connecting')
  const [price, setPrice] = useState('')
  const [reply, setReply] = useState('')

  useEffect(() => {
    const ws = new WebSocket(LIVE_URL)

    socket.current = ws
    ws.addEventListener('open', () => {
      setStatus('open')
      ws.send('subscribe:prices')
    })

    ws.addEventListener('message', (event) => {
      try {
        const message = JSON.parse(event.data)

        if (message.type === 'price') setPrice(String(message.value))
      } catch (err) {
        setReply(event.data)
      }
    })

    ws.addEventListener('close', (event) => setStatus(`closed:${event.code}`))

    return () => ws.close()
  }, [])

  return (
    <div>
      <p>Status: <span data-cy="status">{status}</span></p>
      <p>Price: <span data-cy="price">{price}</span></p>
      <p>Reply: <span data-cy="reply">{reply}</span></p>
      <button data-cy="ping" onClick={() => socket.current.send('ping')}>Ping</button>
    </div>
  )
}
