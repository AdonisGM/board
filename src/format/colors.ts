// Colours are stored as tokens and resolved per theme by the renderer. The same
// token can mean different things by role: 'blue' as a fill is a pale tint, as
// ink it is a strong blue.
export const FILL_COLORS = ['yellow', 'peach', 'pink', 'green', 'blue', 'purple', 'white', 'grey'] as const
export const INK_COLORS = ['ink', 'terracotta', 'blue', 'green', 'purple'] as const
export const HEX_COLOR = '^#[0-9a-fA-F]{6}$'

export type FillToken = (typeof FILL_COLORS)[number]
export type InkToken = (typeof INK_COLORS)[number]

export const TEXT_SIZES = { small: 14, body: 16, large: 28, title: 48, huge: 96 } as const
export type TextSizeToken = keyof typeof TEXT_SIZES
