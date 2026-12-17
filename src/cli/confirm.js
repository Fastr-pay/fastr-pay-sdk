const readline = require('node:readline')
const { createInterface } = require('node:readline/promises')
const { paint } = require('./theme')

/** Terminal input helpers. Hidden prompts mask typed characters. */

async function ask(question, { paintQuestion = true } = {}) {
    const terminal = createInterface({ input: process.stdin, output: process.stdout })
    try {
        return (
            await terminal.question(paintQuestion ? paint(question, 'accent') : question)
        ).trim()
    } finally {
        terminal.close()
    }
}

function askNumeric(question, { decimals = 6, initialValue = '' } = {}) {
    if (!process.stdin.isTTY || !process.stdout.isTTY) return ask(question)
    const wasRaw = process.stdin.isRaw
    process.stdout.write(paint(question, 'accent'))
    process.stdin.setRawMode(true)
    process.stdin.resume()
    readline.emitKeypressEvents(process.stdin)
    let value = String(initialValue)
    process.stdout.write(value)

    return new Promise((resolve) => {
        const cleanup = () => {
            process.stdin.removeListener('keypress', onKeypress)
            process.stdin.setRawMode(wasRaw)
            process.stdin.pause()
            process.stdout.write('\n')
        }
        const redraw = () => {
            process.stdout.write(`\r${paint(question, 'accent')}${value}\x1b[K`)
        }
        const onKeypress = (character, key = {}) => {
            if (key.name === 'return') {
                cleanup()
                resolve(value.replace(/\.$/, ''))
            } else if (key.name === 'backspace' || character === '\x7f' || character === '\b') {
                if (value) {
                    value = value.slice(0, -1)
                    process.stdout.write('\b \b')
                }
            } else if (key.ctrl && key.name === 'u') {
                value = ''
                redraw()
            } else if (character && !key.ctrl && !key.meta) {
                const match = character.match(/^[0-9.]$/)
                if (!match) return
                if (character === '.') {
                    if (decimals === 0 || value.includes('.')) return
                } else if (value.includes('.') && value.split('.')[1].length >= decimals) {
                    return
                }
                value += character
                process.stdout.write(character)
            }
        }
        process.stdin.on('keypress', onKeypress)
    })
}

async function askWithDefault(question, currentValue = '') {
    const current = String(currentValue ?? '')
    const answer = await ask(`${question} [${current}]: `)
    return answer === '' ? current : answer
}

async function askHidden(question) {
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
        throw new Error('Hidden input needs an interactive terminal.')
    }
    process.stdout.write(paint(question, 'accent'))
    process.stdin.setRawMode(true)
    process.stdin.resume()
    readline.emitKeypressEvents(process.stdin)
    const characters = []
    let cursor = 0

    return new Promise((resolve) => {
        const cleanup = () => {
            process.stdin.removeListener('keypress', onKeypress)
            process.stdin.setRawMode(false)
            process.stdin.pause()
            process.stdout.write('\n')
        }
        const redraw = () => {
            process.stdout.write(
                `\r${paint(question, 'accent')}${'*'.repeat(characters.length)}\x1b[K`,
            )
            const trailing = characters.length - cursor
            if (trailing > 0) process.stdout.write(`\x1b[${trailing}D`)
        }
        const erasePrevious = () => {
            if (cursor === 0) return
            characters.splice(cursor - 1, 1)
            cursor -= 1
            redraw()
        }
        const onKeypress = (character, key = {}) => {
            if (key.name === 'return') {
                cleanup()
                resolve(characters.join(''))
            } else if (key.name === 'backspace' || character === '\x7f' || character === '\b') {
                erasePrevious()
            } else if (key.name === 'delete') {
                if (cursor < characters.length) {
                    characters.splice(cursor, 1)
                    redraw()
                }
            } else if (key.name === 'left' || (key.ctrl && key.name === 'a')) {
                cursor = key.ctrl ? 0 : Math.max(0, cursor - 1)
                redraw()
            } else if (key.name === 'right' || (key.ctrl && key.name === 'e')) {
                cursor = key.ctrl ? characters.length : Math.min(characters.length, cursor + 1)
                redraw()
            } else if (key.name === 'home') {
                cursor = 0
                redraw()
            } else if (key.name === 'end') {
                cursor = characters.length
                redraw()
            } else if (key.ctrl && key.name === 'u') {
                characters.length = 0
                cursor = 0
                redraw()
            } else if (key.ctrl && key.name === 'w') {
                while (cursor > 0 && characters[cursor - 1] === ' ') erasePrevious()
                while (cursor > 0 && characters[cursor - 1] !== ' ') erasePrevious()
            } else if (key.ctrl && key.name === 'c') {
                cleanup()
                resolve('')
            } else if (character && !key.ctrl && !key.meta) {
                const inserted = [...character]
                characters.splice(cursor, 0, ...inserted)
                cursor += inserted.length
                redraw()
            }
        }
        process.stdin.on('keypress', onKeypress)
    })
}

async function confirmAction(summary, confirmationText = 'YES') {
    console.log(`\n${paint('⚠', 'danger', true)} ${paint(summary, 'selected', true)}`)
    const answer = await ask(
        `${paint('›', 'arrow', true)} Type '${paint(confirmationText, 'danger', true)}' ${paint('to continue; anything else cancels:', 'muted')} `,
        { paintQuestion: false },
    )
    return answer.toUpperCase() === confirmationText
}

function selectMenuOption(options, drawMenu, { axis = 'vertical' } = {}) {
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
        throw new Error('Interactive menu needs a terminal. Run fastrpay --help for commands.')
    }
    const wasRaw = process.stdin.isRaw
    let selected = 0
    process.stdin.setRawMode(true)
    process.stdin.resume()
    readline.emitKeypressEvents(process.stdin)

    return new Promise((resolve) => {
        const cleanup = () => {
            process.stdin.removeListener('keypress', onKeypress)
            process.stdin.setRawMode(wasRaw)
            process.stdin.pause()
            process.stdout.write('\n')
        }
        let hasDrawn = false
        const onKeypress = (_character, key = {}) => {
            if (axis === 'horizontal' && key.name === 'left')
                selected = (selected + options.length - 1) % options.length
            else if (axis === 'horizontal' && key.name === 'right')
                selected = (selected + 1) % options.length
            else if (axis === 'vertical' && key.name === 'up')
                selected = (selected + options.length - 1) % options.length
            else if (axis === 'vertical' && key.name === 'down')
                selected = (selected + 1) % options.length
            else if (key.name === 'return') {
                cleanup()
                resolve(selected)
                return
            } else if (key.name === 'q' || (key.ctrl && key.name === 'c')) {
                cleanup()
                resolve(options.length - 1)
                return
            } else return
            drawMenu(selected, hasDrawn)
            hasDrawn = true
        }
        process.stdin.on('keypress', onKeypress)
        drawMenu(selected, false)
        hasDrawn = true
    })
}

async function waitForMenuKey() {
    process.stdin.setRawMode(true)
    process.stdin.resume()
    readline.emitKeypressEvents(process.stdin)
    await new Promise((resolve) => process.stdin.once('keypress', resolve))
    process.stdin.setRawMode(false)
    process.stdin.pause()
}

module.exports = {
    ask,
    askNumeric,
    askWithDefault,
    askHidden,
    confirmAction,
    selectMenuOption,
    waitForMenuKey,
}
