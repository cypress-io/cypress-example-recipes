// Popular WebSocket client libraries, mocked with MSW WebSocket handlers.
// Every URL points at a host with no server behind it.
import { createConsumer } from '@rails/actioncable'
import { Amplify } from 'aws-amplify'
import { generateClient } from 'aws-amplify/api'
import { createClient } from 'graphql-ws'
import { Socket } from 'phoenix'
import Pusher from 'pusher-js'
import { webSocket } from 'rxjs/webSocket'

// Created at import time, as apps usually do, so each library looks up
// WebSocket before any test has called cy.msw().
const graphqlClient = createClient({ url: 'wss://api.example.com/graphql' })
const cable = createConsumer('wss://cable.example.com/cable')
const phoenix = new Socket('wss://phx.example.com/socket')

Amplify.configure({
  API: {
    GraphQL: {
      endpoint: 'https://abcdefghijklmnopqrstuvwxyz.appsync-api.us-east-1.amazonaws.com/graphql',
      region: 'us-east-1',
      defaultAuthMode: 'apiKey',
      apiKey: 'da2-not-a-real-key',
    },
  },
})

const appSync = generateClient()

describe('graphql-ws (Apollo GraphQLWsLink, urql, Relay)', () => {
  it('acknowledges the connection and pushes subscription data', () => {
    cy.msw(({ ws }) => {
      return ws.link('wss://api.example.com/graphql').addEventListener('connection', ({ client }) => {
        client.addEventListener('message', ({ data: raw }) => {
          const message = JSON.parse(raw)

          if (message.type === 'connection_init') client.send(JSON.stringify({ type: 'connection_ack' }))

          if (message.type === 'subscribe') {
            client.send(JSON.stringify({ id: message.id, type: 'next', payload: { data: { price: 42 } } }))
          }
        })
      })
    })

    const prices = []
    let unsubscribe

    cy.then(() => {
      unsubscribe = graphqlClient.subscribe({ query: 'subscription { price }' }, {
        next: (result) => prices.push(result.data.price),
        error: (err) => prices.push(`error: ${err.reason || err}`),
        complete: () => {},
      })
    })

    cy.wrap(prices).should('deep.equal', [42])
    cy.then(() => unsubscribe())
  })
})

describe('Action Cable (Rails)', () => {
  it('welcomes, confirms a channel subscription and broadcasts to it', () => {
    cy.msw(({ ws }) => {
      return ws.link('wss://cable.example.com/cable').addEventListener('connection', ({ client }) => {
        client.send(JSON.stringify({ type: 'welcome' }))
        client.addEventListener('message', ({ data: raw }) => {
          const message = JSON.parse(raw)

          if (message.command === 'subscribe') {
            client.send(JSON.stringify({ identifier: message.identifier, type: 'confirm_subscription' }))
            client.send(JSON.stringify({ identifier: message.identifier, message: { price: 42 } }))
          }
        })
      })
    })

    const prices = []

    cy.then(() => {
      cable.subscriptions.create({ channel: 'PriceChannel' }, {
        received: (data) => prices.push(data.price),
      })
    })

    cy.wrap(prices).should('deep.equal', [42])
    cy.then(() => cable.disconnect())
  })
})

describe('RxJS webSocket()', () => {
  it('sends a subscribe message and receives JSON', () => {
    cy.msw(({ ws }) => {
      return ws.link('wss://rx.example.com/feed').addEventListener('connection', ({ client }) => {
        client.addEventListener('message', ({ data: raw }) => {
          if (JSON.parse(raw).subscribe === 'prices') client.send(JSON.stringify({ price: 42 }))
        })
      })
    })

    const prices = []
    let subscription

    cy.then(() => {
      const subject = webSocket('wss://rx.example.com/feed')

      subscription = subject.subscribe((message) => prices.push(message.price))
      subject.next({ subscribe: 'prices' })
    })

    cy.wrap(prices).should('deep.equal', [42])
    cy.then(() => subscription.unsubscribe())
  })
})

describe('Phoenix channels', () => {
  it('replies to the join and heartbeats, then broadcasts to the channel', () => {
    cy.msw(({ ws }) => {
      return ws.link('wss://phx.example.com/socket/websocket*').addEventListener('connection', ({ client }) => {
        client.addEventListener('message', ({ data: raw }) => {
          const [joinRef, ref, topic, event] = JSON.parse(raw)

          if (event === 'phx_join' || event === 'heartbeat') {
            client.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response: {} }]))
          }

          if (event === 'phx_join' && topic === 'prices:CY') {
            client.send(JSON.stringify([joinRef, null, topic, 'price', { value: 42 }]))
          }
        })
      })
    })

    const prices = []

    cy.then(() => {
      phoenix.connect()

      const channel = phoenix.channel('prices:CY')

      channel.on('price', (payload) => prices.push(payload.value))
      channel.join()
    })

    cy.wrap(prices).should('deep.equal', [42])
    cy.then(() => phoenix.disconnect())
  })
})

describe('AWS AppSync (Amplify)', () => {
  it('acknowledges the connection and the subscription, then sends data', () => {
    cy.msw(({ ws }) => {
      return ws.link('wss://abcdefghijklmnopqrstuvwxyz.appsync-realtime-api.us-east-1.amazonaws.com/graphql*').addEventListener('connection', ({ client }) => {
        client.addEventListener('message', ({ data: raw }) => {
          const message = JSON.parse(raw)

          if (message.type === 'connection_init') {
            client.send(JSON.stringify({ type: 'connection_ack', payload: { connectionTimeoutMs: 300000 } }))
          }

          if (message.type === 'start') {
            client.send(JSON.stringify({ id: message.id, type: 'start_ack' }))
            client.send(JSON.stringify({ id: message.id, type: 'data', payload: { data: { onPrice: { value: 42 } } } }))
          }
        })
      })
    })

    const prices = []
    let subscription

    cy.then(() => {
      subscription = appSync.graphql({ query: 'subscription OnPrice { onPrice { value } }' }).subscribe({
        next: ({ data }) => prices.push(data.onPrice.value),
        error: (err) => prices.push(`error: ${JSON.stringify(err)}`),
      })
    })

    cy.wrap(prices).should('deep.equal', [42])
    cy.then(() => subscription.unsubscribe())
  })
})

describe('Pusher (and Laravel Echo)', () => {
  it('confirms the connection and the channel subscription, then triggers an event', () => {
    cy.msw(({ ws }) => {
      return ws.link('wss://ws-mt1.pusher.com/app/app-key*').addEventListener('connection', ({ client }) => {
        client.send(JSON.stringify({
          event: 'pusher:connection_established',
          data: JSON.stringify({ socket_id: '123.456', activity_timeout: 120 }),
        }))

        client.addEventListener('message', ({ data: raw }) => {
          const message = JSON.parse(raw)

          if (message.event === 'pusher:subscribe') {
            const { channel } = message.data

            client.send(JSON.stringify({ event: 'pusher_internal:subscription_succeeded', channel, data: '{}' }))
            client.send(JSON.stringify({ event: 'price', channel, data: JSON.stringify({ value: 42 }) }))
          }
        })
      })
    })

    const prices = []
    let pusher

    cy.then(() => {
      pusher = new Pusher('app-key', { cluster: 'mt1' })
      pusher.subscribe('prices').bind('price', (data) => prices.push(data.value))
    })

    cy.wrap(prices).should('deep.equal', [42])
    cy.then(() => pusher.disconnect())
  })
})
