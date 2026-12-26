import { UI_FORM_DEFAULTS } from './uiSettingsFields.js'

// The shop API persists these three colors. Keep each preset's combination stable
// so a saved shop gets the same typography on other devices.
function preset(name, font, display, primary, dark, light) {
  return {
    name, font, display,
    colors: { ui_color_primary: primary, ui_color_primary_dark: dark, ui_color_primary_light: light },
  }
}

export const SHOP_THEMES = [
  preset('ชมพูกุหลาบ', 'Prompt', 'Bodoni Moda', '#AA365E', '#70203F', '#FCE6EF'),
  preset('ม่วงลาเวนเดอร์', 'Mitr', 'Cormorant Garamond', '#7253A7', '#473171', '#F0EAFF'),
  preset('เขียวมัทฉะ', 'Sarabun', 'Cormorant Garamond', '#407356', '#254A36', '#E4F3E6'),
  preset('ฟ้าคราม', 'Kanit', 'Kanit', '#206E97', '#124164', '#E0F2FC'),
  preset('น้ำตาลมอคค่า', 'Noto Sans Thai', 'Bodoni Moda', '#905334', '#583420', '#FAEADB'),
]

export const DEFAULT_COLORS = {
  ui_color_primary: UI_FORM_DEFAULTS.ui_color_primary,
  ui_color_primary_dark: UI_FORM_DEFAULTS.ui_color_primary_dark,
  ui_color_primary_light: UI_FORM_DEFAULTS.ui_color_primary_light,
}

export function matchShopTheme(settings) {
  return SHOP_THEMES.find(theme => Object.entries(theme.colors).every(
    ([key, value]) => String(settings[key] || '').toUpperCase() === value
  ))
}

export function shopThemeVars(settings) {
  const preset = matchShopTheme(settings)
  return {
    '--color-primary': settings.ui_color_primary || DEFAULT_COLORS.ui_color_primary,
    '--color-primary-dark': settings.ui_color_primary_dark || DEFAULT_COLORS.ui_color_primary_dark,
    '--color-primary-light': settings.ui_color_primary_light || DEFAULT_COLORS.ui_color_primary_light,
    '--theme-body': preset ? '"' + preset.font + '"' : '',
    '--theme-display': preset ? '"' + preset.display + '"' : '',
  }
}
