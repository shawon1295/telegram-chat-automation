import { db, api, tasks } from 'sdk';
import { eq, desc } from 'sdk/db';

import {
    rules,
    activityLogs
} from '../schema.js';

import { matchRule } from './matcher.js';
import {
    renderTemplate,
    sendText
} from './reply-engine.js';

const MAX_MESSAGE_LENGTH = 4096;

async function writeLog(message, event, details) {
    try {
        await db.insert(activityLogs).values({
            event,
            chatId: message.chat?.id ?? null,
            userId: message.from?.id ?? null,
            details
        }).run();

    } catch (error) {
        console.error('Activity log error:', error);
    }
}

function isOnCooldown(rule, now) {
    const cooldown = Math.max(
        0,
        Number(rule.cooldownSeconds) || 0
    );

    if (!cooldown || rule.lastTriggeredAt == null) {
        return false;
    }

    const last = rule.lastTriggeredAt instanceof Date
        ? Math.floor(rule.lastTriggeredAt.getTime() / 1000)
        : Number(rule.lastTriggeredAt);

    return Number.isFinite(last) &&
        now - last < cooldown;
}

function matchesScope(rule, message) {
    if (
        rule.chatId != null &&
        String(rule.chatId) !== String(message.chat.id)
    ) {
        return false;
    }

    if (
        rule.userId != null &&
        String(rule.userId) !== String(message.from?.id)
    ) {
        return false;
    }

    return true;
}

export async function processIncomingMessage(message) {
    const messageText = message.text ?? message.caption ?? '';

    if (
        !message.chat?.id ||
        typeof messageText !== 'string' ||
        !messageText.trim() ||
        messageText.length > MAX_MESSAGE_LENGTH
    ) {
        return { matched: false };
    }

    if (message.from?.is_bot) {
        return { matched: false };
    }

    if (messageText.startsWith('/')) {
        return {
            matched: false,
            ignored: 'command'
        };
    }

    let activeRules;

    try {
        activeRules = await db
            .select()
            .from(rules)
            .where(eq(rules.enabled, true))
            .orderBy(desc(rules.priority))
            .all();

    } catch (error) {
        console.error('Rule database query failed:', error);

        return {
            matched: false,
            error: 'DATABASE_ERROR'
        };
    }

    const now = Math.floor(Date.now() / 1000);

    for (const rule of activeRules) {
        if (!matchesScope(rule, message)) continue;

        if (isOnCooldown(rule, now)) continue;

        const result = matchRule(rule, messageText);

        if (!result.matched) continue;

        const response = renderTemplate(
            rule.responseText,
            message,
            result
        );

        if (
            !response.trim() ||
            response.length > MAX_MESSAGE_LENGTH
        ) {
            continue;
        }

        const delaySeconds = Math.max(
            0,
            Number(rule.delaySeconds) || 0
        );

        try {
            if (delaySeconds > 0) {
                if (delaySeconds > 86400) {
                    console.error(
                        `Rule #${rule.id}: delay exceeds 24 hours.`
                    );

                    continue;
                }

                await tasks.enqueue(
                    'sendDelayedReply',
                    {
                        ruleId: rule.id,
                        chatId: message.chat.id,
                        text: response,
                        replyToMessageId: message.message_id || null
                    },
                    {
                        delay: delaySeconds
                    }
                );

            } else {
                await sendText(
                    message.chat.id,
                    response,
                    {
                        replyToMessageId: message.message_id
                    }
                );
            }

        } catch (error) {
            console.error(
                `Rule #${rule.id} response failed:`,
                error
            );

            await writeLog(message, 'reply_failed', {
                ruleId: rule.id,
                ruleName: rule.name,
                error: String(error?.message || error)
            });

            return {
                matched: false,
                error: 'SEND_FAILED'
            };
        }

        try {
            await db.update(rules)
                .set({
                    lastTriggeredAt: now,
                    updatedAt: new Date()
                })
                .where(eq(rules.id, rule.id))
                .run();

        } catch (error) {
            console.error(
                `Rule #${rule.id} cooldown update failed:`,
                error
            );
        }

        await writeLog(message, delaySeconds > 0
            ? 'delayed_reply_queued'
            : 'rule_matched', {
            ruleId: rule.id,
            ruleName: rule.name,
            matchMode: rule.matchMode,
            priority: rule.priority,
            cooldownSeconds: rule.cooldownSeconds || 0,
            delaySeconds
        });

        return {
            matched: true,
            ruleId: rule.id,
            delayed: delaySeconds > 0
        };
    }

    return { matched: false };
}