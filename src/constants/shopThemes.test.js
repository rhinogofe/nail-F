import test from 'node:test'
import assert from 'node:assert/strict'
import { contrastRatio } from '../bookingSite/themePresets.js'
import { DEFAULT_COLORS, SHOP_THEMES, matchShopTheme, shopThemeVars } from './shopThemes.js'

test('shop themes restore their fonts from the three saved UI colors', () => {
  assert.equal(SHOP_THEMES.length, 5)
  for (const theme of SHOP_THEMES) {
    assert.deepEqual(Object.keys(theme.colors), Object.keys(DEFAULT_COLORS))
    const saved = { ui_brand_main: 'Studio' }
    for (const [key, value] of Object.entries(theme.colors)) saved[key] = value.toLowerCase()
    assert.equal(matchShopTheme(saved), theme)
    assert.equal(shopThemeVars(saved)['--theme-body'], JSON.stringify(theme.font))
  }
})

test('custom colors and the original shop defaults clear preset typography', () => {
  for (const colors of [DEFAULT_COLORS, { ...SHOP_THEMES[0].colors, ui_color_primary_light: '#FAFAFA' }]) {
    assert.equal(matchShopTheme(colors), undefined)
    const vars = shopThemeVars(colors)
    assert.equal(vars['--theme-body'], '')
    assert.equal(vars['--theme-display'], '')
    assert.equal(vars['--color-primary-light'], colors.ui_color_primary_light)
  }
})

test('shop theme button and label contrast is at least 4.5 to 1', () => {
  for (const { name, colors } of SHOP_THEMES) {
    const { ui_color_primary: main, ui_color_primary_dark: dark, ui_color_primary_light: light } = colors
    assert.ok(contrastRatio('#FFFFFF', main) >= 4.5, name)
    assert.ok(contrastRatio(main, light) >= 4.5, name)
    assert.ok(contrastRatio(dark, light) >= 4.5, name)
  }
})
