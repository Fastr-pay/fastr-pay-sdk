#!/usr/bin/env node

/** FastrPay terminal CLI entry point. */

const { ask, askHidden, selectMenuOption, waitForMenuKey } = require('../src/cli/confirm')
const { getConfigPath, loadConfig, saveConfig, validateBaseUrl } = require('../src/cli/config')
const {
    menuOptions,
    printCommandError,
    runDoctor,
    runSelectedAction,
    createCliClient,
} = require('../src/cli/commands')
const { paint } = require('../src/cli/theme')

function printHelp() {
    console.log(`
FastrPay CLI

Usage:
  fastrpay                 Open the interactive business menu
  fastrpay setup           Securely save API key and backend URL
  fastrpay doctor          Check backend connectivity and API key
  fastrpay --help          Show this help

Configuration priority:
  Environment variables > current directory .env > private user config
  Config file: ${getConfigPath()}
`)
}

function drawMenu(selected) {
    // Clear both the visible screen and scrollback so old menu frames do not stack.
    process.stdout.write('\x1b[2J\x1b[3J\x1b[H')
    console.log(`${paint('FastrPay', 'brand', true)}  ${paint('Business CLI', 'muted')}`)
    console.log(`${paint('Use ↑ ↓ to navigate, Enter to select, q to quit.', 'muted')}\n`)
    menuOptions.forEach((option, index) => {
        if (index === selected) {
            console.log(
                ` ${paint('>', 'arrow', true)} ${paint('●', 'danger')} ${paint(option, 'selected', true)}`,
            )
        } else {
            console.log(`   ${paint('●', 'muted')}  ${paint(option)}`)
        }
    })
}

function getActionContext(selected) {
    const fetching = new Map([
        [1, 'Fetching wallet data…'],
        [3, 'Fetching treasury and payroll-agent balances…'],
        [5, 'Fetching company wallets…'],
        [6, 'Fetching company wallets…'],
        [8, 'Fetching company wallets…'],
        [11, 'Fetching saved beneficiaries…'],
        [13, 'Fetching employee records…'],
        [15, 'Fetching employees and payroll-agent balance…'],
        [16, 'Fetching employees for selection…'],
        [17, 'Preparing protected-endpoint payment…'],
        [22, 'Fetching yield status…'],
    ])
    return fetching.get(selected) || `Opening ${menuOptions[selected]}…`
}

async function setup() {
    const existing = await loadConfig()
    const apiKey = await askHidden('Business API key (hidden): ')
    if (!apiKey) {
        console.log('Setup cancelled; no API key was saved.')
        return
    }
    const defaultUrl = existing.baseUrl
    let baseUrl
    while (!baseUrl) {
        const enteredUrl = await ask(`Backend URL [${defaultUrl}]: `)
        const candidate = enteredUrl || defaultUrl
        try {
            validateBaseUrl(candidate)
            baseUrl = candidate
        } catch (error) {
            console.error(paint(`Invalid backend URL: ${error.message}`, 'danger'))
        }
    }
    await saveConfig({ apiKey, baseUrl })
    console.log(`Secure config saved to ${getConfigPath()} (owner-only permissions).`)
}

async function runMenu(config) {
    const client = createCliClient(config)
    if (!client) {
        console.log('No API key configured. Run `fastrpay setup` first, or set FASTR_PAY_API_KEY.')
        return
    }
    while (true) {
        const selected = await selectMenuOption(menuOptions, drawMenu)
        if (selected === menuOptions.length - 1) return
        console.log(paint(`⏳ ${getActionContext(selected)}`, 'selected', true))
        try {
            await runSelectedAction(client, selected, config)
        } catch (error) {
            printCommandError(error)
        }
        console.log('\nPress any key to return to the menu...')
        await waitForMenuKey()
    }
}

async function main() {
    const command = process.argv[2]
    if (command === '--help' || command === '-h') return printHelp()
    if (command === 'setup') return setup()

    let config
    try {
        config = await loadConfig()
    } catch {
        console.error(
            'Configuration could not be loaded. Check the private config file permissions and URL.',
        )
        process.exitCode = 1
        return
    }

    if (command === 'doctor') {
        try {
            await runDoctor(config)
        } catch (error) {
            printCommandError(error)
            process.exitCode = 1
        }
        return
    }
    if (!command) return runMenu(config)

    console.error(`Unknown command: ${command}`)
    printHelp()
    process.exitCode = 1
}

main().catch(() => {
    console.error('FastrPay CLI failed unexpectedly; sensitive details were suppressed.')
    process.exitCode = 1
})
