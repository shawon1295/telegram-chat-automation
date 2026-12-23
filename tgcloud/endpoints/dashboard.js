import { db, EndpointError } from 'sdk';
import { desc } from 'sdk/db';

import {
    rules,
    customCommands,
    activityLogs
} from '../schema.js';

import { isAdminEndpoint } from '../lib/auth.js';

export default async function (input, ctx) {
    if (!isAdminEndpoint(ctx)) {
        throw new EndpointError(
            'Admin access required.',
            { code: 'FORBIDDEN' }
        );
    }

    const [
        allRules,
        allCommands,
        recentLogs
    ] = await Promise.all([
        db.select().from(rules).all(),
        db.select().from(customCommands).all(),
        db.select()
            .from(activityLogs)
            .orderBy(desc(activityLogs.createdAt))
            .limit(20)
            .all()
    ]);

    return {
        rules: {
            total: allRules.length,
            enabled: allRules.filter(item => item.enabled).length,
            disabled: allRules.filter(item => !item.enabled).length
        },

        commands: {
            total: allCommands.length,
            enabled: allCommands.filter(item => item.enabled).length,
            disabled: allCommands.filter(item => !item.enabled).length
        },

        recentActivity: recentLogs
    };
}