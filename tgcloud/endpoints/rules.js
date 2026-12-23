import { db, EndpointError } from 'sdk';
import { eq, desc } from 'sdk/db';

import { rules } from '../schema.js';
import { isAdminEndpoint } from '../lib/auth.js';
import { validateSafeRegex } from '../lib/matcher.js';

function fail(message, code = 'INVALID_INPUT') {
    throw new EndpointError(message, { code });
}

function validateRule(rule) {
    if (!rule || typeof rule !== 'object') {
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

    if (!name || name.length > 100) fail('Invalid rule name.');
    if (!triggerText || triggerText.length > 500) fail('Invalid trigger.');
    if (!responseText || responseText.length > 4000) fail('Invalid response.');
    if (!modes.includes(matchMode)) fail('Invalid matching mode.');

    if (matchMode === 'regex') {
        const result = validateSafeRegex(triggerText);
        if (!result.valid) fail(result.error);
    }

    const priority = Number(rule.priority ?? 0);
    const cooldownSeconds = Number(rule.cooldownSeconds ?? 0);
    const delaySeconds = Number(rule.delaySeconds ?? 0);

    if (!Number.isSafeInteger(priority) || priority < -100000 || priority > 100000) {
        fail('Priority must be between -100000 and 100000.');
    }

    if (!Number.isSafeInteger(cooldownSeconds) || cooldownSeconds < 0 || cooldownSeconds > 86400) {
        fail('Cooldown must be between 0 and 86400 seconds.');
    }

    if (!Number.isSafeInteger(delaySeconds) || delaySeconds < 0 || delaySeconds > 86400) {
        fail('Delay must be between 0 and 86400 seconds.');
    }

    for (const key of ['chatId', 'userId']) {
        if (
            rule[key] !== undefined &&
            rule[key] !== null &&
            !Number.isSafeInteger(Number(rule[key]))
        ) {
            fail(`Invalid ${key}.`);
        }
    }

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
        chatId: rule.chatId == null ? null : Number(rule.chatId),
        userId: rule.userId == null ? null : Number(rule.userId)
    };
}

export default async function (input, ctx) {
    if (!isAdminEndpoint(ctx)) {
        fail('Admin access required.', 'FORBIDDEN');
    }

    const action = input?.action;

    if (action === 'list') {
        return await db.select()
            .from(rules)
            .orderBy(desc(rules.priority))
            .all();
    }

    if (action === 'create') {
        const data = validateRule(input.rule);

        await db.insert(rules).values(data).run();

        return { success: true };
    }

    if (action === 'update') {
        const id = Number(input.id);

        if (!Number.isSafeInteger(id) || id < 1) {
            fail('Invalid rule ID.');
        }

        const data = validateRule(input.rule);

        const existing = await db.select()
            .from(rules)
            .where(eq(rules.id, id))
            .get();

        if (!existing) fail('Rule not found.', 'NOT_FOUND');

        await db.update(rules)
            .set({
                ...data,
                updatedAt: new Date()
            })
            .where(eq(rules.id, id))
            .run();

        return { success: true };
    }

    if (action === 'delete') {
        const id = Number(input.id);

        if (!Number.isSafeInteger(id) || id < 1) {
            fail('Invalid rule ID.');
        }

        await db.delete(rules)
            .where(eq(rules.id, id))
            .run();

        return { success: true };
    }

    if (action === 'toggle') {
        const id = Number(input.id);

        const existing = await db.select()
            .from(rules)
            .where(eq(rules.id, id))
            .get();

        if (!existing) fail('Rule not found.', 'NOT_FOUND');

        await db.update(rules)
            .set({
                enabled: !existing.enabled,
                updatedAt: new Date()
            })
            .where(eq(rules.id, id))
            .run();

        return {
            success: true,
            enabled: !existing.enabled
        };
    }

    fail('Unknown rules action.');
}