import { db, api } from 'sdk';
import { eq, desc } from 'sdk/db';

import {
    customCommands,
    rules,
    activityLogs
} from '../schema.js';

import { isAdminMessage } from './auth.js';
import {
    renderTemplate,
    sendText
} from './reply-engine.js';

const ADMIN_COMMANDS = new Set([
    'commands',
    'create_command',
    'edit_command',
    'delete_command',
    'toggle_command',
    'set_rule_delay'
]);

function parseCommand(text) {
    if (typeof text !== 'string' || !text.startsWith('/')) {
        return null;
    }

    const firstSpace = text.search(/\s/);

    const raw = firstSpace === -1
        ? text.slice(1)
        : text.slice(1, firstSpace);

    return {
        name: raw.split('@')[0].toLowerCase(),
        args: firstSpace === -1
            ? ''
            : text.slice(firstSpace).trim()
    };
}

function parseFields(text) {
    const result = [];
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
            result.push(current.trim());
            current = '';
            continue;
        }

        current += char;
    }

    result.push(current.trim());

    return result;
}

function validCommandName(name) {
    return /^[a-z][a-z0-9_]{0,31}$/.test(name);
}

async function logActivity(message, event, details) {
    try {
        await db.insert(activityLogs).values({
            event,
            chatId: message.chat.id,
            userId: message.from?.id ?? null,
            details
        }).run();
    } catch (error) {
        console.error('Automation activity log failed:', error);
    }
}

async function listCommands(message) {
    const rows = await db.select()
        .from(customCommands)
        .orderBy(desc(customCommands.id))
        .all();

    if (!rows.length) {
        await sendText(message.chat.id, 'No custom commands found.');
        return;
    }

    let output = 'CUSTOM COMMANDS\n\n';

    for (const item of rows) {
        output +=
            `ID: ${item.id}\n` +
            `Command: /${item.command}\n` +
            `Status: ${item.enabled ? 'Enabled' : 'Disabled'}\n` +
            `Description: ${item.description || '-'}\n\n`;
    }

    await sendText(message.chat.id, output);
}

async function createCommand(message, args) {
    const fields = parseFields(args);

    const name = (fields[0] || '').replace(/^\//, '').toLowerCase();
    const response = fields[1] || '';
    const description = fields[2] || null;

    if (
        fields.length < 2 ||
        !validCommandName(name) ||
        !response ||
        response.length > 4000 ||
        (description && description.length > 500)
    ) {
        await sendText(
            message.chat.id,
            'Usage:\n' +
            '/create_command | command_name | response | description\n\n' +
            'Example:\n' +
            '/create_command | welcome | Welcome {{first_name}}!'
        );
        return;
    }

    const existing = await db.select()
        .from(customCommands)
        .where(eq(customCommands.command, name))
        .get();

    if (existing) {
        await sendText(
            message.chat.id,
            'This command already exists. Use /edit_command.'
        );
        return;
    }

    await db.insert(customCommands).values({
        command: name,
        responseText: response,
        description,
        enabled: true
    }).run();

    await logActivity(message, 'custom_command_created', {
        command: name
    });

    await sendText(
        message.chat.id,
        `Custom command /${name} created successfully.`
    );
}

async function editCommand(message, args) {
    const fields = parseFields(args);

    const id = Number(fields[0]);
    const name = (fields[1] || '').replace(/^\//, '').toLowerCase();
    const response = fields[2] || '';
    const description = fields[3] || null;

    if (
        !Number.isSafeInteger(id) ||
        id < 1 ||
        !validCommandName(name) ||
        !response ||
        response.length > 4000
    ) {
        await sendText(
            message.chat.id,
            'Usage:\n' +
            '/edit_command | id | command_name | response | description'
        );
        return;
    }

    const existing = await db.select()
        .from(customCommands)
        .where(eq(customCommands.id, id))
        .get();

    if (!existing) {
        await sendText(message.chat.id, 'Command not found.');
        return;
    }

    const duplicate = await db.select()
        .from(customCommands)
        .where(eq(customCommands.command, name))
        .get();

    if (duplicate && duplicate.id !== id) {
        await sendText(message.chat.id, 'That command name is already in use.');
        return;
    }

    await db.update(customCommands)
        .set({
            command: name,
            responseText: response,
            description
        })
        .where(eq(customCommands.id, id))
        .run();

    await logActivity(message, 'custom_command_updated', {
        id,
        command: name
    });

    await sendText(message.chat.id, 'Custom command updated.');
}

async function deleteCommand(message, args) {
    const id = Number(args.trim());

    if (!Number.isSafeInteger(id) || id < 1) {
        await sendText(
            message.chat.id,
            'Usage: /delete_command | id'
        );
        return;
    }

    const existing = await db.select()
        .from(customCommands)
        .where(eq(customCommands.id, id))
        .get();

    if (!existing) {
        await sendText(message.chat.id, 'Command not found.');
        return;
    }

    await db.delete(customCommands)
        .where(eq(customCommands.id, id))
        .run();

    await logActivity(message, 'custom_command_deleted', {
        id,
        command: existing.command
    });

    await sendText(message.chat.id, 'Custom command deleted.');
}

async function toggleCommand(message, args) {
    const id = Number(args.trim());

    if (!Number.isSafeInteger(id) || id < 1) {
        await sendText(
            message.chat.id,
            'Usage: /toggle_command | id'
        );
        return;
    }

    const existing = await db.select()
        .from(customCommands)
        .where(eq(customCommands.id, id))
        .get();

    if (!existing) {
        await sendText(message.chat.id, 'Command not found.');
        return;
    }

    await db.update(customCommands)
        .set({
            enabled: !existing.enabled
        })
        .where(eq(customCommands.id, id))
        .run();

    await sendText(
        message.chat.id,
        `Command /${existing.command} is now ${!existing.enabled ? 'enabled' : 'disabled'}.`
    );
}

async function setRuleDelay(message, args) {
    const fields = parseFields(args);

    const id = Number(fields[0]);
    const seconds = Number(fields[1]);

    if (
        !Number.isSafeInteger(id) ||
        id < 1 ||
        !Number.isSafeInteger(seconds) ||
        seconds < 0 ||
        seconds > 86400
    ) {
        await sendText(
            message.chat.id,
            'Usage:\n/set_rule_delay | rule_id | seconds\n\n' +
            '0 = Immediate reply\n' +
            'Maximum = 86400 seconds (24 hours)'
        );
        return;
    }

    const rule = await db.select()
        .from(rules)
        .where(eq(rules.id, id))
        .get();

    if (!rule) {
        await sendText(message.chat.id, 'Rule not found.');
        return;
    }

    await db.update(rules)
        .set({
            delaySeconds: seconds,
            updatedAt: new Date()
        })
        .where(eq(rules.id, id))
        .run();

    await logActivity(message, 'rule_delay_updated', {
        ruleId: id,
        delaySeconds: seconds
    });

    await sendText(
        message.chat.id,
        `Rule #${id} delay updated to ${seconds} seconds.`
    );
}

export async function processAutomationCommand(message) {
    const text = message.text || message.caption || '';
    const parsed = parseCommand(text);

    if (!parsed || !ADMIN_COMMANDS.has(parsed.name)) {
        return false;
    }

    if (!isAdminMessage(message)) {
        await sendText(message.chat.id, 'Admin access required.');
        return true;
    }

    try {
        switch (parsed.name) {
            case 'commands':
                await listCommands(message);
                break;

            case 'create_command':
                await createCommand(message, parsed.args);
                break;

            case 'edit_command':
                await editCommand(message, parsed.args);
                break;

            case 'delete_command':
                await deleteCommand(message, parsed.args);
                break;

            case 'toggle_command':
                await toggleCommand(message, parsed.args);
                break;

            case 'set_rule_delay':
                await setRuleDelay(message, parsed.args);
                break;
        }

    } catch (error) {
        console.error('Automation command error:', error);

        await sendText(
            message.chat.id,
            'An error occurred while processing the command.'
        );
    }

    return true;
}

export async function processCustomCommand(message) {
    if (message.from?.is_bot) return false;

    const text = message.text || '';
    const parsed = parseCommand(text);

    if (!parsed) return false;

    // Built-in and admin commands are not custom commands.
    if (
        parsed.name === 'start' ||
        parsed.name === 'help' ||
        parsed.name === 'menu' ||
        ADMIN_COMMANDS.has(parsed.name)
    ) {
        return false;
    }

    const command = await db.select()
        .from(customCommands)
        .where(eq(customCommands.command, parsed.name))
        .get();

    if (!command || !command.enabled) {
        return false;
    }

    const response = renderTemplate(
        command.responseText,
        message
    );

    if (!response.trim()) return true;

    await sendText(
        message.chat.id,
        response,
        {
            replyToMessageId: message.message_id
        }
    );

    await logActivity(message, 'custom_command_executed', {
        commandId: command.id,
        command: command.command
    });

    return true;
}