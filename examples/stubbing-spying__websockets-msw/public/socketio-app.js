/* eslint-env browser */
/* global io */
// A typical socket.io client with default settings: no test hooks, and the
// transport starts as HTTP long-polling before upgrading to a WebSocket.
const show = (id, text) => {
  document.getElementById(id).textContent = text
}

const socket = io()

show('status', 'connecting')

socket.on('connect', () => {
  show('status', 'connected')
  show('transport', socket.io.engine.transport.name)
  socket.emit('subscribe', { symbol: 'CY' })
})

socket.io.engine.on('upgrade', (transport) => show('transport', transport.name))

socket.on('welcome', (message) => show('welcome', message.from))
socket.on('price', (message) => show('price', String(message.value)))
socket.on('disconnect', (reason) => show('status', `disconnected:${reason}`))

document.getElementById('ping').addEventListener('click', () => {
  socket.emit('ping-server', (reply) => show('reply', reply))
})
