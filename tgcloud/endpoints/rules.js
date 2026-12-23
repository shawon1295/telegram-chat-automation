
import { db, EndpointError } from 'sdk';
import { eq, desc } from 'sdk/db';

import { rules } from '../schema.js';
import { isAdminEndpoint } from '../lib/auth.js';
import { validateSafeRegex } from '../lib/matcher.js';

function fail(message, code = 'INVALID_INPUT') {
    throw new EndpointError(message, { code });
}

function parseNullableId(value, fieldName) {
    if (value === undefined || value === null || value === '') {
        return null;
    }

    const id = Number(value);

    if (!Number.isSafeInteger(id)) {
        fail(`Invalid ${fieldName}.`);
    }

    return id;
}

function validateRule(rule) {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) {
        fail('Invalid rule data.');
    }

    const name = String(rule.name || '').trim();
    const triggerText = String(rule.triggerText || '');
    const responseText = String(rule.responseText || '');
    const matchMode = String(rule.matchMode || 'contains');

    const modes = [
        'exact',
        'contains',
        'starts_with',
        'ends_with',
        'regex',
        'any'
    ];

    if (!name || name.length > 100) {
        fail('Rule name must contain 1–100 characters.');
    }

    if (!triggerText || triggerText.length > 500) {
        fail('Trigger must contain 1–500 characters.');
    }

    if (!responseText || responseText.length > 4000) {
        fail('Response must contain 1–4000 characters.');
    }

    if (!modes.includes(matchMode)) {
        fail('Invalid matching mode.');
    }

    if (matchMode === 'regex') {
        const result = validateSafeRegex(triggerText);

        if (!result.valid) {
            fail(result.error);
        }
    }

    const priority = Number(rule.priority ?? 0);
    const cooldownSeconds = Number(rule.cooldownSeconds ?? 0);
    const delaySeconds = Number(rule.delaySeconds ?? 0);

    if (
        !Number.isSafeInteger(priority) ||
        priority < -100000 ||
        priority > 100000
    ) {
        fail('Priority must be between -100000 and 100000.');
    }

    if (
        !Number.isSafeInteger(cooldownSeconds) ||
        cooldownSeconds < 0 ||
        cooldownSeconds > 86400
    ) {
        fail('Cooldown must be between 0 and 86400 seconds.');
    }

    if (
        !Number.isSafeInteger(delaySeconds) ||
        delaySeconds < 0 ||
        delaySeconds > 86400
    ) {
        fail('Delay must be between 0 and 86400 seconds.');
    }

    const chatId = parseNullableId(rule.chatId, 'chatId');
    const userId = parseNullableId(rule.userId, 'userId');

    return {
        name,
        triggerText,
        responseText,
        matchMode,
        caseSensitive: rule.caseSensitive === true,
        enabled: rule.enabled !== false,
        priority,
        cooldownSeconds,
        delaySeconds,
        chatId,
        userId
    };
}

export default async function (input, ctx) {
    if (!isAdminEndpoint(ctx)) {
        fail('Admin access required.', 'FORBIDDEN');
    }

    const action = input?.action;

    // ------------------------------------------
    // LIST
    // ------------------------------------------

    if (action === 'list') {
        return await db.select()
            .from(rules)
            .orderBy(desc(rules.priority))
            .all();
    }

    // ------------------------------------------
    // CREATE
    // ------------------------------------------

    if (action === 'create') {
        const data = validateRule(input.rule);

        await db.insert(rules)
            .values(data)
            .run();

        return {
            success: true
        };
    }

    // ------------------------------------------
    // UPDATE
    // ------------------------------------------

    if (action === 'update') {
        const id = Number(input.id);

        if (!Number.isSafeInteger(id) || id < 1) {
            fail('Invalid rule ID.');
        }

        const existing = await db.select()
            .from(rules)
            .where(eq(rules.id, id))
            .get();

        if (!existing) {
            fail('Rule not found.', 'NOT_FOUND');
        }

        const incoming = input.rule;

        if (
            !incoming ||
            typeof incoming !== 'object' ||
            Array.isArray(incoming)
        ) {
            fail('Invalid rule data.');
        }

        // If an older client omits scope fields,
        // preserve the existing scope instead of clearing it.
        const merged = {
            ...incoming,

            chatId: Object.prototype.hasOwnProperty.call(
                incoming,
                'chatId'
            )
                ? incoming.chatId
                : existing.chatId,

            userId: Object.prototype.hasOwnProperty.call(
                incoming,
                'userId'
            )
                ? incoming.userId
                : existing.userId,

            enabled: Object.prototype.hasOwnProperty.call(
                incoming,
                'enabled'
            )
                ? incoming.enabled
                : existing.enabled
        };

        const data = validateRule(merged);

        await db.update(rules)
            .set({
                ...data,
                updatedAt: new Date()
            })
            .where(eq(rules.id, id))
            .run();

        return {
            success: true
        };
    }

    // ------------------------------------------
    // DELETE
    // ------------------------------------------

    if (action === 'delete') {
        const id = Number(input.id);

        if (!Number.isSafeInteger(id) || id < 1) {
            fail('Invalid rule ID.');
        }

        const existing = await db.select()
            .from(rules)
            .where(eq(rules.id, id))
            .get();

        if (!existing) {
            fail('Rule not found.', 'NOT_FOUND');
        }

        await db.delete(rules)
            .where(eq(rules.id, id))
            .run();

        return {
            success: true
        };
    }

    // ------------------------------------------
    // TOGGLE
    // ------------------------------------------

    if (action === 'toggle') {
        const id = Number(input.id);

        if (!Number.isSafeInteger(id) || id < 1) {
            fail('Invalid rule ID.');
        }

        const existing = await db.select()
            .from(rules)
            .where(eq(rules.id, id))
            .get();

        if (!existing) {
            fail('Rule not found.', 'NOT_FOUND');
        }

        const enabled = !existing.enabled;

        await db.update(rules)
            .set({
                enabled,
                updatedAt: new Date()
            })
            .where(eq(rules.id, id))
            .run();

        return {
            success: true,
            enabled
        };
    }

    fail('Unknown rules action.');
}


















