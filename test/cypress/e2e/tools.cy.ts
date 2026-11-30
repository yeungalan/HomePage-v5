/**
 * The "Small tools" section of /projects and the tool pages under
 * /projects/tools (homepage/src/components/tools/):
 *
 *  - /projects lists the three tools and links to them.
 *  - Each tool page renders its UI, and the arrow keys don't navigate away
 *    (KeyboardNav opts tool pages out).
 *  - The RAW editor is served cross-origin isolated (COOP/COEP), and the
 *    WebAssembly worker files it and the converter load are served from
 *    /vendor.
 *  - XMP presets imported into the RAW editor are kept in localStorage.
 *  - The converter queues dropped files.
 *
 * Decoding RAW files and running ffmpeg are left to manual testing: they need
 * a real GPU or download the 32 MB ffmpeg core.
 */

const TOOLS = [
  { path: '/projects/tools/screen-recorder', title: 'Screen Recorder', control: 'Start recording' },
  { path: '/projects/tools/raw-editor', title: 'RAW Editor', control: 'Import XMP' },
  { path: '/projects/tools/image-converter', title: 'Image Converter', control: 'Convert 0' },
]

const header = (headers: Record<string, string | string[]>, name: string) => [headers[name] ?? []].flat().join(', ')

describe('Small tools', () => {
  beforeEach(() => {
    cy.viewport(1440, 900)
  })

  it('lists the tools on /projects and links to them', () => {
    cy.visit('/projects')
    cy.get('#small-tools').scrollIntoView()
    cy.get('#small-tools').within(() => {
      cy.contains('h2', 'Small tools').should('be.visible')
      TOOLS.forEach(({ path, title }) => {
        cy.contains('a', title).should('have.attr', 'href', path)
      })
    })
    cy.get('#small-tools').contains('a', 'Image Converter').click()
    cy.location('pathname').should('eq', '/projects/tools/image-converter')
    cy.contains('h1', 'Image Converter').should('be.visible')
  })

  TOOLS.forEach(({ path, title, control }) => {
    it(`renders ${path} and keeps the arrow keys on the page`, () => {
      cy.visit(path)
      cy.contains('h1', title).should('be.visible')
      cy.contains('button', control).should('exist')
      cy.get('html[data-keyboard-nav="ready"]')
      cy.window().then((win) => {
        win.document.body.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
      })
      cy.wait(300)
      cy.location('pathname').should('eq', path)
      cy.get('[data-keyboard-nav-overlay] kbd').should('not.exist')
    })
  })

  it('serves the RAW editor and its worker cross-origin isolated', () => {
    for (const url of ['/projects/tools/raw-editor', '/vendor/libraw-wasm/worker.js']) {
      cy.request(url).then(({ headers }) => {
        expect(header(headers, 'cross-origin-opener-policy')).to.eq('same-origin')
        expect(header(headers, 'cross-origin-embedder-policy')).to.eq('require-corp')
      })
    }
    // The other tools don't need (or get) isolation.
    cy.request('/projects/tools/image-converter').then(({ headers }) => {
      expect(header(headers, 'cross-origin-embedder-policy')).to.eq('')
    })
    for (const url of ['/vendor/libraw-wasm/libraw.js', '/vendor/libraw-wasm/libraw.wasm', '/vendor/ffmpeg/worker.js']) {
      cy.request(url).its('status').should('eq', 200)
    }
  })

  it('keeps imported XMP presets in localStorage', () => {
    cy.visit('/projects/tools/raw-editor', {
      onBeforeLoad(win) {
        win.localStorage.removeItem('tools.raw.presets.v1')
      },
    })
    cy.contains('No presets yet.').should('exist')
    cy.get('input[type=file][accept*="rdf+xml"]').selectFile('cypress/fixtures/look.xmp', { force: true })
    cy.contains('aside li', 'Cypress Look').should('exist')
    cy.window().then((win) => {
      const presets = JSON.parse(win.localStorage.getItem('tools.raw.presets.v1') ?? '[]')
      expect(presets).to.have.length(1)
      expect(presets[0].name).to.eq('Cypress Look')
      expect(presets[0].xmp).to.include('crs:Exposure2012="+0.35"')
    })
    // Still there after a reload.
    cy.reload()
    cy.contains('aside li', 'Cypress Look').should('exist')
  })

  it('queues dropped images in the converter', () => {
    cy.visit('/projects/tools/image-converter')
    cy.get('input[type=file]').selectFile(
      {
        contents: Cypress.Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
          'base64',
        ),
        fileName: 'pixel.png',
        mimeType: 'image/png',
      },
      { force: true },
    )
    cy.contains('Images (1)').should('be.visible')
    cy.contains('pixel.png').should('be.visible')
    cy.contains('button', 'Convert 1').should('be.enabled')
  })
})
