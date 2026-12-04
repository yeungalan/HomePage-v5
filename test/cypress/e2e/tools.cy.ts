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
 *  - The unit converter converts both ways, reads sums and "5 ft to cm", lists
 *    every unit and remembers the choice; its extras convert mAh to Wh at a
 *    voltage (with the airline limits), watts to amps and cups to grams.
 *  - The time zone converter shows a moment in every place, moves it with the
 *    keyboard and typed times, adds places, suggests a time to meet, lists the
 *    differences and the day hour by hour, and opens shared links.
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
  { path: '/projects/tools/unit-converter', title: 'Unit Converter', control: 'Temperature' },
  { path: '/projects/tools/time-zone-converter', title: 'Time Zone Converter', control: 'Now' },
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
    // Enter picks the highlighted candidate, as Space does; Shift+Enter keeps the letters as typed.
    text().type('sikfaan{enter}').should('have.value', '你好你食咗飯未？唔該我食飯')
    text().type('abc{shift}{enter}').should('have.value', '你好你食咗飯未？唔該我食飯abc')
    box().should('not.exist')

    // A tap of Shift switches to English and back.
    text().type('{shift}')
    cy.get('[data-testid=cantonese-mode]').should('contain.text', 'English')
    text().type(' ok.').should('have.value', '你好你食咗飯未？唔該我食飯abc ok.')
    box().should('not.exist')
    text().type('{shift}')
    cy.get('[data-testid=cantonese-mode]').should('contain.text', 'Chinese')

    // Yale with tone marks.
    text().type('néihhóu')
    options().first().should('contain.text', '你好')
    options().first().click()
    text().should('have.value', '你好你食咗飯未？唔該我食飯abc ok.你好')
    // Picked words are remembered, to come first next time.
    cy.window().should((win) => {
      expect(JSON.parse(win.localStorage.getItem('tools.cantonese.learned.v1') ?? '{}')['你好']).to.be.gte(2)
    })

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
    cy.get('@writeText').should('have.been.calledWith', '你好你食咗飯未？唔該我食飯abc ok.你好')
    cy.contains('button', 'Copied').should('be.visible')
  })
  it('converts units both ways, reads sums and searches, and remembers the choice', () => {
    visitHydrated('/projects/tools/unit-converter', {
      onBeforeLoad(win) {
        win.localStorage.removeItem('tools.units.v1')
      },
    })
    const box = (side: 'From' | 'To') => cy.contains('label', new RegExp(`^${side}$`)).parent().find('input')
    const unit = (side: 'from' | 'to') => cy.get(`select[aria-label="Unit to convert ${side}"]`)
    const valueIn = (id: string) => cy.get(`li[data-unit="${id}"] [data-testid=unit-value]`)

    // Metres to feet to start with; either box can be typed in.
    box('From').type('{selectall}0.3048')
    box('To').should('have.value', '1')
    box('To').type('{selectall}12')
    box('From').should('have.value', '3.6576')
    valueIn('cm').should('have.text', '365.76')

    // Sums, and inches to feet exactly.
    unit('from').select('in')
    unit('to').select('ft')
    box('From').type('{selectall}5*12')
    box('To').should('have.value', '5')
    cy.contains('= 60 in').should('be.visible')
    valueIn('ftIn').should('have.text', '5 ft 0 in')
    box('From').type('{selectall}abc')
    cy.contains('Not a number').should('be.visible')

    // Swapping keeps the value and turns the units round.
    box('From').type('{selectall}1')
    cy.get('button[aria-label="Swap the units"]').click()
    unit('from').should('have.value', 'ft')
    box('To').should('have.value', '12')

    // Temperatures convert with their offset.
    cy.contains('[role=radio]', 'Temperature').click()
    box('From').type('{selectall}100')
    box('To').should('have.value', '212')
    valueIn('k').should('have.text', '373.15')

    // A typed conversion in the search box, picked with Enter.
    cy.get('input[aria-label="Search units"]').type('5 ft to cm')
    cy.get('[role=listbox] [role=option]').first().should('contain.text', '152.4')
    cy.get('input[aria-label="Search units"]').type('{enter}')
    cy.contains('[role=radio]', 'Length').should('have.attr', 'aria-checked', 'true')
    unit('from').should('have.value', 'ft')
    unit('to').should('have.value', 'cm')
    box('To').should('have.value', '152.4')

    // Units by their local name: 坪 is a tsubo.
    cy.get('input[aria-label="Search units"]').type('坪')
    cy.get('[role=listbox] [role=option]').first().should('contain.text', 'Tsubo').click()
    cy.contains('[role=radio]', 'Area').should('have.attr', 'aria-checked', 'true')
    unit('from').should('have.value', 'tsubo')
    valueIn('m2').should('have.text', '16.528926')

    cy.reload()
    cy.contains('[role=radio]', 'Area').should('have.attr', 'aria-checked', 'true')
    unit('from').should('have.value', 'tsubo')
    box('From').should('have.value', '5')
  })

  it('converts with the extras: mAh to Wh at a voltage with airline limits, watts to amps, cups to grams', () => {
    visitHydrated('/projects/tools/unit-converter', {
      onBeforeLoad(win) {
        win.localStorage.removeItem('tools.units.v1')
      },
    })
    const box = (side: 'From' | 'To') => cy.contains('label', new RegExp(`^${side}$`)).parent().find('input')
    const unit = (side: 'from' | 'to') => cy.get(`select[aria-label="Unit to convert ${side}"]`)
    const condition = () => cy.get('[data-testid=units-condition]')
    const rule = (name: string) => cy.get(`[data-testid=flight-rules] [data-rule=${name}]`)

    // A 10,000 mAh power bank at its 3.7 V cell voltage holds 37 Wh: fine to fly.
    cy.contains('[role=radio]', 'Battery').click()
    unit('from').should('have.value', 'mah')
    unit('to').should('have.value', 'wh')
    box('From').type('{selectall}10000')
    box('To').should('have.value', '37')
    condition().find('select').should('have.value', 'liion')
    rule('ok').should('have.attr', 'data-active', 'true')
    cy.contains('This battery holds 37 Wh.').should('be.visible')

    // At USB's 5 V it would be 50 Wh; a typed voltage shows as Custom.
    condition().find('select').select('usb')
    box('To').should('have.value', '50')
    condition().find('input').type('{selectall}10')
    box('To').should('have.value', '100')
    condition().find('select').should('have.value', 'custom')
    rule('ok').should('have.attr', 'data-active', 'true')

    // 30,000 mAh at 3.7 V is 111 Wh: only with the airline's approval.
    condition().find('select').select('liion')
    box('From').type('{selectall}30000')
    box('To').should('have.value', '111')
    rule('approval').should('have.attr', 'data-active', 'true')
    rule('ok').should('not.have.attr', 'data-active')

    // mAh to Ah doesn't depend on the voltage.
    unit('to').select('ah')
    box('To').should('have.value', '30')
    cy.get('[data-testid=condition-unused]').should('be.visible')

    // A 1,200 W hair dryer on Japan's 100 V mains draws 12 A.
    cy.contains('[role=radio]', 'Watts and amps').click()
    cy.get('[data-testid=flight-rules]').should('not.exist')
    condition().find('select').select('jp')
    box('From').type('{selectall}1200')
    box('To').should('have.value', '12')

    // The search box reaches the extras: a US cup of flour in grams.
    cy.get('input[aria-label="Search units"]').type('1 cup to g')
    cy.get('[role=listbox] [role=option]').first().should('contain.text', '125.39177').and('contain.text', 'Cooking')
    cy.get('input[aria-label="Search units"]').type('{enter}')
    cy.contains('[role=radio]', 'Cooking').should('have.attr', 'aria-checked', 'true')
    unit('from').should('have.value', 'cup-us')
    unit('to').should('have.value', 'g')
    box('To').should('have.value', '125.39177')
    condition().find('select').select('water')
    box('To').should('have.value', '236.58824')

    // The ingredient and the voltage are remembered.
    cy.reload()
    cy.contains('[role=radio]', 'Cooking').should('have.attr', 'aria-checked', 'true')
    condition().find('select').should('have.value', 'water')
    cy.contains('[role=radio]', 'Watts and amps').click()
    condition().find('select').should('have.value', 'jp')
  })

  it('converts a moment between time zones, by dragging, keys and typed times', () => {
    // Thu 3 Dec 2026, 9:28 am in Los Angeles: 2:28 am on Friday in Tokyo.
    cy.clock(Date.UTC(2026, 11, 3, 17, 28), ['Date'])
    visitHydrated('/projects/tools/time-zone-converter', {
      onBeforeLoad(win) {
        win.localStorage.setItem(
          'tools.timezone.v1',
          JSON.stringify({ places: [{ zone: 'America/Los_Angeles', abbr: 'PT' }, { zone: 'Asia/Tokyo', abbr: 'JST' }], hour12: true }),
        )
      },
    })
    const clock = (place: string) => cy.get(`li[data-place="${place}"] [data-time]`)
    clock('abbr:PT').should('have.attr', 'data-time', '09:28').and('have.attr', 'data-date', '2026-12-03')
    clock('abbr:JST').should('have.attr', 'data-time', '02:28').and('have.attr', 'data-date', '2026-12-04')
    cy.get('li[data-place="abbr:JST"]').should('contain.text', 'UTC+9 (+17 h)')
    cy.get('[data-testid=best-time]').invoke('text').should('match', /Best time: 4:00\sPM – 6:00\sPM in PT/)
    cy.contains('button', 'Now').should('have.attr', 'aria-pressed', 'true')

    // The arrow keys on a track step a quarter of an hour, and every place follows.
    cy.get('li[data-place="abbr:JST"] [role=slider]').focus().type('{rightarrow}')
    clock('abbr:JST').should('have.attr', 'data-time', '02:30')
    clock('abbr:PT').should('have.attr', 'data-time', '09:30')
    cy.contains('button', 'Now').should('have.attr', 'aria-pressed', 'false')
    // Clicking on a track sets the time there.
    cy.get('li[data-place="abbr:PT"] [role=slider]').then(($track) => {
      const rect = $track[0].getBoundingClientRect()
      cy.wrap($track).click(rect.width / 2, rect.height / 2)
    })
    clock('abbr:PT').should('have.attr', 'data-time', '12:00')
    clock('abbr:JST').should('have.attr', 'data-time', '05:00')

    // A typed time is shown in the first place; with a place, in that place.
    const search = () => cy.get('input[aria-label="Add a place or set a time"]')
    search().type('3pm')
    cy.get('[role=listbox] [role=option]').first().should('contain.text', 'in PT')
    search().type('{enter}')
    clock('abbr:PT').should('have.attr', 'data-time', '15:00')
    clock('abbr:JST').should('have.attr', 'data-time', '08:00').and('have.attr', 'data-date', '2026-12-04')
    search().type('9am JST{enter}')
    clock('abbr:JST').should('have.attr', 'data-time', '09:00')
    clock('abbr:PT').should('have.attr', 'data-time', '16:00')

    // Cities are added as new rows.
    search().type('london')
    cy.get('[role=listbox] [role=option]').first().should('contain.text', 'London').and('contain.text', 'United Kingdom')
    search().type('{enter}')
    clock('london').should('have.attr', 'data-time', '00:00').and('have.attr', 'data-date', '2026-12-04')

    // The 24-hour clock.
    cy.contains('button', 'More').click()
    cy.contains('[role=menuitemcheckbox]', '24-hour clock').click()
    clock('abbr:PT').should('have.text', '16:00')

    // How far apart the places are, and when that changes.
    cy.contains('[role=tab]', 'Time difference').click()
    cy.get('li[data-place="abbr:JST"] [data-diff]').should('have.attr', 'data-diff', '1020')
    cy.get('li[data-place="abbr:JST"]').should('contain.text', 'JST is 17 hours ahead of PT.').and('contain.text', 'the difference is +16 h')
    cy.contains('Clocks go forward 1 hour on').should('exist')

    // The first place's day hour by hour; picking a row shows that time.
    cy.contains('[role=tab]', 'Table').click()
    cy.get('[role=tabpanel] tbody tr').should('have.length', 24)
    cy.get('tbody tr[data-current]').should('contain.text', '16:00')
    cy.get('tbody tr').eq(7).click()
    cy.contains('[role=tab]', 'Converter').click()
    clock('abbr:PT').should('have.attr', 'data-time', '07:00')

    // Edit: remove a place; the list is remembered.
    cy.contains('button', 'Edit').click()
    cy.get('button[aria-label="Remove London"]').click()
    cy.get('li[data-place="london"]').should('not.exist')
    cy.contains('button', 'Done').click()
    cy.window().should((win) => {
      expect(JSON.parse(win.localStorage.getItem('tools.timezone.v1') ?? '{}').places).to.have.length(2)
    })
  })

  it('opens a shared time zone link', () => {
    visitHydrated('/projects/tools/time-zone-converter?p=hong-kong,Europe/Vilnius,UTC%2B05:30&t=2026-07-01T04:00Z')
    cy.get('li[data-place="hong-kong"] [data-time]').should('have.attr', 'data-time', '12:00')
    cy.get('li[data-place="Europe/Vilnius"] [data-time]').should('have.attr', 'data-time', '07:00')
    cy.get('li[data-place="UTC+05:30"] [data-time]').should('have.attr', 'data-time', '09:30')
    cy.get('li[data-place="Europe/Vilnius"]').should('contain.text', 'Vilnius')
    // The link's places aren't saved over the visitor's own, and the address is tidied.
    cy.location('search').should('eq', '')
    cy.contains('button', 'Now').should('have.attr', 'aria-pressed', 'false')
  })
})
