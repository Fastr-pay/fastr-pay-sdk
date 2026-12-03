#!/usr/bin/env node

/** FastrPay terminal CLI entry point. */

const { ask, askHidden, confirmAction, selectMenuOption, waitForMenuKey } = require('../src/cli/confirm')
const { getConfigPath, loadConfig, saveConfig, validateBaseUrl } = require('../src/cli/config')
const {
    menuOptions,
    printCommandError,
    runDoctor,
    runSelectedAction,
    createCliClient,
} = require('../src/cli/commands')
const { paint } = require('../src/cli/theme')

async function withCliProgress(label, operation) {
    const width = 18
    let progress = 0
    const timer = setInterval(() => {
        progress = (progress + 1) % (width + 1)
        const bar = `${'='.repeat(progress)}>${' '.repeat(width - progress)}`
        process.stdout.write(`\r${paint(`[${bar}]`, 'selected', true)} ${paint(`${label}…`, 'selected')}`)
    }, 120)
    try {
        return await operation()
    } finally {
        clearInterval(timer)
        process.stdout.write('\r\x1b[2K')
    }
}

function printApiAccessSummary(plan) {
    const price = `${(plan.amount_minor / 100).toFixed(2)} ${plan.currency}`
    const interval = plan.billing_interval || 'monthly'
    const width = 58
    const line = ` ${'─'.repeat(width)} `
    const row = (text) => ` ${text}${' '.repeat(Math.max(0, width - text.length))} `

    console.log(`\n${paint(`┌${line}┐`, 'accent')}`)
    console.log(paint(row('FASTR~PAY  /  API ACCESS'), 'brand', true))
    console.log(paint(`├${line}┤`, 'accent'))
    console.log(` ${paint('PLAN', 'muted')}       ${paint(`${price} / ${interval}`, 'selected', true)}`)
    console.log(` ${paint('01', 'brand', true)}          Verify your purchase email`)
    console.log(` ${paint('02', 'brand', true)}          Scan the secure checkout QR`)
    console.log(` ${paint('03', 'brand', true)}          Key appears after payment confirmation`)
    console.log(paint(`└${line}┘`, 'accent'))
}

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
    const defaultUrl = existing.baseUrl !== 'http://localhost:3000' ? existing.baseUrl : ''
    let baseUrl
    while (!baseUrl) {
        const prompt = defaultUrl ? `Backend URL [${defaultUrl}]: ` : 'Backend URL: '
        const enteredUrl = await ask(prompt)
        const candidate = enteredUrl.trim() || defaultUrl
        if (!candidate) {
            console.error(paint('Enter your backend URL; no default backend is configured.', 'danger'))
            continue
        }
        try {
            validateBaseUrl(candidate)
            baseUrl = candidate.replace(/\/$/, '')
        } catch (error) {
            console.error(paint(`Invalid backend URL: ${error.message}`, 'danger'))
        }
    }
    const check = await withCliProgress('Checking API key', () =>
        fetch(`${baseUrl}/wallets`, { headers: { 'x-api-key': apiKey } }),
    )
    if (!check.ok) throw new Error('API key was not accepted; setup was not saved.')
    const businessName = (await ask('Business or organization name: ')).trim()
    if (!businessName) throw new Error('Business name is required; setup was not saved.')
    const update = await withCliProgress('Saving business profile', () =>
        fetch(`${baseUrl}/business/profile`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
            body: JSON.stringify({ businessName }),
        }),
    )
    let updateBody = {}
    try {
        updateBody = await update.json()
    } catch {
        // Keep the status-based error useful if the backend did not return JSON.
    }
    if (!update.ok) {
        const reason = updateBody.error || updateBody.message || `HTTP ${update.status}`
        throw new Error(`Business name could not be saved (${reason}); setup was not saved.`)
    }
    const { businessId } = updateBody
    await saveConfig({ apiKey, baseUrl, businessName, businessId })
    console.log(`Business ID: ${businessId}`)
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
    if (command === 'buy-api') {
        const plansResponse = await withCliProgress('Loading API plans', () =>
            fetch(`${config.baseUrl}/api-subscriptions/plans`),
        )
        if (!plansResponse.ok) throw new Error(`Could not load API plans (HTTP ${plansResponse.status}).`)
        const { plans = [] } = await plansResponse.json()
        if (!plans.length) throw new Error('No API plans are currently available.')
        const plan = plans[0]
        printApiAccessSummary(plan)
        if (!(await confirmAction('Start API access checkout?'))) {
            console.log('Checkout cancelled.')
            return
        }
        const email = (await ask('Email for verification and API key delivery: ')).trim()
        const send = await withCliProgress('Sending email verification code', () =>
            fetch(`${config.baseUrl}/api-subscriptions/email/send-code`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }),
            }),
        )
        if (!send.ok) {
            const body = await send.json().catch(() => ({}))
            throw new Error(body.error || `Could not send verification code (HTTP ${send.status}).`)
        }
        const code = await ask('Verification code: ')
        const checkout = await withCliProgress('Creating Razorpay checkout', () =>
            fetch(`${config.baseUrl}/api-subscriptions/checkout`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, code, planId: plan.public_id }),
            }),
        )
        const result = await checkout.json()
        if (!checkout.ok) throw new Error(result.error || 'Could not create checkout.')
        console.log('\nScan this QR with your phone to open Fastr~Pay checkout:')
        require('qrcode-terminal').generate(result.checkoutUrl, { small: true })
        console.log(`\nCheckout URL: ${result.checkoutUrl}`)
        console.log('Keep this terminal open. Your API key will appear here after payment verification.')
        const claimed = await withCliProgress('Waiting for payment confirmation', async () => {
            while (true) {
                const response = await fetch(`${config.baseUrl}/api-subscriptions/claim-key`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ subscriptionId: result.subscriptionId, claimToken: result.claimToken }),
                })
                const body = await response.json().catch(() => ({}))
                if (response.status === 429) {
                    await new Promise((resolve) => setTimeout(resolve, 10000))
                    continue
                }
                if (!response.ok) throw new Error(body.error || `Payment status check failed (HTTP ${response.status}).`)
                if (body.status === 'active' && body.apiKey) return body
                await new Promise((resolve) => setTimeout(resolve, 3000))
            }
        })
        console.log('\nPayment verified. Your one-time API key:')
        console.log(claimed.apiKey)
        console.log(`Business ID: ${claimed.businessId}`)
        console.log('Run `fastrpay setup` to verify this key, enter your business name, and save credentials securely.')
        return
    }
    if (!command) return runMenu(config)

    console.error(`Unknown command: ${command}`)
    printHelp()
    process.exitCode = 1
}

main().catch((error) => {
    console.error(`FastrPay CLI: ${error.message || 'command failed'}`)
    process.exitCode = 1
})
