const fs = require('fs')
const path = require('path')
const { defineConfig } = require('cypress')
// An ES module. Vite needs Node 22.12 or later, which can require() it.
const { default: react } = require('@vitejs/plugin-react')

// MSW's prebuilt browser bundle, which defines a `MockServiceWorker` global.
const mswBundle = path.join(path.dirname(require.resolve('msw/package.json')), 'lib', 'iife', 'index.js')

// The component support file imports MSW's bundle as text from
// `virtual:msw-browser-bundle`, since msw's package exports don't expose it.
const mswBundleModule = {
  name: 'msw-browser-bundle',
  resolveId: (id) => id === 'virtual:msw-browser-bundle' ? '\0msw-browser-bundle' : undefined,
  load: (id) => id === '\0msw-browser-bundle' ? `export default ${JSON.stringify(fs.readFileSync(mswBundle, 'utf8'))}` : undefined,
}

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
  component: {
    specPattern: 'src/**/*.cy.{js,jsx}',
    devServer: {
      framework: 'react',
      bundler: 'vite',
      viteConfig: {
        plugins: [react(), mswBundleModule],
        resolve: {
          alias: [
            // This repo installs React 16 for its older recipes, and React 18
            // as react-18 and react-dom-18. Leave these two out of your own
            // project.
            { find: /^react-dom(?=\/|$)/, replacement: 'react-dom-18' },
            { find: /^react(?=\/|$)/, replacement: 'react-18' },
          ],
        },
      },
    },
  },
})
