import {
    table,
    integer,
    text,
    boolean,
    json,
    index,
    sql
} from 'sdk/db';

// ==================================================
// Automation Rules
// ==================================================

export const rules = table('rules', {
    id: integer('id').primaryKey({ autoIncrement: true }),

    name: text('name').notNull(),

    triggerText: text('trigger_text')
        .notNull()
        .default('*'),

    matchMode: text('match_mode')
        .notNull()
        .default('contains'),

    caseSensitive: boolean('case_sensitive')
        .notNull()
        .default(false),

    responseText: text('response_text').notNull(),

    enabled: boolean('enabled')
        .notNull()
        .default(true),

    priority: integer('priority')
        .notNull()
        .default(0),

    cooldownSeconds: integer('cooldown_seconds')
        .notNull()
        .default(0),

    delaySeconds: integer('delay_seconds')
        .notNull()
        .default(0),

    lastTriggeredAt: integer('last_triggered_at'),

    chatId: integer('chat_id'),

    userId: integer('user_id'),

    createdAt: integer('created_at', {
        mode: 'timestamp'
    }).default(sql`(unixepoch())`),

    updatedAt: integer('updated_at', {
        mode: 'timestamp'
    }).default(sql`(unixepoch())`)
}, (t) => ({
    priorityIdx: index('idx_rules_priority')
        .on(t.enabled, t.priority)
}));

// ==================================================
// Custom Commands
// ==================================================

export const customCommands = table('custom_commands', {
    id: integer('id').primaryKey({
        autoIncrement: true
    }),

    command: text('command').notNull(),

    description: text('description'),

    responseText: text('response_text').notNull(),

    enabled: boolean('enabled')
        .notNull()
        .default(true),

    createdAt: integer('created_at', {
        mode: 'timestamp'
    }).default(sql`(unixepoch())`)
});

// ==================================================
// Application Settings
// ==================================================

export const appSettings = table('app_settings', {
    key: text('key').primaryKey(),

    value: json('value'),

    updatedAt: integer('updated_at', {
        mode: 'timestamp'
    }).default(sql`(unixepoch())`)
});

// ==================================================
// Activity Logs
// ==================================================

export const activityLogs = table('activity_logs', {
    id: integer('id').primaryKey({
        autoIncrement: true
    }),

    event: text('event').notNull(),

    chatId: integer('chat_id'),

    userId: integer('user_id'),

    details: json('details'),

    createdAt: integer('created_at', {
        mode: 'timestamp'
    }).default(sql`(unixepoch())`)
}, (t) => ({
    createdIdx: index('idx_activity_logs_created')
        .on(t.createdAt)
}));