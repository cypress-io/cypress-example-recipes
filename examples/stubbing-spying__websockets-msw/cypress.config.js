const fs = require('fs')
const path = require('path')
const { defineConfig } = require('cypress')

// MSW's prebuilt browser bundle, which defines a `MockServiceWorker` global.
const mswBundle = path.join(path.dirname(require.resolve('msw/package.json')), 'lib', 'iife', 'index.js')

module.exports = defineConfig({
  defaultBrowser: 'chrome',
  fixturesFolder: false,
  e2e: {
    baseUrl: 'http://localhost:7090',
    setupNodeEvents (on) {
      on('task', {
        readMswBundle () {
          return fs.readFileSync(mswBundle, 'utf8')
        },
      })
    },
  },
})
