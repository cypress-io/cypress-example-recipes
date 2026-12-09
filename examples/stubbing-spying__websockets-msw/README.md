# Mocking WebSockets with Mock Service Worker

[`cy.intercept()`](https://on.cypress.io/intercept) controls HTTP requests, but not the messages on a WebSocket. This recipe uses [Mock Service Worker (MSW)](https://mswjs.io) to mock WebSockets from your tests, with no changes to the application:

- Push messages to the app as if the server sent them
- Record the messages the app sends, and reply to them
- Pass traffic through to the real server, and edit or block single messages
- Mock a [socket.io](https://socket.io) server, including its HTTP long-polling handshake
- Do all of this in component tests, too, including for clients like `graphql-ws`, Action Cable, Phoenix, Pusher, AWS AppSync and RxJS

Spec | Description
--- | ---
[websocket.cy.js](cypress/e2e/websocket.cy.js) | Mocks a plain `WebSocket`: pushing, recording, replying, binary data, closing, and passing through to the real server
[socket-io.cy.js](cypress/e2e/socket-io.cy.js) | Mocks a socket.io server with no real server involved, and edits socket.io messages from the real server
[components.cy.jsx](src/components.cy.jsx) | Component tests: mocks a plain `WebSocket` and a socket.io client in React components, including in strict mode
[libraries.cy.js](src/libraries.cy.js) | Component tests: mocks `graphql-ws` (Apollo, urql, Relay), Action Cable, RxJS `webSocket()`, Phoenix channels, AWS AppSync and Pusher, with no server

## How it works

MSW replaces `WebSocket` (and `fetch` and `XMLHttpRequest`) in the window it runs in. Your tests and your app run in different windows, so importing `msw` in a spec would mock the spec's window and miss the app. Instead, the recipe runs MSW inside the app's window, before the app's own scripts:

1. [cypress.config.js](cypress.config.js) adds a `readMswBundle` task that reads MSW's prebuilt browser bundle from `node_modules`.
2. [cypress/support/msw.js](cypress/support/msw.js) evaluates that bundle in each new page on [`window:before:load`](https://on.cypress.io/catalog-of-events), and starts MSW with the handlers your test registered.
3. Tests register handlers with `cy.msw()`, which receives the app window's copy of MSW:

```js
cy.msw(({ ws }) => {
  return ws.link('ws://localhost:7090/live').addEventListener('connection', ({ client }) => {
    client.addEventListener('message', (event) => {
      if (event.data === 'ping') client.send('pong')
    })
  })
})

cy.visit('/')
```

Register handlers before [`cy.visit()`](https://on.cypress.io/visit). They apply from the next page load on, and each test starts with none. Handlers use the MSW [WebSocket API](https://mswjs.io/docs/websocket/), so everything in its docs works here.

To use the recipe in your project, install `msw` and copy `cypress/support/msw.js` and the `readMswBundle` task. For component tests, also see [Component testing](#component-testing).

## Mocking the server

Push a message to the app through the `client` from the `connection` event, and record what the app sends:

```js
const clients = []
const sent = []

cy.msw(({ ws }) => {
  return ws.link('ws://localhost:7090/live').addEventListener('connection', ({ client }) => {
    clients.push(client)
    client.addEventListener('message', (event) => sent.push(event.data))
  })
})

cy.visit('/')
cy.then(() => clients[0].send(JSON.stringify({ type: 'price', value: 42 })))
cy.get('#price').should('have.text', '42')
// cy.wrap() retries the assertion until the array matches
cy.wrap(sent).should('include', 'subscribe:prices')
```

## Passing through to the real server

Call `server.connect()` to open the real connection. MSW forwards messages both ways, and `event.preventDefault()` stops a single message:

```js
cy.msw(({ ws }) => {
  return ws.link('ws://localhost:7090/live').addEventListener('connection', ({ client, server }) => {
    server.connect()
    server.addEventListener('message', (event) => {
      const message = JSON.parse(event.data)

      if (message.type !== 'price') return

      event.preventDefault()
      client.send(JSON.stringify({ ...message, value: message.value * 2 }))
    })
  })
})
```

## socket.io

A socket.io client with default settings connects over HTTP long-polling first, and upgrades to a WebSocket only after that handshake. A `ws` handler alone sees the upgrade but not the handshake, which still reaches the real server. [cypress/support/socket-io-mock.js](cypress/support/socket-io-mock.js) answers both, using MSW `http` and `ws` handlers:

```js
import { SocketIoMock } from '../support/socket-io-mock'

let io

cy.msw((msw) => {
  io = new SocketIoMock().on('ping-server', (ack) => ack('pong'))

  return io.handlers(msw, 'http://localhost:7090')
})

cy.visit('/socketio.html')
cy.then(() => io.emit('price', { value: 42 }))
cy.get('#price').should('have.text', '42')
```

The mock covers the root namespace, text payloads, and socket.io 3 and later. It sends no heartbeats, so the client disconnects after about 45 seconds.

To edit messages from a real socket.io server instead, use a `ws` handler on the server's root URL, and match socket.io's encoding of each message, such as `42["price",{"value":100}]`. See [socket-io.cy.js](cypress/e2e/socket-io.cy.js).

## Things to know

- **Push through the connection's `client`.** MSW keeps the list behind `link.clients` and `link.broadcast()` in IndexedDB, which Cypress does not clear between tests, so they include connections from earlier tests.
- **socket.io URLs match without `/socket.io/`.** MSW removes that path before matching, so a handler for `ws://localhost:7090/` matches `ws://localhost:7090/socket.io/?EIO=4&transport=websocket`.
- **Build binary data in the app's window.** MSW checks binary data against the app window's classes, so send `new win.Uint8Array(...)` from [`cy.window()`](https://on.cypress.io/window), not a `Uint8Array` created in the spec.
- **The mock is close to a real socket, not identical.** `socket instanceof WebSocket` is `false`, errors are plain `Error`s rather than `DOMException`s, and typed arrays reach the app as is rather than as a `Blob`.
- **WebSocket messages do not appear in the Command Log or in Test Replay.** Record them in your handlers, as above, to assert on them.
- **MSW does not need a service worker here.** [msw.js](cypress/support/msw.js) hides `navigator` from MSW so it mocks `fetch` and `XMLHttpRequest` inside the page, so your app does not have to serve `mockServiceWorker.js`.

## Component testing

In component testing the component and the spec share one window, so MSW starts once, in [cypress/support/component.js](cypress/support/component.js), before any spec imports your components. Some clients, like socket.io and `graphql-ws`, save `WebSocket` when they are imported, so starting MSW any later misses them. `cy.msw()` works the same as in end-to-end tests, except that its handlers apply right away, and each test still starts with none:

```js
import { LivePrice } from './LivePrice'

it('pushes a price to the component', () => {
  const clients = []

  cy.msw(({ ws }) => {
    return ws.link('wss://prices.example.com/live').addEventListener('connection', ({ client }) => {
      clients.push(client)
    })
  })

  cy.mount(<LivePrice />)
  cy.then(() => clients[0].send(JSON.stringify({ type: 'price', value: 42 })))
  cy.get('[data-cy=price]').should('have.text', '42')
})
```

The support file reads MSW's bundle at build time. [cypress.config.js](cypress.config.js) serves it to Vite as `virtual:msw-browser-bundle`, because `msw`'s package exports don't include it. The config also points `react` and `react-dom` at React 18, which this repo installs under other names next to the React 16 its older recipes use. Leave those aliases out of your own project.

[libraries.cy.js](src/libraries.cy.js) shows the messages each client library expects from its server, such as `connection_ack` for `graphql-ws` and `pusher:connection_established` for Pusher, so a handler can stand in for the server.

This recipe sets `defaultBrowser: 'chrome'` in [cypress.config.js](cypress.config.js). Electron is deprecated in Cypress 16, and under Cypress it sometimes leaves a real WebSocket connecting forever, with or without MSW.
