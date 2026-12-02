/**
 * Verifies the arrow graphs posts can draw (homepage/src/components/Post/graph/).
 *
 * The demo post at /posts/test carries a "Graphs" section: ```graph blocks of
 * sentences such as `A -> B -[label]-> C`, and inline code starting with
 * `graph:` that draws the arrows inside a paragraph. This spec checks they
 * become diagrams rather than code, that a graph too wide for a phone turns
 * top to bottom, and that the Markdown version reads them as plain arrows.
 */
const GRAPH_POST = '/posts/test'

/** The diagram currently shown for a figure (a wide graph also carries a hidden vertical copy). */
const visibleSvg = (text: string) => cy.contains('figure', text).find('svg[role="img"]').filter(':visible')

describe('Arrow graphs in posts', () => {
  beforeEach(() => {
    cy.viewport(1600, 900)
    cy.visit(GRAPH_POST)
    cy.get('#graphs').should('exist')
  })

  it('draws every ```graph block as a diagram', () => {
    // A block that fails to render stays a code block or shows an error box.
    cy.get('code.language-graph').should('not.exist')
    cy.contains('Graph could not be drawn').should('not.exist')

    visibleSvg('Getting a student visa')
      .should('have.length', 1)
      .and('have.attr', 'aria-label')
      .and('contain', 'Visa issued? —yes→ Fly to Tokyo')

    // Nodes and arrowheads are drawn, not just the text.
    visibleSvg('Home network').find('rect').should('have.length.at.least', 7)
    visibleSvg('Home network').find('polygon').should('have.length.at.least', 7)
  })

  it('draws inline graphs inside their sentence', () => {
    cy.contains('h3', 'Inside a sentence')
      .next('p')
      .within(() => {
        cy.get('[data-inline-graph]').should('have.length', 4)
        cy.contains('[data-inline-graph]', 'Shinagawa').should('be.visible')
        // A bare `graph:` with nothing after it is still ordinary code.
        cy.contains('code', /^graph:$/).should('exist')
      })
  })

  it('turns a wide graph top to bottom on a phone', () => {
    const shape = ($svg: JQuery<SVGElement>) => Number($svg.attr('width')) > Number($svg.attr('height'))

    visibleSvg('羽田空港').should(($svg) => expect(shape($svg), 'wider than tall').to.equal(true))
    cy.viewport(390, 844)
    visibleSvg('羽田空港').should(($svg) => expect(shape($svg), 'wider than tall').to.equal(false))
  })

  it('reads inline graphs as plain arrows in the Markdown version', () => {
    cy.request({ url: GRAPH_POST, headers: { Accept: 'text/markdown' } }).then(({ body }) => {
      expect(body).to.contain('Haneda —Keikyu→ Shinagawa —Yamanote→ Shibuya')
      expect(body).to.contain('Tokyo ↔ Osaka')
      // ```graph blocks stay as their source, which reads fine as text.
      expect(body).to.contain('```graph\ntitle: Getting a student visa')
    })
  })
})
