const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { URL } = require('node:url')
const { FastrPay } = require('../../index')

/**
 * Load and save the CLI's API key and backend URL without putting credentials
 * in project files.
 *
 * Configuration is resolved separately for each value, from highest to lowest
 * priority:
 *   1. FASTR_PAY_API_KEY / FASTR_PAY_BASE_URL in the process environment.
 *   2. The current working directory's .env file, loaded by process.loadEnvFile().
 *   3. The user's private config.json under XDG_CONFIG_HOME/fastrpay, or
 *      ~/.config/fastrpay when XDG_CONFIG_HOME is not set.
 *
 * Saving creates the config directory with owner-only permissions, writes the
 * file through a temporary path, and sets the file mode to 0600. Loading rejects
 * config files readable by other users on non-Windows systems. Backend URLs
 * must use HTTPS except when they point to localhost.
 */

function getConfigPath() {
    const root = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config')
    return path.join(root, 'fastrpay', 'config.json')
}

async function loadConfig() {
    try {
        process.loadEnvFile()
    } catch (error) {
        if (error.code !== 'ENOENT') {
            throw new Error('Could not load the local .env file.', { cause: error })
        }
    }

    let saved = {}
    try {
        const configPath = getConfigPath()
        const stat = await fs.stat(configPath)
        if (process.platform !== 'win32' && (stat.mode & 0o077) !== 0) {
            throw new Error(
                'Saved FastrPay config permissions are too open; run chmod 600 on the config file.',
            )
        }
        saved = JSON.parse(await fs.readFile(configPath, 'utf8'))
    } catch (error) {
        if (error.code !== 'ENOENT') throw error
    }

    const apiKey = process.env.FASTR_PAY_API_KEY || saved.apiKey || ''
    const baseUrl = process.env.FASTR_PAY_BASE_URL || saved.baseUrl || 'http://localhost:3000'
    validateBaseUrl(baseUrl)

    return { apiKey, baseUrl: baseUrl.replace(/\/$/, '') }
}

async function saveConfig({ apiKey, baseUrl, businessName, businessId }) {
    if (typeof apiKey !== 'string' || !apiKey.trim()) throw new Error('API key cannot be empty.')
    validateBaseUrl(baseUrl)
    const normalizedBaseUrl = baseUrl.trim().replace(/\/$/, '')
    const configPath = getConfigPath()
    const directory = path.dirname(configPath)
    await fs.mkdir(directory, { recursive: true, mode: 0o700 })
    await fs.chmod(directory, 0o700)

    const temporaryPath = `${configPath}.${process.pid}.tmp`
    const data =
        JSON.stringify(
            {
                apiKey: apiKey.trim(),
                baseUrl: normalizedBaseUrl,
                ...(businessName ? { businessName: businessName.trim() } : {}),
                ...(businessId ? { businessId: businessId.trim() } : {}),
            },
            null,
            2,
        ) + '\n'
    await fs.writeFile(temporaryPath, data, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
    await fs.rename(temporaryPath, configPath)
    await fs.chmod(configPath, 0o600)
}

function validateBaseUrl(baseUrl) {
    let parsedUrl
    try {
        parsedUrl = new URL(baseUrl)
    } catch {
        throw new Error('FASTR_PAY_BASE_URL must be a valid HTTP or HTTPS URL.')
    }
    if (
        !['http:', 'https:'].includes(parsedUrl.protocol) ||
        parsedUrl.username ||
        parsedUrl.password ||
        parsedUrl.search ||
        parsedUrl.hash
    ) {
        throw new Error(
            'FASTR_PAY_BASE_URL must use HTTP(S), without credentials, query, or fragment.',
        )
    }
    if (
        parsedUrl.protocol !== 'https:' &&
        !['localhost', '127.0.0.1', '::1'].includes(parsedUrl.hostname)
    ) {
        throw new Error('Non-local FastrPay backend URLs must use HTTPS.')
    }
}

function createClient(config) {
    if (!config.apiKey) return null
    return new FastrPay({ apiKey: config.apiKey, baseUrl: config.baseUrl })
}

module.exports = { createClient, getConfigPath, loadConfig, saveConfig, validateBaseUrl }
