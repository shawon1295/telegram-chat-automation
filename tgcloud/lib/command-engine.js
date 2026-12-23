import { db, api, InputFile } from 'sdk';
import { eq, desc } from 'sdk/db';

import {
    rules,
    customCommands,
    activityLogs,
    appSettings
} from '../schema.js';

import { isAdminMessage } from './auth.js';

import {
    matchRule,
    validateSafeRegex
} from './matcher.js';

// ==================================================
// Telegram Chat Automation
// Command Engine v2
// Author: SHAWON
// ==================================================

const MAX_RULES_DISPLAY = 15;
const TELEGRAM_MESSAGE_LIMIT = 3900;
const MAX_RESTORE_FILE_BYTES = 20 * 1024 * 1024;

const BACKUP_FORMAT = 'shawon-chat-automation-backup';
const BACKUP_VERSION = 1;

const VALID_MODES = [
    'exact',
    'contains',
    'starts_with',
    'ends_with',
    'regex',
    'any'
];

const PUBLIC_COMMANDS = new Set([
    'start',
    'help',
    'menu'
]);

const ADMIN_COMMANDS = new Set([
    'rules',
    'create_rule',
    'edit_rule',
    'delete_rule',
    'toggle_rule',
    'test_rule',
    'settings',
    'stats',
    'backup',
    'restore',
    'regex_test'
]);

// --------------------------------------------------
// Telegram Message Sender
// --------------------------------------------------

async function sendText(chatId, text) {
    const content = String(text ?? '');

    if (!content) return;

    const limit = TELEGRAM_MESSAGE_LIMIT;

    let chunk = '';
    let units = 0;

    for (const character of content) {
        const charUnits = character.length;

        if (units + charUnits > limit) {
            await api.sendMessage({
                chat_id: chatId,
                text: chunk
            });

            chunk = '';
            units = 0;
        }

        chunk += character;
        units += charUnits;
    }

    if (chunk) {
        await api.sendMessage({
            chat_id: chatId,
            text: chunk
        });
    }
}

// --------------------------------------------------
// Command Parser
// --------------------------------------------------

function parseCommand(messageText) {
    if (typeof messageText !== 'string') {
        return null;
    }

    const text = messageText.trim();

    if (!text.startsWith('/')) {
        return null;
    }

    const firstSpace = text.search(/\s/);

    const rawCommand = firstSpace === -1
        ? text.slice(1)
        : text.slice(1, firstSpace);

    const command = rawCommand
        .split('@')[0]
        .toLowerCase();

    if (!/^[a-z0-9_]{1,32}$/.test(command)) {
        return null;
    }

    return {
        command,
        argumentText: firstSpace === -1
            ? ''
            : text.slice(firstSpace).trim()
    };
}

// --------------------------------------------------
// Pipe Argument Parser
// --------------------------------------------------

function parsePipeFields(text) {
    const fields = [];
    let current = '';

    for (let i = 0; i < text.length; i++) {
        const char = text[i];

        if (char === '\\' && i + 1 < text.length) {
            const next = text[i + 1];

            if (next === '|' || next === '\\') {
                current += next;
                i++;
                continue;
            }
        }

        if (char === '|') {
            fields.push(current.trim());
            current = '';
            continue;
        }

        current += char;
    }

    fields.push(current.trim());

    return fields;
}

// --------------------------------------------------
// Input Validators
// --------------------------------------------------

function parseId(value) {
    if (!/^[1-9]\d*$/.test(value)) {
        return null;
    }

    const id = Number(value);

    return Number.isSafeInteger(id) ? id : null;
}

function parsePriority(value, defaultValue = 0) {
    if (value === undefined || value === '') {
        return defaultValue;
    }

    if (!/^-?\d+$/.test(value)) {
        return null;
    }

    const number = Number(value);

    if (
        !Number.isSafeInteger(number) ||
        number < -100000 ||
        number > 100000
    ) {
        return null;
    }

    return number;
}

function parseCooldown(value, defaultValue = 0) {
    if (value === undefined || value === '') {
        return defaultValue;
    }

    if (!/^\d+$/.test(value)) {
        return null;
    }

    const seconds = Number(value);

    if (
        !Number.isSafeInteger(seconds) ||
        seconds < 0 ||
        seconds > 86400
    ) {
        return null;
    }

    return seconds;
}

function parseBoolean(value, defaultValue = false) {
    if (value === undefined || value === '') {
        return defaultValue;
    }

    const normalized = value.toLowerCase();

    if (['true', 'yes', '1', 'on'].includes(normalized)) {
        return true;
    }

    if (['false', 'no', '0', 'off'].includes(normalized)) {
        return false;
    }

    return null;
}

function validRuleFields(name, trigger, mode, response) {
    if (!name || name.length > 100) {
        return false;
    }

    if (!trigger || trigger.length > 500) {
        return false;
    }

    if (!VALID_MODES.includes(mode)) {
        return false;
    }

    if (!response || response.length > 4000) {
        return false;
    }

    if (mode === 'regex') {
        const validation = validateSafeRegex(trigger);

        if (!validation.valid) {
            return false;
        }
    }

    return true;
}

// --------------------------------------------------
// Start / Help / Menu
// --------------------------------------------------

async function handleStart(message) {
    const name = message.from?.first_name || 'there';

    await sendText(
        message.chat.id,
        `Hello, ${name}! 👋\n\n` +
        `Welcome to Chat Automation Bot.\n\n` +
        `I can automatically reply to messages ` +
        `based on configured rules.\n\n` +
        `Use /help to see available commands.`
    );
}

async function handleHelp(message) {
    const text =
        `📚 Chat Automation - Help\n\n` +
        `Public Commands:\n` +
        `/start - Start the bot\n` +
        `/help - Show help\n` +
        `/menu - Main menu\n\n` +
        `Admin Commands:\n` +
        `/rules - View all rules\n` +
        `/create_rule - Create a rule\n` +
        `/edit_rule - Edit a rule\n` +
        `/delete_rule - Delete a rule\n` +
        `/toggle_rule - Enable/Disable a rule\n` +
        `/test_rule - Test a rule\n` +
        `/regex_test - Test Regex patterns\n` +
        `/stats - View bot statistics\n` +
        `/settings - View bot settings\n` +
        `/backup - Export bot data\n` +
        `/restore - Restore bot data\n` +
        `/commands - List custom commands\n` +
        `/create_command - Create a custom command\n` +
        `/edit_command - Edit a custom command\n` +
        `/delete_command - Delete a custom command\n` +
        `/toggle_command - Enable/Disable a custom command\n` +
        `/set_rule_delay - Set delayed rule reply\n\n` +
        `Admin commands are restricted to the bot owner.`;

    await sendText(message.chat.id, text);
}

async function handleMenu(message) {
    const admin = isAdminMessage(message);

    let text =
        `🤖 Chat Automation Menu\n\n` +
        `/start - Start\n` +
        `/help - Help`;

    if (admin) {
        text +=
            `\n\n🔐 Admin Menu\n` +
            `/rules - View rules\n` +
            `/create_rule - Create rule\n` +
            `/edit_rule - Edit rule\n` +
            `/delete_rule - Delete rule\n` +
            `/toggle_rule - Toggle rule\n` +
            `/test_rule - Test rule\n` +
            `/regex_test - Test Regex\n` +
            `/stats - Statistics\n` +
            `/settings - Settings\n` +
            `/backup - Backup\n` +
            `/restore - Restore\n` +
            `/commands - Custom commands\n` +
            `/create_command - Create command\n` +
            `/edit_command - Edit command\n` +
            `/delete_command - Delete command\n` +
            `/toggle_command - Toggle command\n` +
            `/set_rule_delay - Set rule delay`;
    }

    await sendText(message.chat.id, text);
}

// --------------------------------------------------
// List Rules
// --------------------------------------------------

async function handleRules(message) {
    const allRules = await db
        .select()
        .from(rules)
        .orderBy(desc(rules.priority))
        .limit(MAX_RULES_DISPLAY)
        .all();

    if (!allRules.length) {
        await sendText(
            message.chat.id,
            '📭 No automation rules found.\n\n' +
            'Create your first rule using /create_rule.'
        );

        return;
    }

    const lines = [
        '📋 Automation Rules',
        '━━━━━━━━━━━━━━━━━━'
    ];

    for (const rule of allRules) {
        lines.push(
            `${rule.enabled ? '🟢' : '🔴'} #${rule.id} ${rule.name}`,
            `Trigger: ${rule.triggerText}`,
            `Mode: ${rule.matchMode}`,
            `Priority: ${rule.priority}`,
            `Case Sensitive: ${rule.caseSensitive ? 'Yes' : 'No'}`,
            `Cooldown: ${rule.cooldownSeconds || 0}s`,
            `Delay: ${rule.delaySeconds || 0}s`,
            `Chat ID: ${rule.chatId ?? 'All'}`,
            `User ID: ${rule.userId ?? 'All'}`,
            '──────────────────'
        );
    }

    if (allRules.length === MAX_RULES_DISPLAY) {
        lines.push(
            `Showing up to ${MAX_RULES_DISPLAY} rules.`
        );
    }

    await sendText(message.chat.id, lines.join('\n'));
}

// --------------------------------------------------
// Create Rule
// --------------------------------------------------

async function handleCreateRule(message, argumentText) {
    const fields = parsePipeFields(argumentText);

    if (fields.length < 4 || fields.length > 7) {
        await sendText(
            message.chat.id,
            '❌ Invalid format.\n\n' +
            'Usage:\n' +
            '/create_rule name | trigger | mode | response | priority | case_sensitive | cooldown\n\n' +
            'Example:\n' +
            '/create_rule Greeting | hello | contains | Hello! Welcome. | 10 | false | 60'
        );

        return;
    }

    const [
        name,
        trigger,
        mode,
        response,
        priorityText,
        caseText,
        cooldownText
    ] = fields;

    const priority = parsePriority(priorityText);
    const caseSensitive = parseBoolean(caseText);
    const cooldownSeconds = parseCooldown(cooldownText);

    if (
        !validRuleFields(name, trigger, mode, response) ||
        priority === null ||
        caseSensitive === null ||
        cooldownSeconds === null
    ) {
        await sendText(
            message.chat.id,
            '❌ Invalid rule data.\n\n' +
            'Valid modes: exact, contains, starts_with, ends_with, regex, any\n' +
            'Priority: -100000 to 100000\n' +
            'Case Sensitive: true or false\n' +
            'Cooldown: 0 to 86400 seconds'
        );

        return;
    }

    await db.insert(rules).values({
        name,
        triggerText: trigger,
        matchMode: mode,
        responseText: response,
        priority,
        caseSensitive,
        cooldownSeconds,
        enabled: true
    }).run();

    await sendText(
        message.chat.id,
        `✅ Rule created successfully!\n\n` +
        `Name: ${name}\n` +
        `Trigger: ${trigger}\n` +
        `Mode: ${mode}\n` +
        `Priority: ${priority}\n` +
        `Case Sensitive: ${caseSensitive ? 'Yes' : 'No'}\n` +
        `Cooldown: ${cooldownSeconds}s`
    );
}

// --------------------------------------------------
// Edit Rule
// --------------------------------------------------

async function handleEditRule(message, argumentText) {
    const fields = parsePipeFields(argumentText);

    if (fields.length !== 8) {
        await sendText(
            message.chat.id,
            '❌ Invalid format.\n\n' +
            'Usage:\n' +
            '/edit_rule ID | name | trigger | mode | response | priority | case_sensitive | cooldown\n\n' +
            'Example:\n' +
            '/edit_rule 1 | Greeting | hi | contains | Hello there! | 20 | false | 60'
        );

        return;
    }

    const [
        idText,
        name,
        trigger,
        mode,
        response,
        priorityText,
        caseText,
        cooldownText
    ] = fields;

    const id = parseId(idText);
    const priority = parsePriority(priorityText);
    const caseSensitive = parseBoolean(caseText);
    const cooldownSeconds = parseCooldown(cooldownText);

    if (
        id === null ||
        !validRuleFields(name, trigger, mode, response) ||
        priority === null ||
        caseSensitive === null ||
        cooldownSeconds === null
    ) {
        await sendText(
            message.chat.id,
            '❌ Invalid rule data.'
        );

        return;
    }

    const existing = await db
        .select()
        .from(rules)
        .where(eq(rules.id, id))
        .limit(1)
        .all();

    if (!existing.length) {
        await sendText(
            message.chat.id,
            `❌ Rule #${id} not found.`
        );

        return;
    }

    await db
        .update(rules)
        .set({
            name,
            triggerText: trigger,
            matchMode: mode,
            responseText: response,
            priority,
            caseSensitive,
            cooldownSeconds,
            lastTriggeredAt: null,
            updatedAt: new Date()
        })
        .where(eq(rules.id, id))
        .run();

    await sendText(
        message.chat.id,
        `✅ Rule #${id} updated successfully.\n` +
        `Cooldown: ${cooldownSeconds}s`
    );
}

// --------------------------------------------------
// Delete Rule
// --------------------------------------------------

async function handleDeleteRule(message, argumentText) {
    const id = parseId(argumentText);

    if (id === null) {
        await sendText(
            message.chat.id,
            'Usage:\n/delete_rule ID\n\nExample:\n/delete_rule 5'
        );

        return;
    }

    const existing = await db
        .select()
        .from(rules)
        .where(eq(rules.id, id))
        .limit(1)
        .all();

    if (!existing.length) {
        await sendText(
            message.chat.id,
            `❌ Rule #${id} not found.`
        );

        return;
    }

    await db
        .delete(rules)
        .where(eq(rules.id, id))
        .run();

    await sendText(
        message.chat.id,
        `🗑️ Rule #${id} deleted successfully.`
    );
}

// --------------------------------------------------
// Toggle Rule
// --------------------------------------------------

async function handleToggleRule(message, argumentText) {
    const id = parseId(argumentText);

    if (id === null) {
        await sendText(
            message.chat.id,
            'Usage:\n/toggle_rule ID\n\nExample:\n/toggle_rule 5'
        );

        return;
    }

    const existing = await db
        .select()
        .from(rules)
        .where(eq(rules.id, id))
        .limit(1)
        .all();

    if (!existing.length) {
        await sendText(
            message.chat.id,
            `❌ Rule #${id} not found.`
        );

        return;
    }

    const newStatus = !existing[0].enabled;

    await db
        .update(rules)
        .set({
            enabled: newStatus,
            updatedAt: new Date()
        })
        .where(eq(rules.id, id))
        .run();

    await sendText(
        message.chat.id,
        `${newStatus ? '🟢 Rule enabled' : '🔴 Rule disabled'}\n\n` +
        `Rule: #${id} - ${existing[0].name}`
    );
}

// --------------------------------------------------
// Test Rule
// --------------------------------------------------

async function handleTestRule(message, argumentText) {
    const fields = parsePipeFields(argumentText);

    if (fields.length !== 2 || !fields[1]) {
        await sendText(
            message.chat.id,
            'Usage:\n/test_rule ID | sample message\n\n' +
            'Example:\n/test_rule 1 | hello there'
        );

        return;
    }

    const id = parseId(fields[0]);
    const sample = fields[1];

    if (id === null || sample.length > 4096) {
        await sendText(
            message.chat.id,
            '❌ Invalid rule ID or test message.'
        );

        return;
    }

    const found = await db
        .select()
        .from(rules)
        .where(eq(rules.id, id))
        .limit(1)
        .all();

    if (!found.length) {
        await sendText(
            message.chat.id,
            `❌ Rule #${id} not found.`
        );

        return;
    }

    const rule = found[0];
    const result = matchRule(rule, sample);

    let output =
        `🧪 Rule Test Result\n` +
        `━━━━━━━━━━━━━━━━━━\n` +
        `Rule: #${id} - ${rule.name}\n` +
        `Mode: ${rule.matchMode}\n` +
        `Sample: ${sample}\n\n`;

    if (result.matched) {
        output += '✅ MATCHED';

        if (result.match) {
            output += `\nMatched Text: ${result.match}`;
        }

        if (result.captures?.length) {
            output += '\nCaptures:';

            result.captures.forEach((value, index) => {
                output += `\n${index + 1}: ${value}`;
            });
        }

        output += `\n\nConfigured Response:\n${rule.responseText}`;
    } else {
        output += '❌ NOT MATCHED';

        if (result.error) {
            output += `\nReason: ${result.error}`;
        }
    }

    await sendText(message.chat.id, output);
}

// --------------------------------------------------
// Regex Test
// --------------------------------------------------

async function handleRegexTest(message, argumentText) {
    const fields = parsePipeFields(argumentText);

    if (
        fields.length < 1 ||
        fields.length > 2 ||
        !fields[0]
    ) {
        await sendText(
            message.chat.id,
            '🧪 Regex Test\n\n' +
            'Usage:\n' +
            '/regex_test pattern\n' +
            '/regex_test pattern | sample message\n\n' +
            'Examples:\n' +
            '/regex_test ^hello$\n' +
            '/regex_test (hello) | hello there'
        );

        return;
    }

    const pattern = fields[0];
    const sample = fields[1];

    const validation = validateSafeRegex(pattern);

    if (!validation.valid) {
        await sendText(
            message.chat.id,
            '❌ Invalid or unsafe Regex\n\n' +
            `Pattern: ${pattern}\n` +
            `Reason: ${validation.error}`
        );

        return;
    }

    let output =
        '🧪 Regex Validation Result\n' +
        '━━━━━━━━━━━━━━━━━━\n' +
        'Status: ✅ VALID\n' +
        `Pattern: ${pattern}\n`;

    if (sample === undefined) {
        output +=
            '\nRegex syntax validation successful.\n' +
            'To test matching, provide a sample message:\n\n' +
            `/regex_test ${pattern} | sample message`;

        await sendText(message.chat.id, output);
        return;
    }

    if (!sample || sample.length > 4096) {
        await sendText(
            message.chat.id,
            '❌ Sample message must contain 1–4096 characters.'
        );

        return;
    }

    const result = matchRule(
        {
            matchMode: 'regex',
            triggerText: pattern,
            caseSensitive: false
        },
        sample
    );

    output +=
        `Sample: ${sample}\n\n` +
        `Result: ${result.matched ? '✅ MATCHED' : '❌ NOT MATCHED'}`;

    if (result.error) {
        output += `\nReason: ${result.error}`;
    }

    if (result.matched) {
        output += `\nMatched Text: ${result.match}`;

        if (result.captures?.length) {
            output += '\n\nCapture Groups:';

            result.captures.forEach((value, index) => {
                output += `\n${index + 1}: ${value ?? '(empty)'}`;
            });
        }
    }

    await sendText(message.chat.id, output);
}

// --------------------------------------------------
// Statistics
// --------------------------------------------------

async function handleStats(message) {
    try {
        const allRules = await db
            .select()
            .from(rules)
            .all();

        const recentLogs = await db
            .select()
            .from(activityLogs)
            .orderBy(desc(activityLogs.createdAt))
            .limit(100)
            .all();

        const totalRules = allRules.length;

        const enabledRules = allRules.filter(
            rule => rule.enabled
        ).length;

        const disabledRules = totalRules - enabledRules;

        const eventCounts = {};

        for (const log of recentLogs) {
            const event = String(log.event || 'unknown');

            eventCounts[event] =
                (eventCounts[event] || 0) + 1;
        }

        let output =
            '📊 Bot Statistics\n' +
            '━━━━━━━━━━━━━━━━━━\n\n' +

            '📋 Rules\n' +
            `Total: ${totalRules}\n` +
            `Enabled: ${enabledRules}\n` +
            `Disabled: ${disabledRules}\n\n` +

            '📝 Recent Activity\n' +
            `Records: ${recentLogs.length}` +
            ' (latest 100 maximum)\n';

        const events = Object.entries(eventCounts)
            .sort((a, b) => b[1] - a[1]);

        if (events.length > 0) {
            output += '\nEvent Breakdown:\n';

            for (const [event, count] of events) {
                output += `• ${event}: ${count}\n`;
            }
        } else {
            output += '\nNo activity recorded yet.\n';
        }

        await sendText(message.chat.id, output);

    } catch (error) {
        await sendText(
            message.chat.id,
            '❌ Unable to retrieve bot statistics.'
        );
    }
}

// --------------------------------------------------
// Settings Manager
// --------------------------------------------------

async function handleSettings(message, argumentText) {
    const fields = parsePipeFields(argumentText);
    const action = (fields[0] || 'list').toLowerCase();

    try {
        // List all settings
        if (action === 'list') {
            const settings = await db
                .select()
                .from(appSettings)
                .all();

            if (settings.length === 0) {
                await sendText(
                    message.chat.id,
                    '⚙️ No settings configured yet.'
                );

                return;
            }

            let output =
                '⚙️ Bot Settings\n' +
                '━━━━━━━━━━━━━━━━━━\n\n';

            for (const setting of settings) {
                output +=
                    `🔹 ${setting.key}\n` +
                    `Value: ${JSON.stringify(setting.value)}\n\n`;
            }

            await sendText(message.chat.id, output);
            return;
        }

        // Get a setting
        if (action === 'get') {
            const key = fields[1];

            if (!key) {
                await sendText(
                    message.chat.id,
                    'Usage:\n/settings get | key'
                );

                return;
            }

            const setting = await db
                .select()
                .from(appSettings)
                .where(eq(appSettings.key, key))
                .get();

            if (!setting) {
                await sendText(
                    message.chat.id,
                    `❌ Setting not found: ${key}`
                );

                return;
            }

            await sendText(
                message.chat.id,
                `⚙️ Setting: ${key}\n\n` +
                `Value: ${JSON.stringify(setting.value)}`
            );

            return;
        }

        // Create or update a setting
        if (action === 'set') {
            const key = fields[1];
            const rawValue = fields[2];

            if (
                fields.length !== 3 ||
                !key ||
                key.length > 100 ||
                rawValue === undefined ||
                rawValue.length > 3000
            ) {
                await sendText(
                    message.chat.id,
                    'Usage:\n/settings set | key | JSON value\n\n' +
                    'Example:\n' +
                    '/settings set | welcome_enabled | true'
                );

                return;
            }

            let value;

            try {
                value = JSON.parse(rawValue);
            } catch {
                await sendText(
                    message.chat.id,
                    '❌ Invalid JSON value.\n\n' +
                    'Examples: true, 100, "hello", {"mode":"auto"}'
                );

                return;
            }

            const existing = await db
                .select()
                .from(appSettings)
                .where(eq(appSettings.key, key))
                .get();

            if (existing) {
                await db
                    .update(appSettings)
                    .set({
                        value,
                        updatedAt: new Date()
                    })
                    .where(eq(appSettings.key, key))
                    .run();
            } else {
                await db
                    .insert(appSettings)
                    .values({
                        key,
                        value,
                        updatedAt: new Date()
                    })
                    .run();
            }

            await sendText(
                message.chat.id,
                `✅ Setting ${existing ? 'updated' : 'created'}.\n\n` +
                `Key: ${key}\n` +
                `Value: ${JSON.stringify(value)}`
            );

            return;
        }

        // Delete a setting
        if (action === 'delete') {
            const key = fields[1];

            if (!key) {
                await sendText(
                    message.chat.id,
                    'Usage:\n/settings delete | key'
                );

                return;
            }

            const existing = await db
                .select()
                .from(appSettings)
                .where(eq(appSettings.key, key))
                .get();

            if (!existing) {
                await sendText(
                    message.chat.id,
                    `❌ Setting not found: ${key}`
                );

                return;
            }

            await db
                .delete(appSettings)
                .where(eq(appSettings.key, key))
                .run();

            await sendText(
                message.chat.id,
                `✅ Setting deleted: ${key}`
            );

            return;
        }

        await sendText(
            message.chat.id,
            '⚙️ Settings Commands\n\n' +
            '/settings - List settings\n' +
            '/settings get | key\n' +
            '/settings set | key | JSON value\n' +
            '/settings delete | key'
        );

    } catch (error) {
        await sendText(
            message.chat.id,
            '❌ Unable to process settings.'
        );
    }
}


// --------------------------------------------------
// Backup / Restore
// --------------------------------------------------

async function handleBackup(message) {
    const [
        allRules,
        allCommands,
        allSettings
    ] = await Promise.all([
        db.select().from(rules).all(),
        db.select().from(customCommands).all(),
        db.select().from(appSettings).all()
    ]);

    const backup = {
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        exportedAt: new Date().toISOString(),
        included: [
            'rules',
            'customCommands',
            'appSettings'
        ],
        note: 'Activity logs are not included in this backup.',
        data: {
            rules: allRules,
            customCommands: allCommands,
            appSettings: allSettings
        }
    };

    const json = JSON.stringify(backup, null, 2);
    const bytes = new TextEncoder().encode(json);

    if (bytes.byteLength > MAX_RESTORE_FILE_BYTES) {
        await sendText(
            message.chat.id,
            '❌ Backup is larger than the 20 MB restore limit.'
        );

        return;
    }

    await api.sendDocument({
        chat_id: message.chat.id,
        document: new InputFile(
            bytes,
            'chat-automation-backup.json',
            { type: 'application/json' }
        ),
        caption:
            '✅ Chat Automation backup\n' +
            `Rules: ${allRules.length}\n` +
            `Custom commands: ${allCommands.length}\n` +
            `Settings: ${allSettings.length}\n` +
            'Activity logs are not included.'
    });
}

async function handleRestore(message) {
    if (!message.document) {
        await sendText(
            message.chat.id,
            '♻️ Restore backup\n\n' +
            'Attach your Chat Automation backup JSON file and use /restore as its caption.\n\n' +
            'Example: select the JSON file, then write /restore in the caption field.'
        );

        return;
    }

    await handleRestoreDocument(message);
}

// --------------------------------------------------
// Backup Validation
// --------------------------------------------------

function isPlainObject(value) {
    return value !== null &&
        typeof value === 'object' &&
        !Array.isArray(value);
}


function validateBackup(backup) {
    if (
        !isPlainObject(backup) ||
        backup.format !== BACKUP_FORMAT ||
        backup.version !== BACKUP_VERSION ||
        !isPlainObject(backup.data)
    ) {
        return 'Unsupported or invalid backup format.';
    }

    const {
        rules: backupRules,
        customCommands: backupCommands,
        appSettings: backupSettings
    } = backup.data;

    if (
        !Array.isArray(backupRules) ||
        !Array.isArray(backupCommands) ||
        !Array.isArray(backupSettings)
    ) {
        return 'Backup is missing one or more required data arrays.';
    }

    if (
        backupRules.length > 5000 ||
        backupCommands.length > 5000 ||
        backupSettings.length > 5000
    ) {
        return 'Backup contains too many records.';
    }

    // Validate automation rules
    for (const rule of backupRules) {
        if (
            !isPlainObject(rule) ||
            typeof rule.name !== 'string' ||
            !rule.name.trim() ||
            rule.name.length > 100 ||
            typeof rule.triggerText !== 'string' ||
            !rule.triggerText ||
            rule.triggerText.length > 500 ||
            !VALID_MODES.includes(rule.matchMode) ||
            typeof rule.responseText !== 'string' ||
            !rule.responseText ||
            rule.responseText.length > 4000
        ) {
            return 'Backup contains an invalid automation rule.';
        }

        if (
            rule.caseSensitive !== undefined &&
            typeof rule.caseSensitive !== 'boolean'
        ) {
            return 'Backup contains an invalid caseSensitive value.';
        }

        if (
            rule.enabled !== undefined &&
            typeof rule.enabled !== 'boolean'
        ) {
            return 'Backup contains an invalid enabled value.';
        }

        if (
            rule.priority !== undefined &&
            (
                !Number.isSafeInteger(rule.priority) ||
                rule.priority < -100000 ||
                rule.priority > 100000
            )
        ) {
            return 'Backup contains an invalid rule priority.';
        }

        if (
            rule.cooldownSeconds !== undefined &&
            (
                !Number.isSafeInteger(rule.cooldownSeconds) ||
                rule.cooldownSeconds < 0 ||
                rule.cooldownSeconds > 86400
            )
        ) {
            return 'Backup contains an invalid rule cooldown.';
        }

        if (
            rule.delaySeconds !== undefined &&
            (
                !Number.isSafeInteger(rule.delaySeconds) ||
                rule.delaySeconds < 0 ||
                rule.delaySeconds > 86400
            )
        ) {
            return 'Backup contains an invalid rule delay.';
        }

        for (const field of ['chatId', 'userId']) {
            if (
                rule[field] !== undefined &&
                rule[field] !== null &&
                !Number.isSafeInteger(rule[field])
            ) {
                return `Backup contains an invalid rule ${field}.`;
            }
        }

        if (rule.matchMode === 'regex') {
            const result = validateSafeRegex(rule.triggerText);

            if (!result.valid) {
                return `Backup contains an invalid Regex rule: ${rule.name}`;
            }
        }
    }

    // Validate custom commands
    for (const command of backupCommands) {
        if (
            !isPlainObject(command) ||
            typeof command.command !== 'string' ||
            !command.command.trim() ||
            command.command.length > 64 ||
            typeof command.responseText !== 'string' ||
            !command.responseText ||
            command.responseText.length > 4000
        ) {
            return 'Backup contains an invalid custom command.';
        }

        if (
            command.description !== undefined &&
            command.description !== null &&
            (
                typeof command.description !== 'string' ||
                command.description.length > 500
            )
        ) {
            return 'Backup contains an invalid command description.';
        }

        if (
            command.enabled !== undefined &&
            typeof command.enabled !== 'boolean'
        ) {
            return 'Backup contains an invalid command status.';
        }
    }

    // Validate application settings
    for (const setting of backupSettings) {
        if (
            !isPlainObject(setting) ||
            typeof setting.key !== 'string' ||
            !setting.key.trim() ||
            setting.key.length > 100 ||
            !Object.prototype.hasOwnProperty.call(setting, 'value')
        ) {
            return 'Backup contains an invalid setting.';
        }
    }

    return null;
}
// --------------------------------------------------
// Duplicate Rule Detection
// --------------------------------------------------


function ruleSignature(rule) {
    return JSON.stringify([
        rule.name,
        rule.triggerText,
        rule.matchMode,
        rule.caseSensitive ?? false,
        rule.responseText,
        rule.enabled !== false,
        rule.priority ?? 0,
        rule.cooldownSeconds ?? 0,
        rule.delaySeconds ?? 0,
        rule.chatId ?? null,
        rule.userId ?? null
    ]);
}

// --------------------------------------------------
// Restore Backup Document
// --------------------------------------------------

async function handleRestoreDocument(message) {
    const document = message.document;

    if (!document?.file_id) {
        await sendText(
            message.chat.id,
            '❌ No valid backup document was attached.'
        );

        return;
    }

    if (
        Number.isFinite(Number(document.file_size)) &&
        Number(document.file_size) > MAX_RESTORE_FILE_BYTES
    ) {
        await sendText(
            message.chat.id,
            '❌ Backup file is too large. Maximum restore size is 20 MB.'
        );

        return;
    }

    const bytes = await api.getFileContent(document.file_id);

    if (bytes.byteLength > MAX_RESTORE_FILE_BYTES) {
        await sendText(
            message.chat.id,
            '❌ Backup file is too large. Maximum restore size is 20 MB.'
        );

        return;
    }

    let backup;

    try {
        const json = new TextDecoder(
            'utf-8',
            { fatal: true }
        ).decode(bytes);

        backup = JSON.parse(json);

    } catch (error) {
        await sendText(
            message.chat.id,
            '❌ Could not read this file as valid UTF-8 JSON.'
        );

        return;
    }

    const validationError = validateBackup(backup);

    if (validationError) {
        await sendText(
            message.chat.id,
            `❌ Restore rejected: ${validationError}`
        );

        return;
    }

    const [
        existingRules,
        existingCommands,
        existingSettings
    ] = await Promise.all([
        db.select().from(rules).all(),
        db.select().from(customCommands).all(),
        db.select().from(appSettings).all()
    ]);

    const knownRuleSignatures = new Set(
        existingRules.map(ruleSignature)
    );

    const knownCommands = new Map(
        existingCommands.map(item => [item.command, item])
    );

    const knownSettings = new Map(
        existingSettings.map(item => [item.key, item])
    );

    let rulesAdded = 0;
    let rulesSkipped = 0;

    let commandsAdded = 0;
    let commandsUpdated = 0;

    let settingsAdded = 0;
    let settingsUpdated = 0;

    // ----------------------------------------------
    // Restore Rules
    // ----------------------------------------------

    for (const rule of backup.data.rules) {
        const signature = ruleSignature(rule);

        if (knownRuleSignatures.has(signature)) {
            rulesSkipped++;
            continue;
        }

        await db.insert(rules).values({
            name: rule.name,
            triggerText: rule.triggerText,
            matchMode: rule.matchMode,
            caseSensitive: Boolean(rule.caseSensitive),
            responseText: rule.responseText,
            enabled: rule.enabled !== false,

            priority: Number.isFinite(Number(rule.priority))
                ? Number(rule.priority)
                : 0,

            cooldownSeconds: Number.isFinite(Number(rule.cooldownSeconds))
                ? Math.max(
                    0,
                    Math.min(86400, Number(rule.cooldownSeconds))
                )
                : 0,

            delaySeconds: Number.isFinite(Number(rule.delaySeconds))
                ? Math.max(
                    0,
                    Math.min(86400, Number(rule.delaySeconds))
                )
                : 0,

            lastTriggeredAt: null,
            chatId: rule.chatId ?? null,
            userId: rule.userId ?? null
        }).run();

        knownRuleSignatures.add(signature);
        rulesAdded++;
    }

    // ----------------------------------------------
    // Restore Custom Commands
    // ----------------------------------------------

    for (const command of backup.data.customCommands) {
        const existing = knownCommands.get(command.command);

        if (existing?.id) {
            await db.update(customCommands)
                .set({
                    description: command.description ?? null,
                    responseText: command.responseText,
                    enabled: command.enabled !== false
                })
                .where(eq(customCommands.id, existing.id))
                .run();

            commandsUpdated++;

        } else if (knownCommands.has(command.command)) {
            // Ignore duplicate command entries inside the backup.
            continue;

        } else {
            await db.insert(customCommands).values({
                command: command.command,
                description: command.description ?? null,
                responseText: command.responseText,
                enabled: command.enabled !== false
            }).run();

            knownCommands.set(
                command.command,
                { command: command.command }
            );

            commandsAdded++;
        }
    }

    // ----------------------------------------------
    // Restore Settings
    // ----------------------------------------------

    for (const setting of backup.data.appSettings) {
        const existing = knownSettings.get(setting.key);

        if (existing) {
            await db.update(appSettings)
                .set({
                    value: setting.value,
                    updatedAt: new Date()
                })
                .where(eq(appSettings.key, setting.key))
                .run();

            settingsUpdated++;

        } else {
            await db.insert(appSettings).values({
                key: setting.key,
                value: setting.value,
                updatedAt: new Date()
            }).run();

            knownSettings.set(
                setting.key,
                { key: setting.key }
            );

            settingsAdded++;
        }
    }

    // ----------------------------------------------
    // Restore Summary
    // ----------------------------------------------

    await sendText(
        message.chat.id,

        '✅ Backup restore completed (merge mode).\n\n' +

        `Rules added: ${rulesAdded}\n` +
        `Rules skipped as duplicates: ${rulesSkipped}\n` +

        `Custom commands added: ${commandsAdded}\n` +
        `Custom commands updated: ${commandsUpdated}\n` +

        `Settings added: ${settingsAdded}\n` +
        `Settings updated: ${settingsUpdated}\n\n` +

        'Existing records were not deleted. ' +
        'Activity logs were not restored.'
    );
}

// --------------------------------------------------
// Main Command Processor
// --------------------------------------------------

export async function processCommand(message) {
    if (!message?.chat?.id) {
        return false;
    }

    if (message.from?.is_bot) {
        return false;
    }

    const commandText = typeof message.text === 'string'
        ? message.text
        : (
            typeof message.caption === 'string'
                ? message.caption
                : ''
        );

    const parsed = parseCommand(commandText);

    if (!parsed) {
        return false;
    }

    const {
        command,
        argumentText
    } = parsed;

    // ----------------------------------------------
    // Public Commands
    // ----------------------------------------------

    if (PUBLIC_COMMANDS.has(command)) {
        try {
            switch (command) {
                case 'start':
                    await handleStart(message);
                    return true;

                case 'help':
                    await handleHelp(message);
                    return true;

                case 'menu':
                    await handleMenu(message);
                    return true;
            }

        } catch (error) {
            console.error(
                'Public command error:',
                error
            );

            return true;
        }
    }

    // ----------------------------------------------
    // Ignore Unknown Commands
    // ----------------------------------------------

    if (!ADMIN_COMMANDS.has(command)) {
        return false;
    }

    // ----------------------------------------------
    // Admin Authentication
    // ----------------------------------------------

    if (!isAdminMessage(message)) {
        await sendText(
            message.chat.id,
            '⛔ Admin access required.'
        );

        return true;
    }

    // ----------------------------------------------
    // Admin Command Dispatcher
    // ----------------------------------------------

    try {
        switch (command) {
            case 'rules':
                await handleRules(message);
                return true;

            case 'create_rule':
                await handleCreateRule(message, argumentText);
                return true;

            case 'edit_rule':
                await handleEditRule(message, argumentText);
                return true;

            case 'delete_rule':
                await handleDeleteRule(message, argumentText);
                return true;

            case 'toggle_rule':
                await handleToggleRule(message, argumentText);
                return true;

            case 'test_rule':
                await handleTestRule(message, argumentText);
                return true;

            case 'regex_test':
                await handleRegexTest(message, argumentText);
                return true;

            case 'stats':
                await handleStats(message);
                return true;

            case 'settings':
                await handleSettings(message, argumentText);
                return true;

            case 'backup':
                await handleBackup(message);
                return true;

            case 'restore':
                await handleRestore(message);
                return true;

            default:
                return false;
        }

    } catch (error) {
        console.error(
            'Command engine error:',
            error
        );

        try {
            await sendText(
                message.chat.id,
                '⚠️ Something went wrong while processing this command.'
            );

        } catch (sendError) {
            console.error(
                'Command error response failed:',
                sendError
            );
        }

        return true;
    }
}