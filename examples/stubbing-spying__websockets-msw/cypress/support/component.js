/* eslint-env browser */
import { mount } from 'cypress/react'
// MSW's prebuilt browser bundle as text, served by cypress.config.js.
import mswBundle from 'virtual:msw-browser-bundle'

import { startMsw } from './msw'

// In component testing the spec and the component share one window, so MSW
// starts once, here. Start it before any spec imports the app's modules: some
// clients, like socket.io and graphql-ws, save `WebSocket` when they load.
startMsw(window, mswBundle)

Cypress.Commands.add('mount', mount)
