import { db, EndpointError } from 'sdk';
import { eq, asc } from 'sdk/db';

import { appSettings } from '../schema.js';
import { isAdminEndpoint } from '../lib/auth.js';

function fail(message, code = 'INVALID_INPUT') {
    throw new EndpointError(message, { code });
}

export default async function (input, ctx) {
    if (!isAdminEndpoint(ctx)) {
        fail('Admin access required.', 'FORBIDDEN');
    }

    const action = input?.action;

    if (action === 'list') {
        return await db.select()
            .from(appSettings)
            .orderBy(asc(appSettings.key))
            .all();
    }

    if (action === 'set') {
        const key = String(input.key || '').trim();

        if (!key || key.length > 100) {
            fail('Invalid setting key.');
        }

        if (!Object.prototype.hasOwnProperty.call(input, 'value')) {
            fail('Setting value is required.');
        }

        const existing = await db.select()
            .from(appSettings)
            .where(eq(appSettings.key, key))
            .get();

        if (existing) {
            await db.update(appSettings)
                .set({
                    value: input.value,
                    updatedAt: new Date()
                })
                .where(eq(appSettings.key, key))
                .run();
        } else {
            await db.insert(appSettings).values({
                key,
                value: input.value,
                updatedAt: new Date()
            }).run();
        }

        return { success: true };
    }

    if (action === 'delete') {
        const key = String(input.key || '').trim();

        if (!key) fail('Setting key is required.');

        await db.delete(appSettings)
            .where(eq(appSettings.key, key))
            .run();

        return { success: true };
    }

    fail('Unknown settings action.');
}