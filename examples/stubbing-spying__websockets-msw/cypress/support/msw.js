// Mocks WebSockets (and HTTP) with Mock Service Worker (MSW).
//
// MSW patches `globalThis.WebSocket`, so it has to run inside the app's
// window. In end-to-end tests the spec runs in a different window, so
// importing `msw` there would patch the wrong one. This file evaluates MSW's
// prebuilt browser bundle in the app's window and hands each test that
// window's copy of MSW.
let source
let msw
let worker
const factories = []

const loadMsw = (win) => {
  // When the browser supports service workers, MSW registers one for HTTP,
  // which needs mockServiceWorker.js served by the app. Hiding `navigator`
  // makes MSW patch fetch and XHR in the page instead, so it needs nothing
  // from the app. Hiding `process` keeps MSW from reading `process.env` on
  // pages that define a partial `process`, like component testing's.
  const navigator = { userAgent: win.navigator.userAgent }

  return new win.Function('navigator', 'process', `${source}\nreturn MockServiceWorker`)(navigator, undefined)
}

const handlersFrom = (factory) => [].concat(factory(msw))

// Starts MSW in `win` with the handlers registered so far. End-to-end tests
// call it on every page load; component tests call it once, from the
// component support file.
export const startMsw = (win, bundle = source) => {
  source = bundle
  msw = loadMsw(win)
  worker = msw.setupWorker(...factories.flatMap(handlersFrom))

  // Kept on the window so a test can check that MSW started cleanly.
  win.__mswStart = worker.start({ quiet: true, onUnhandledFrame: 'bypass' })
  .then(() => 'started', (err) => err.message)
}

// cy.msw(({ ws, http, HttpResponse }) => handlers) registers MSW handlers for
// this test. In end-to-end tests they apply from the next page load on
// (cy.visit, cy.reload). In component tests they apply right away.
Cypress.Commands.add('msw', (factory) => {
  factories.push(factory)

  if (worker) worker.use(...handlersFrom(factory))
})

if (Cypress.testingType === 'e2e') {
  before(() => {
    cy.task('readMswBundle', null, { log: false }).then((bundle) => {
      source = bundle
    })
  })

  Cypress.on('window:before:load', (win) => {
    if (factories.length) startMsw(win)
  })
}

Cypress.on('test:before:run', () => {
  factories.length = 0

  // A component test's page lives for the whole spec, so its worker does too.
  // Keep the worker and drop only the previous test's handlers.
  if (Cypress.testingType === 'component' && worker) {
    worker.resetHandlers()
  } else {
    worker = undefined
  }
})
