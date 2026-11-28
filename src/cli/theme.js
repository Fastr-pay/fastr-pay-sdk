/** Consistent, readable ANSI colors for the FastrPay CLI. */

const enabled = Boolean(process.stdout.isTTY && !process.env.NO_COLOR)
const palette = {
    brand: [80, 220, 145],
    accent: [80, 205, 220],
    selected: [255, 194, 105],
    arrow: [60, 220, 140],
    danger: [255, 55, 55],
    success: [95, 220, 145],
    muted: [135, 155, 180],
    body: [210, 221, 235],
}

function paint(text, role = 'body', bold = false) {
    if (!enabled) return String(text)
    const [red, green, blue] = palette[role] || palette.body
    const prefix = bold ? '\x1b[1m' : ''
    return `${prefix}\x1b[38;2;${red};${green};${blue}m${text}\x1b[0m`
}

module.exports = { paint }
