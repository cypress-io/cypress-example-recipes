/* eslint-env browser */
// A plain app with no test hooks: it opens two WebSockets the normal way.
const show = (id, text) => {
  document.getElementById(id).textContent = text
}

const live = new WebSocket(`ws://${location.host}/live`)

live.binaryType = 'arraybuffer'
show('status', 'connecting')

live.addEventListener('open', () => {
  show('status', 'open')
  live.send('subscribe:prices')
})

live.addEventListener('message', (event) => {
  if (event.data instanceof ArrayBuffer) {
    show('binary', `${event.data.byteLength} bytes`)

    return
  }

  let message

  try {
    message = JSON.parse(event.data)
  } catch (err) {
    message = { type: 'text', value: event.data }
  }

  if (message.type === 'welcome') show('welcome', message.from)

  if (message.type === 'price') show('price', String(message.value))

  if (message.type === 'text') show('reply', message.value)
})

live.addEventListener('close', (event) => {
  show('status', `closed:${event.code}:${event.reason}`)
})

document.getElementById('ping').addEventListener('click', () => {
  live.send('ping')
})

const other = new WebSocket(`ws://${location.host}/other`)

other.addEventListener('message', (event) => show('other', event.data))
