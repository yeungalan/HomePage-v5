/**
 * The "Small tools" section of /projects and the tool pages under
 * /projects/tools (homepage/src/components/tools/):
 *
 *  - /projects lists the tools and links to them.
 *  - Each tool page renders its UI, and the arrow keys don't navigate away
 *    (KeyboardNav opts tool pages out).
 *  - The RAW editor is served cross-origin isolated (COOP/COEP), and the
 *    WebAssembly worker files it and the converter load are served from
 *    /vendor.
 *  - XMP presets imported into the RAW editor are kept in localStorage.
 *  - The converter queues dropped images and videos.
 *  - The countdown timer counts down, finishes and keeps its timers.
 *  - The speedometer turns (stubbed) GPS fixes into a speed and a track.
 *  - The QR code generator encodes text and Wi-Fi details, and saves SVG and PNG.
 *  - The PDF tool shows the pages of dropped PDFs, reorders them and downloads
 *    the merged file.
 *  - The IC card reader decodes its example card (stations, amounts,
 *    purchases, the commuter pass) and saves the history as CSV.
 *  - The Cantonese input works like an input method in its text box: a
 *    candidate window for the letters typed (Jyutping, Yale, lazy sounds,
 *    English place names), Space, numbers and arrows to pick, Shift for
 *    English, learned words, and Copy.
 *
 * Decoding RAW files, running ffmpeg and reading a real IC card are left to
 * manual testing: they need a real GPU, download the 32 MB ffmpeg core or
 * need a USB card reader.
 */

const TOOLS = [
  { path: '/projects/tools/screen-recorder', title: 'Screen Recorder', control: 'Start recording' },
  { path: '/projects/tools/raw-editor', title: 'RAW Editor', control: 'Import XMP' },
  { path: '/projects/tools/image-converter', title: 'Image & Video Converter', control: 'Convert 0' },
  { path: '/projects/tools/pdf-merge', title: 'PDF Merge & Reorder', control: 'Download PDF' },
  { path: '/projects/tools/timer', title: 'Countdown Timer', control: 'Start' },
  { path: '/projects/tools/speedometer', title: 'GPS Speedometer', control: 'Start tracking' },
  { path: '/projects/tools/qr-code', title: 'QR Code Generator', control: 'Copy image' },
  { path: '/projects/tools/ic-card-reader', title: 'Japan IC Card Reader', control: 'Read card' },
  { path: '/projects/tools/cantonese-input', title: 'Cantonese Input', control: 'Copy' },
]

const header = (headers: Record<string, string | string[]>, name: string) => [headers[name] ?? []].flat().join(', ')

/**
 * Visit a page and wait until React has hydrated it (KeyboardNav marks the root
 * once its effects run). The pre-rendered HTML shows before that, but file
 * inputs only react once their handlers are attached.
 */
const visitHydrated = (path: string, options?: Partial<Cypress.VisitOptions>) => {
  cy.visit(path, options)
  cy.get('html[data-keyboard-nav="ready"]')
}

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
    cy.get('#small-tools').contains('a', 'Image & Video Converter').click()
    cy.location('pathname').should('eq', '/projects/tools/image-converter')
    cy.contains('h1', 'Image & Video Converter').should('be.visible')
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
    visitHydrated('/projects/tools/raw-editor', {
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
    // A profile XMP (PresetType Look, with its colour table) joins the same library.
    cy.get('input[type=file][accept*="rdf+xml"]').selectFile('cypress/fixtures/profile.xmp', { force: true })
    cy.contains('aside li', 'Cypress Profile').should('exist')
    cy.window().then((win) => {
      const presets = JSON.parse(win.localStorage.getItem('tools.raw.presets.v1') ?? '[]')
      expect(presets.map((preset: { name: string }) => preset.name)).to.have.members(['Cypress Look', 'Cypress Profile'])
    })
    // Still there after a reload.
    cy.reload()
    cy.get('html[data-keyboard-nav="ready"]')
    cy.contains('aside li', 'Cypress Look').should('exist')
    cy.contains('aside li', 'Cypress Profile').should('exist')
  })

  it('queues dropped images in the converter', () => {
    visitHydrated('/projects/tools/image-converter')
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
    cy.contains('Files (1)').should('be.visible')
    cy.contains('pixel.png').should('be.visible')
    cy.contains('button', 'Convert 1').should('be.enabled')
  })

  it('reads HEIC photos, which the browser itself may not', () => {
    visitHydrated('/projects/tools/image-converter')
    cy.get('input[type=file]').selectFile('cypress/fixtures/photo.heic', { force: true })
    cy.contains('Files (1)').should('be.visible')
    // Chromium can't show HEIC: the thumbnail comes from libheif, decoded in a worker.
    cy.contains('li', 'photo.heic')
      .find('img', { timeout: 20000 })
      .should(($img) => {
        const img = $img[0] as HTMLImageElement
        expect([img.naturalWidth, img.naturalHeight]).to.deep.equal([64, 48])
      })
  })

  it('queues dropped videos with their details and a trim editor', () => {
    visitHydrated('/projects/tools/image-converter')
    cy.get('input[type=file]').selectFile('cypress/fixtures/clip.webm', { force: true })
    cy.contains('Files (1)').should('be.visible')
    // Read from the container: size, length and codec.
    cy.contains('li', 'clip.webm').should('contain.text', '160 × 90').and('contain.text', 'VP9')
    // Only the video settings apply now.
    cy.contains('h2', 'Videos').should('be.visible')
    cy.contains('h2', 'Images').should('not.exist')
    cy.get('#conv-video-format').select('gif')
    cy.get('#conv-codec').should('not.exist')
    cy.get('#conv-resolution').should('have.value', '480')
    cy.contains('button', 'Convert 1').should('be.enabled')
    cy.contains('li', 'clip.webm').contains('button', 'Trim').click()
    // A strip of frames with a handle at each end; arrow keys move a handle by 0.1 s.
    cy.get('[role=slider][aria-label="Start of the trim"]').should('have.attr', 'aria-valuenow', '0')
    cy.get('[role=slider][aria-label="Start of the trim"]').type('{rightArrow}{rightArrow}{rightArrow}{rightArrow}{rightArrow}')
    cy.get('[role=slider][aria-label="Start of the trim"]').should('have.attr', 'aria-valuenow', '0.5')
    cy.contains('Keeping 0:00.5 to 0:01.0').should('be.visible')
    cy.contains('li', 'clip.webm').should('contain.text', '0:00.5–')
  })

  it('merges and reorders PDF pages', () => {
    // Retries until the tiles are in this order (a .then() snapshot would not).
    const expectOrder = (expected: string[]) =>
      cy.get('li[role=option]').should(($tiles) => {
        expect([...$tiles].map((tile) => tile.dataset.page)).to.deep.equal(expected)
      })
    visitHydrated('/projects/tools/pdf-merge')
    cy.get('input[type=file]').selectFile(['cypress/fixtures/alpha.pdf', 'cypress/fixtures/beta.pdf'], { force: true })
    cy.contains('5 page(s) from 2 file(s)').should('be.visible')
    // pdf.js draws a thumbnail for every page.
    cy.get('li[role=option] img', { timeout: 20000 }).should('have.length', 5)
    expectOrder(['alpha.pdf#1', 'alpha.pdf#2', 'alpha.pdf#3', 'beta.pdf#1', 'beta.pdf#2'])

    cy.contains('button', 'Reverse').click()
    expectOrder(['beta.pdf#2', 'beta.pdf#1', 'alpha.pdf#3', 'alpha.pdf#2', 'alpha.pdf#1'])
    cy.get('li[role=option]').first().find('button[aria-label="Delete"]').click({ force: true })
    cy.get('li[role=option]').first().find('button[aria-label="Move later"]').click({ force: true })
    expectOrder(['alpha.pdf#3', 'beta.pdf#1', 'alpha.pdf#2', 'alpha.pdf#1'])

    // Drag (pointer events, as a mouse sends them) the first page to the end.
    cy.get('li[role=option]').then(($tiles) => {
      const from = $tiles[0].getBoundingClientRect()
      const to = $tiles[$tiles.length - 1].getBoundingClientRect()
      cy.window().then((win) => {
        const fire = (target: EventTarget, type: string, x: number, y: number) =>
          target.dispatchEvent(
            new win.PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'mouse', button: 0, isPrimary: true, clientX: x, clientY: y }),
          )
        const startX = from.left + from.width / 2
        const startY = from.top + from.height / 3
        fire($tiles[0], 'pointerdown', startX, startY)
        fire(win, 'pointermove', startX + 20, startY)
        fire(win, 'pointermove', to.right - 5, to.top + to.height / 3)
        fire(win, 'pointerup', to.right - 5, to.top + to.height / 3)
      })
    })
    expectOrder(['beta.pdf#1', 'alpha.pdf#2', 'alpha.pdf#1', 'alpha.pdf#3'])

    cy.contains('button', 'Merge and download (4 pages)').click()
    cy.contains('Saved merged.pdf: 4 page(s)').should('be.visible')
    cy.readFile('cypress/downloads/merged.pdf', 'binary').should((pdf: string) => {
      expect(pdf.startsWith('%PDF-')).to.equal(true)
    })
  })

  it('counts a timer down, rings and keeps it after a reload', () => {
    visitHydrated('/projects/tools/timer', {
      onBeforeLoad(win) {
        win.localStorage.removeItem('tools.timer.v1')
      },
    })
    cy.get('input[aria-label="Minutes"]').type('{selectall}0')
    cy.get('input[aria-label="Seconds"]').type('{selectall}1')
    cy.get('input[aria-label="Seconds"]').should('have.value', '1')
    cy.get('input[aria-label="Name"]').type('Tea')
    cy.contains('button', /^Start$/).click()
    cy.get('li[data-status="running"]').should('contain.text', 'Tea')
    cy.get('li[data-status="done"]', { timeout: 6000 }).should('contain.text', 'Finished at')
    cy.title().should('eq', "Time's up: Tea")
    cy.reload()
    cy.get('li[data-status="done"]').should('contain.text', 'Tea')
  })

  it('shows the speed and records the track from GPS fixes', () => {
    visitHydrated('/projects/tools/speedometer', {
      onBeforeLoad(win) {
        win.localStorage.removeItem('tools.speedometer.track.v1')
        // A fix every 200 ms, heading east at 10 m/s (36 km/h).
        let n = 0
        cy.stub(win.navigator.geolocation, 'watchPosition').callsFake((success: PositionCallback) =>
          win.setInterval(() => {
            n += 1
            success({
              timestamp: Date.now(),
              coords: { latitude: 22.28, longitude: 114.15 + n * 0.00002, accuracy: 5, altitude: 12, altitudeAccuracy: null, heading: 90, speed: 10 },
            } as GeolocationPosition)
          }, 200),
        )
        cy.stub(win.navigator.geolocation, 'clearWatch').callsFake((id: number) => win.clearInterval(id))
      },
    })
    cy.contains('button', 'GPX').should('be.disabled')
    cy.contains('button', 'Start tracking').click()
    cy.get('svg[aria-label^="Speed:"]').should('have.attr', 'aria-label', 'Speed: 36 km/h')
    cy.contains('dl > div', 'Heading').should('contain.text', 'E 90°')
    cy.contains('dl > div', 'Points')
      .find('dd')
      .should(($dd) => expect(Number($dd.text())).to.be.gte(3))
    cy.contains('button', 'Pause').click()
    cy.contains('button', 'Resume').should('be.visible')
    cy.contains('button', 'GPX').should('be.enabled')
    cy.get('.leaflet-overlay-pane path').should('have.length.at.least', 1)
    // The track is kept in this browser (saved a few seconds after the last change).
    cy.window({ timeout: 8000 }).should((win) => {
      expect(JSON.parse(win.localStorage.getItem('tools.speedometer.track.v1') ?? 'null')?.segments?.[0]?.length).to.be.gte(3)
    })
  })

  it('encodes text and Wi-Fi details, remembers the style and saves SVG and PNG', () => {
    visitHydrated('/projects/tools/qr-code', {
      onBeforeLoad(win) {
        win.localStorage.removeItem('tools.qr.style.v1')
      },
    })
    cy.contains('Fill in the content to make a code.').should('be.visible')
    cy.contains('button', /^SVG$/).should('be.disabled')
    cy.get('textarea').type('https://example.com')
    // 19 bytes need version 2 (25 × 25 modules) at level M.
    cy.get('svg[aria-label="QR code"]').should('have.attr', 'data-version', '2')
    cy.get('[data-testid=qr-info]').should('contain.text', '25 × 25 modules').and('contain.text', '19 bytes')
    cy.contains('button', /^SVG$/).click()
    cy.readFile('cypress/downloads/qr-text.svg').should('contain', '<svg').and('contain', 'viewBox="0 0 33 33"')
    cy.contains('button', /^PNG$/).click()
    cy.readFile('cypress/downloads/qr-text.png', 'binary').should((png: string) => {
      expect(png.startsWith('\x89PNG')).to.equal(true)
    })

    cy.get('[role=radiogroup][aria-label="Dots"]').contains('button', 'Rounded').click()
    cy.window().should((win) => {
      expect(JSON.parse(win.localStorage.getItem('tools.qr.style.v1') ?? '{}').dots).to.eq('rounded')
    })

    cy.contains('[role=radio]', 'Wi-Fi').click()
    cy.contains('label', 'Network name (SSID)').parent().find('input').type('Cafe;Net')
    cy.contains('label', /^Password$/).parent().find('input').should('have.attr', 'type', 'password').type('secret')
    cy.contains('summary', 'Encoded text').click()
    cy.get('[data-testid=qr-payload]').should('have.text', 'WIFI:T:WPA;S:Cafe\\;Net;P:secret;;')
    cy.get('svg[aria-label="QR code"]').should('exist')
  })

  it('decodes the example IC card and saves its history as CSV', () => {
    visitHydrated('/projects/tools/ic-card-reader')
    cy.contains('button', 'Read card').should('be.enabled')
    cy.contains('button', 'Show an example').click()
    cy.contains('This is a made-up card').should('be.visible')
    cy.get('[data-testid=ic-balance]').should('have.text', '¥2,250')
    // Newest first: a Yamanote line trip, charges, purchases with their time, a bus ride.
    cy.get('table tbody tr').should('have.length', 9)
    cy.get('table tbody tr')
      .first()
      .should('contain.text', 'Train fare')
      .and('contain.text', 'Ticket gate')
      .and('contain.text', '池袋')
      .and('contain.text', '品川')
      .and('contain.text', '−¥210')
    cy.get('table tbody tr').eq(1).should('contain.text', 'Charge').and('contain.text', '+¥1,000')
    cy.get('table tbody tr').eq(2).should('contain.text', 'Vending machine').and('contain.text', '08:15')
    cy.get('table tbody tr').eq(4).should('contain.text', 'Bus (PiTaPa)')
    // The oldest use has no use before it to work its amount out from.
    cy.get('table tbody tr').last().find('td').eq(4).should('have.text', '–')
    cy.contains('li', 'Commuter pass').should('contain.text', '新宿').and('contain.text', '渋谷').and('contain.text', 'Valid')
    cy.contains('button', 'Download CSV').click()
    // Named after the newest use on the card.
    cy.readFile('cypress/downloads/ic-card-history-2026-11-30.csv')
      .should('contain', '2026-11-30,,Train fare,Ticket gate,池袋,品川,-210,2250')
      .and('contain', '2026-11-28,08:15,Purchase,Vending machine,,,-160,1460')
  })
  it('types Cantonese into the text through a candidate window, like an input method', () => {
    visitHydrated('/projects/tools/cantonese-input', {
      onBeforeLoad(win) {
        win.localStorage.removeItem('tools.cantonese.settings.v2')
        win.localStorage.removeItem('tools.cantonese.learned.v1')
      },
    })
    const text = () => cy.get('[data-testid=cantonese-text]')
    const box = () => cy.get('[data-testid=cantonese-candidates]')
    const options = () => box().find('[role=option]')
    // The dictionary is fetched when the page opens.
    cy.contains('Loading the dictionary').should('not.exist')
    text().type('neihou')
    options().first().should('contain.text', '你好')
    // Space picks the highlighted candidate and closes the window.
    text().type(' ').should('have.value', '你好')
    box().should('not.exist')

    // Run together, with lei for nei: the whole sentence comes first, and
    // punctuation commits it in full width.
    text().type('leisikzofaanmei')
    options().first().should('contain.text', '你食咗飯未').and('contain.text', 'Sentence')
    text().type('?').should('have.value', '你好你食咗飯未？')

    // The arrows move the highlight; a number picks from the page.
    text().type('mgoi')
    options().first().should('contain.text', '唔該')
    text().type('{rightarrow}')
    options().eq(1).should('have.attr', 'aria-selected', 'true')
    text().type('1').should('have.value', '你好你食咗飯未？唔該')
    // Picking a word leaves the rest of the letters to go on with.
    text().type('ngodeiheoi')
    box().contains('[role=option] [lang=zh-HK]', /^我$/).click()
    text().should('have.value', '你好你食咗飯未？唔該我deiheoi')
    box().find('span.font-mono').should('have.text', 'deiheoi')
    // Esc drops the letters still being typed.
    text().type('{esc}').should('have.value', '你好你食咗飯未？唔該我')
    // Enter keeps the letters as typed.
    text().type('abc{enter}').should('have.value', '你好你食咗飯未？唔該我abc')
    box().should('not.exist')

    // A tap of Shift switches to English and back.
    text().type('{shift}')
    cy.get('[data-testid=cantonese-mode]').should('contain.text', 'English')
    text().type(' ok.').should('have.value', '你好你食咗飯未？唔該我abc ok.')
    box().should('not.exist')
    text().type('{shift}')
    cy.get('[data-testid=cantonese-mode]').should('contain.text', 'Chinese')

    // Yale with tone marks.
    cy.get('#cantonese-scheme').select('yale')
    text().type('néihhóu')
    options().first().should('contain.text', '你好')
    options().first().click()
    text().should('have.value', '你好你食咗飯未？唔該我abc ok.你好')
    cy.window().should((win) => {
      expect(JSON.parse(win.localStorage.getItem('tools.cantonese.settings.v2') ?? '{}').scheme).to.eq('yale')
      // Picked words are remembered, to come first next time.
      expect(JSON.parse(win.localStorage.getItem('tools.cantonese.learned.v1') ?? '{}')['你好']).to.be.gte(2)
    })
    cy.get('#cantonese-scheme').select('auto')

    // Place names by their English name, and the next word guessed from the one before.
    text().type('mongkok')
    options().first().should('contain.text', '旺角')
    text().type('{esc}')
    text().type('ngoseung')
    options().first().should('contain.text', '我想')
    text().type('{esc}')

    cy.window().then((win) => {
      cy.stub(win.navigator.clipboard, 'writeText').as('writeText').resolves()
    })
    cy.contains('button', 'Copy').click()
    cy.get('@writeText').should('have.been.calledWith', '你好你食咗飯未？唔該我abc ok.你好')
    cy.contains('button', /^Forget picked words/).click()
    cy.window().should((win) => expect(win.localStorage.getItem('tools.cantonese.learned.v1')).to.eq(null))
    cy.contains('button', 'Copied').should('be.visible')
  })
})
