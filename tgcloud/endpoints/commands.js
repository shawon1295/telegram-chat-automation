import { db, EndpointError } from 'sdk';
import { eq, desc } from 'sdk/db';

import { customCommands } from '../schema.js';
import { isAdminEndpoint } from '../lib/auth.js';

function fail(message, code = 'INVALID_INPUT') {
    throw new EndpointError(message, { code });
}

function validateCommand(command) {
    const name = String(command?.command || '')
        .replace(/^\//, '')
        .toLowerCase();

    const responseText = String(command?.responseText || '');
    const description = command?.description
        ? String(command.description)
        : null;

    if (!/^[a-z][a-z0-9_]{0,31}$/.test(name)) {
        fail('Invalid command name.');
    }

    if (!responseText || responseText.length > 4000) {
        fail('Response must contain 1–4000 characters.');
    }

    if (description && description.length > 500) {
        fail('Description is too long.');
    }

    return {
        command: name,
        responseText,
        description,
        enabled: command.enabled !== false
    };
}

export default async function (input, ctx) {
    if (!isAdminEndpoint(ctx)) {
        fail('Admin access required.', 'FORBIDDEN');
    }

    const action = input?.action;

    if (action === 'list') {
        return await db.select()
            .from(customCommands)
            .orderBy(desc(customCommands.id))
            .all();
    }

    if (action === 'create') {
        const data = validateCommand(input.command);

        const existing = await db.select()
            .from(customCommands)
            .where(eq(customCommands.command, data.command))
            .get();

        if (existing) fail('Command already exists.', 'DUPLICATE');

        await db.insert(customCommands).values(data).run();

        return { success: true };
    }

    if (action === 'update') {
        const id = Number(input.id);
        const data = validateCommand(input.command);

        if (!Number.isSafeInteger(id) || id < 1) {
            fail('Invalid command ID.');
        }

        const existing = await db.select()
            .from(customCommands)
            .where(eq(customCommands.id, id))
            .get();

        if (!existing) fail('Command not found.', 'NOT_FOUND');

        const duplicate = await db.select()
            .from(customCommands)
            .where(eq(customCommands.command, data.command))
            .get();

        if (duplicate && duplicate.id !== id) {
            fail('Command name already exists.', 'DUPLICATE');
        }

        await db.update(customCommands)
            .set(data)
            .where(eq(customCommands.id, id))
            .run();

        return { success: true };
    }

    if (action === 'delete') {
        const id = Number(input.id);

        if (!Number.isSafeInteger(id) || id < 1) {
            fail('Invalid command ID.');
        }

        await db.delete(customCommands)
            .where(eq(customCommands.id, id))
            .run();

        return { success: true };
    }

    if (action === 'toggle') {
        const id = Number(input.id);

        const existing = await db.select()
            .from(customCommands)
            .where(eq(customCommands.id, id))
            .get();

        if (!existing) fail('Command not found.', 'NOT_FOUND');

        await db.update(customCommands)
            .set({ enabled: !existing.enabled })
            .where(eq(customCommands.id, id))
            .run();

        return {
            success: true,
            enabled: !existing.enabled
        };
    }

    fail('Unknown commands action.');
}