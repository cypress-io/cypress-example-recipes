/// <reference types="cypress" />
// Mocks a plain WebSocket with MSW's `ws` API. See ../support/msw.js.
const LIVE = 'ws://localhost:7090/live'

const realServerStats = () => cy.request('/stats').its('body')

// Records each connection's client, and the messages the app sends on it.
const record = (link) => {
  const clients = []
  const sent = []

  const handler = link.addEventListener('connection', ({ client }) => {
    clients.push(client)
    client.addEventListener('message', (event) => sent.push(event.data))
  })

  return { handler, clients, sent }
}

beforeEach(() => {
  cy.request('POST', '/stats')
})

describe('mocking the server', () => {
  it('pushes a server message to the app', () => {
    let live

    cy.msw(({ ws }) => {
      live = record(ws.link(LIVE))

      return live.handler
    })

    cy.visit('/')
    cy.get('#status').should('have.text', 'open')
    // Send through the client from the connection event. `live.broadcast()`
    // also reaches clients from earlier tests: see the README.
    cy.then(() => live.clients[0].send(JSON.stringify({ type: 'price', value: 42 })))
    cy.get('#price').should('have.text', '42')

    realServerStats().its('liveConnections').should('eq', 0)
  })

  it('matches socket URLs with wildcards', () => {
    let live

    cy.msw(({ ws }) => {
      live = record(ws.link('ws://*/live'))

      return live.handler
    })

    cy.visit('/')
    cy.get('#status').should('have.text', 'open')
    cy.then(() => live.clients[0].send(JSON.stringify({ type: 'price', value: 7 })))
    cy.get('#price').should('have.text', '7')
  })

  it('records the messages the app sends', () => {
    let live

    cy.msw(({ ws }) => {
      live = record(ws.link(LIVE))

      return live.handler
    })

    cy.visit('/')
    // cy.wrap() retries the assertion until the array matches.
    cy.then(() => cy.wrap(live.sent).should('include', 'subscribe:prices'))
    cy.get('#ping').click()
    cy.then(() => cy.wrap(live.sent).should('deep.equal', ['subscribe:prices', 'ping']))
  })

  it('replies to a message from the app', () => {
    cy.msw(({ ws }) => {
      return ws.link(LIVE).addEventListener('connection', ({ client }) => {
        client.addEventListener('message', (event) => {
          if (event.data === 'ping') client.send('pong-from-mock')
        })
      })
    })

    cy.visit('/')
    cy.get('#status').should('have.text', 'open')
    cy.get('#ping').click()
    cy.get('#reply').should('have.text', 'pong-from-mock')
  })

  it('sends binary data', () => {
    let live

    cy.msw(({ ws }) => {
      live = record(ws.link(LIVE))

      return live.handler
    })

    cy.visit('/')
    cy.get('#status').should('have.text', 'open')
    // MSW checks binary data with `instanceof` against the app window's
    // classes, so build it there.
    cy.window().then((win) => live.clients[0].send(new win.Uint8Array([1, 2, 3, 4]).buffer))
    cy.get('#binary').should('have.text', '4 bytes')
  })

  it('closes the socket from the server side', () => {
    let live

    cy.msw(({ ws }) => {
      live = record(ws.link(LIVE))

      return live.handler
    })

    cy.visit('/')
    cy.get('#status').should('have.text', 'open')
    cy.then(() => live.clients[0].close(4001, 'bye'))
    cy.get('#status').should('have.text', 'closed:4001:bye')
  })

  it('keeps mocking after a reload', () => {
    const links = []

    cy.msw(({ ws }) => {
      const live = record(ws.link(LIVE))

      links.push(live)

      return live.handler
    })

    cy.visit('/')
    cy.get('#status').should('have.text', 'open')
    cy.reload()
    cy.get('#status').should('have.text', 'open')

    // The handlers are created again for each page load.
    cy.wrap(links).should('have.length', 2)
    cy.then(() => links[1].clients[0].send(JSON.stringify({ type: 'price', value: 3 })))
    cy.get('#price').should('have.text', '3')
    realServerStats().its('liveConnections').should('eq', 0)
  })
})

describe('passing through to the real server', () => {
  it('edits messages from the server', () => {
    cy.msw(({ ws }) => {
      return ws.link(LIVE).addEventListener('connection', ({ client, server }) => {
        server.connect()
        server.addEventListener('message', (event) => {
          const message = JSON.parse(event.data)

          if (message.type !== 'price') return

          // Stop MSW forwarding the original, and send the edited copy.
          event.preventDefault()
          message.value *= 2
          client.send(JSON.stringify(message))
        })
      })
    })

    cy.visit('/')
    cy.get('#welcome').should('have.text', 'real-server')
    cy.get('#price').should('have.text', '200')

    realServerStats().should((stats) => {
      expect(stats.liveConnections).to.eq(1)
      expect(stats.liveReceived).to.include('subscribe:prices')
    })
  })

  it('blocks a message from reaching the server', () => {
    cy.msw(({ ws }) => {
      return ws.link(LIVE).addEventListener('connection', ({ client, server }) => {
        server.connect()
        client.addEventListener('message', (event) => {
          if (event.data === 'subscribe:prices') event.preventDefault()
        })
      })
    })

    cy.visit('/')
    cy.get('#welcome').should('have.text', 'real-server')
    cy.get('#ping').click()
    cy.get('#reply').should('have.text', 'pong-from-server')
    cy.get('#price').should('be.empty')

    realServerStats().its('liveReceived').should('deep.equal', ['ping'])
  })
})

describe('setup', () => {
  it('starts MSW without an error', () => {
    cy.msw(({ ws }) => ws.link(LIVE).addEventListener('connection', () => {}))
    cy.visit('/')
    cy.window().then((win) => win.__mswStart).should('eq', 'started')
  })

  it('leaves sockets that match no handler alone', () => {
    cy.msw(({ ws }) => ws.link(LIVE).addEventListener('connection', () => {}))
    cy.visit('/')
    cy.get('#other').should('have.text', 'hello-from-other')
  })

  it('starts each test with no handlers', () => {
    cy.visit('/')
    cy.get('#welcome').should('have.text', 'real-server')
    cy.get('#price').should('have.text', '100')
  })
})
