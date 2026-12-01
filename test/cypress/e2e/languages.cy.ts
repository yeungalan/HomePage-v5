/**
 * Verifies that the site displays correctly in every supported UI language.
 *
 * The server renders every page in the visitor's language (homepage/src/proxy.ts
 * picks it from the `locale` cookie, else Accept-Language), so:
 *   1. The HTML itself arrives translated, with the right <html lang>: the page
 *      never shows English before switching.
 *   2. With a locale chosen (the cookie, exactly how the app remembers a
 *      returning visitor's choice), every page renders in that language with
 *      no Next.js error overlay.
 *   3. A choice saved before the cookie existed (localStorage only) is carried
 *      over.
 *   4. The footer language switcher changes the language and persists it.
 */
import { LOCALES, ROUTES } from '../support/locales'

/** Assert the page mounted without a Next.js dev/runtime error overlay. */
const assertNoErrorOverlay = () => {
  cy.get('nextjs-portal', { timeout: 1000 }).should('not.exist')
  cy.contains(/Application error|Unhandled Runtime Error|This page could not be found/i).should(
    'not.exist',
  )
}

/** Visit a page as a visitor who picked `code` in the footer (the cookie the server reads). */
const visitWithLocale = (path: string, code: string) => {
  cy.setCookie('locale', code)
  cy.visit(path)
}

describe('Multi-language display', () => {
  LOCALES.forEach((locale) => {
    describe(`Locale: ${locale.fullLabel} (${locale.code})`, () => {
      it('serves HTML that is already translated', () => {
        for (const headers of [{ Cookie: `locale=${locale.code}` }, { 'Accept-Language': `${locale.code},en;q=0.5` }]) {
          cy.request({ url: '/', headers }).then(({ body }) => {
            expect(body).to.include(`<html lang="${locale.code}"`)
            expect(body).to.include(locale.home.navPosts)
            expect(body).to.include(locale.home.quickLinksTitle)
          })
        }
      })

      it('renders the home page with the correct translations', () => {
        visitWithLocale('/', locale.code)

        // The <html lang> attribute is kept in sync with the active locale.
        cy.get('html').should('have.attr', 'lang', locale.code)

        // Navigation labels are translated.
        cy.contains(locale.home.navHome).should('be.visible')
        cy.contains(locale.home.navGoals).should('be.visible')
        cy.contains(locale.home.navPosts).should('be.visible')

        // Footer "quick links" heading is translated.
        cy.contains(locale.home.quickLinksTitle).should('be.visible')

        // The language switcher trigger shows this locale's short label.
        cy.get('button[aria-haspopup="listbox"]').should('contain.text', locale.shortLabel)

        assertNoErrorOverlay()
      })

      ROUTES.forEach((route) => {
        it(`renders ${route} without errors`, () => {
          visitWithLocale(route, locale.code)
          cy.get('body').should('be.visible')
          cy.get('html').should('have.attr', 'lang', locale.code)
          assertNoErrorOverlay()
        })
      })
    })
  })

  it('picks the browser language when none was chosen, and the cookie over it', () => {
    cy.request({ url: '/projects', headers: { 'Accept-Language': 'fr-FR,fr;q=0.9,zh-TW;q=0.8,en;q=0.5' } })
      .its('body')
      .should('include', '<html lang="zh-HK"')
    cy.request({ url: '/projects', headers: { 'Accept-Language': 'fr-FR,fr;q=0.9' } })
      .its('body')
      .should('include', '<html lang="en-US"')
    cy.request({ url: '/projects', headers: { 'Accept-Language': 'zh-TW', Cookie: 'locale=ja-JP' } })
      .its('body')
      .should('include', '<html lang="ja-JP"')
  })

  it('carries over a language chosen before the cookie existed', () => {
    cy.visit('/', {
      onBeforeLoad(win) {
        win.localStorage.setItem('locale', 'ja-JP')
      },
    })
    // The page reloads once in the stored language and remembers it in the cookie.
    cy.get('html').should('have.attr', 'lang', 'ja-JP')
    cy.contains('クイックリンク').should('be.visible')
    cy.getCookie('locale').should('have.property', 'value', 'ja-JP')
  })

  it('switches language through the footer switcher and persists it', () => {
    visitWithLocale('/', 'en-US')

    cy.contains('Quick links').should('be.visible')
    cy.revealFooter()

    // Open the switcher and pick Japanese.
    cy.get('button[aria-haspopup="listbox"]').click()
    cy.get('ul[role="listbox"]').should('be.visible')
    cy.get('li[role="option"]').contains('日本語').click()

    // The page reloads in Japanese...
    cy.get('html').should('have.attr', 'lang', 'ja-JP')
    cy.get('button[aria-haspopup="listbox"]').should('contain.text', 'JA')
    cy.contains('クイックリンク').should('be.visible')

    // ...and the choice is remembered for the next visit.
    cy.getCookie('locale').should('have.property', 'value', 'ja-JP')
    cy.window().its('localStorage.locale').should('eq', 'ja-JP')
  })
})
