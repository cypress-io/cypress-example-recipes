/// <reference types="cypress" />
// Mocks a socket.io client that uses the default settings: it connects over
// HTTP long-polling, then upgrades to a WebSocket.
import { SocketIoMock } from '../support/socket-io-mock'

const ORIGIN = 'http://localhost:7090'
// MSW removes /socket.io/ from socket URLs before matching them, so a
// socket.io handler matches the server root.
const SOCKET_IO = 'ws://localhost:7090/'

const realServerStats = () => cy.request('/stats').its('body')

beforeEach(() => {
  cy.request('POST', '/stats')
})

describe('socket.io', () => {
  it('mocks the socket.io server', () => {
    let io

    cy.msw((msw) => {
      io = new SocketIoMock().on('ping-server', (ack) => ack('pong-from-mock'))

      return io.handlers(msw, ORIGIN)
    })

    cy.visit('/socketio.html')
    cy.get('#status').should('have.text', 'connected')
    cy.get('#transport').should('have.text', 'websocket')

    cy.then(() => cy.wrap(io.received).should('deep.include', { event: 'subscribe', args: [{ symbol: 'CY' }] }))
    cy.then(() => io.emit('price', { value: 42 }))
    cy.get('#price').should('have.text', '42')

    cy.get('#ping').click()
    cy.get('#reply').should('have.text', 'pong-from-mock')

    realServerStats().its('ioConnections').should('eq', 0)
  })

  it('edits socket.io messages from the real server', () => {
    cy.msw(({ ws }) => {
      return ws.link(SOCKET_IO).addEventListener('connection', ({ client, server }) => {
        server.connect()
        server.addEventListener('message', (event) => {
          // Frames use socket.io's own encoding: 42["price",{"value":100}]
          if (typeof event.data !== 'string' || !event.data.includes('{"value":100}')) return

          event.preventDefault()
          client.send(event.data.replace('{"value":100}', '{"value":200}'))
        })
      })
    })

    cy.visit('/socketio.html')
    cy.get('#transport').should('have.text', 'websocket')
    cy.get('#price').should('have.text', '200')
    cy.get('#ping').click()
    cy.get('#reply').should('have.text', 'pong-from-server')
  })
})
