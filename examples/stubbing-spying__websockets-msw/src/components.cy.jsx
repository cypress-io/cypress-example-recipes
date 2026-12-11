import { StrictMode } from 'react'

import { SocketIoMock } from '../cypress/support/socket-io-mock'
import { LIVE_URL, LivePrice } from './LivePrice'
import { SOCKET_IO_URL, SocketIoPrice } from './SocketIoPrice'

const record = (link) => {
  const clients = []
  const sent = []

  const handler = link.addEventListener('connection', ({ client }) => {
    clients.push(client)
    client.addEventListener('message', (event) => {
      sent.push(event.data)
      if (event.data === 'ping') client.send('pong-from-mock')
    })
  })

  return { handler, clients, sent }
}

describe('component testing with MSW: raw WebSocket', () => {
  it('pushes, observes and replies with no server', () => {
    let live

    cy.msw(({ ws }) => {
      live = record(ws.link(LIVE_URL))

      return live.handler
    })

    cy.mount(<LivePrice />)
    cy.get('[data-cy=status]').should('have.text', 'open')
    cy.then(() => cy.wrap(live.sent).should('include', 'subscribe:prices'))

    cy.then(() => live.clients[0].send(JSON.stringify({ type: 'price', value: 42 })))
    cy.get('[data-cy=price]').should('have.text', '42')

    cy.get('[data-cy=ping]').click()
    cy.get('[data-cy=reply]').should('have.text', 'pong-from-mock')
  })

  it('handles React strict mode connecting, closing and reconnecting', () => {
    let live

    cy.msw(({ ws }) => {
      live = record(ws.link(LIVE_URL))

      return live.handler
    })

    cy.mount(<StrictMode><LivePrice /></StrictMode>)
    cy.get('[data-cy=status]').should('have.text', 'open')
    cy.then(() => cy.wrap(live.clients).should('have.length', 2))

    cy.then(() => live.clients[1].send(JSON.stringify({ type: 'price', value: 7 })))
    cy.get('[data-cy=price]').should('have.text', '7')
  })

  it('starts each test with no handlers', () => {
    cy.mount(<LivePrice />)
    // No handler and no server at prices.example.com, so the real socket fails.
    cy.get('[data-cy=status]').should('match', (_, el) => el.textContent.startsWith('closed'))
  })
})

describe('component testing with MSW: socket.io', () => {
  it('mocks a socket.io client that saved WebSocket at import time', () => {
    let io

    cy.msw((msw) => {
      io = new SocketIoMock().on('ping-server', (ack) => ack('pong-from-mock'))

      return io.handlers(msw, SOCKET_IO_URL)
    })

    cy.mount(<SocketIoPrice />)
    cy.get('[data-cy=status]').should('have.text', 'connected')
    cy.get('[data-cy=transport]').should('have.text', 'websocket')

    cy.then(() => cy.wrap(io.received).should('deep.include', { event: 'subscribe', args: [{ symbol: 'CY' }] }))
    cy.then(() => io.emit('price', { value: 42 }))
    cy.get('[data-cy=price]').should('have.text', '42')

    cy.get('[data-cy=ping]').click()
    cy.get('[data-cy=reply]').should('have.text', 'pong-from-mock')
  })
})
