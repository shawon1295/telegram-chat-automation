import { db, api } from 'sdk';
import { eq } from 'sdk/db';

import {
    rules,
    activityLogs
} from '../schema.js';

export default async function (input, ctx) {
    const ruleId = Number(input?.ruleId);
    const chatId = Number(input?.chatId);
    const response = input?.text;

    if (
        !Number.isSafeInteger(ruleId) ||
        !Number.isSafeInteger(chatId) ||
        typeof response !== 'string' ||
        !response.trim()
    ) {
        console.error('Invalid delayed reply task input.');
        return;
    }

    const rule = await db.select()
        .from(rules)
        .where(eq(rules.id, ruleId))
        .get();

    // Deleted or disabled rules should not send old queued replies.
    if (!rule || !rule.enabled) {
        return;
    }

    const payload = {
        chat_id: chatId,
        text: response
    };

    if (Number.isSafeInteger(input.replyToMessageId)) {
        payload.reply_to_message_id = input.replyToMessageId;
    }

    await api.sendMessage(payload);

    await db.insert(activityLogs).values({
        event: 'delayed_reply_sent',
        chatId,
        userId: null,
        details: {
            ruleId,
            taskName: ctx?.task?.name || 'sendDelayedReply'
        }
    }).run();
}