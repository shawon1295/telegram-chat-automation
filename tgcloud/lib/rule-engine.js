
import { db, api } from 'sdk';
import { eq, desc } from 'sdk/db';

import { rules, activityLogs } from '../schema.js';
import { matchRule } from './matcher.js';

// ==================================================
// Telegram Chat Automation
// Rule Engine v2
// Author: SHAWON
// ==================================================

const MAX_MESSAGE_LENGTH = 4096;

// --------------------------------------------------
// Response Template Renderer
// --------------------------------------------------

function renderResponse(template, message, matchResult, messageText) {
  const user = message.from || {};

  const values = {
    text: messageText,
    first_name: user.first_name || '',
    last_name: user.last_name || '',
    username: user.username || '',
    user_id: String(user.id || ''),
    chat_id: String(message.chat.id),
    match: matchResult.match || '',
    ...Object.fromEntries(
      (matchResult.captures || []).map((value, index) => [
        String(index + 1),
        value || ''
      ])
    )
  };

  return String(template).replace(
    /\{\{([a-zA-Z0-9_]+)\}\}/g,
    (placeholder, key) => {
      return Object.prototype.hasOwnProperty.call(values, key)
        ? String(values[key])
        : placeholder;
    }
  );
}

// --------------------------------------------------
// Activity Logger
// --------------------------------------------------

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

// --------------------------------------------------
// Cooldown Checker
// --------------------------------------------------

function isOnCooldown(rule, now) {
  const cooldown = Math.max(
    0,
    Number(rule.cooldownSeconds) || 0
  );

  if (cooldown === 0 || rule.lastTriggeredAt == null) {
    return false;
  }

  const lastTriggered = rule.lastTriggeredAt instanceof Date
    ? Math.floor(rule.lastTriggeredAt.getTime() / 1000)
    : Number(rule.lastTriggeredAt);

  if (!Number.isFinite(lastTriggered)) {
    return false;
  }

  return now - lastTriggered < cooldown;
}

// --------------------------------------------------
// Rule Filters
// --------------------------------------------------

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

// --------------------------------------------------
// Process Incoming Message
// --------------------------------------------------

export async function processIncomingMessage(message) {
  const messageText = message.text ?? message.caption ?? '';

  if (
    !message.chat?.id ||
    typeof messageText !== 'string' ||
    !messageText.trim() ||
    messageText.length > MAX_MESSAGE_LENGTH
  ) {
    return {
      matched: false
    };
  }

  // Ignore messages sent by bots.
  if (message.from?.is_bot) {
    return {
      matched: false
    };
  }

  // Commands are handled by command-engine.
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
    if (!matchesScope(rule, message)) {
      continue;
    }

    if (isOnCooldown(rule, now)) {
      continue;
    }

    const result = matchRule(rule, messageText);

    if (!result.matched) {
      if (result.error) {
        console.warn(
          `Rule #${rule.id} skipped:`,
          result.error
        );
      }

      continue;
    }

    const response = renderResponse(
      rule.responseText,
      message,
      result,
      messageText
    );

    if (!response.trim()) {
      continue;
    }

    if (response.length > MAX_MESSAGE_LENGTH) {
      console.warn(
        `Rule #${rule.id} response exceeded message limit.`
      );

      continue;
    }

    try {
      await api.sendMessage({
        chat_id: message.chat.id,
        text: response,
        reply_to_message_id: message.message_id
      });

    } catch (error) {
      console.error(
        `Rule #${rule.id} reply failed:`,
        error
      );

      await writeLog(message, 'reply_failed', {
        ruleId: rule.id,
        ruleName: rule.name
      });

      return {
        matched: false,
        error: 'SEND_FAILED'
      };
    }

    // Update cooldown only after successful sending.
    try {
      await db
        .update(rules)
        .set({
          lastTriggeredAt: now
        })
        .where(eq(rules.id, rule.id))
        .run();

    } catch (error) {
      console.error(
        `Rule #${rule.id} cooldown update failed:`,
        error
      );
    }

    await writeLog(message, 'rule_matched', {
      ruleId: rule.id,
      ruleName: rule.name,
      matchMode: rule.matchMode,
      priority: rule.priority,
      cooldownSeconds: rule.cooldownSeconds || 0
    });

    return {
      matched: true,
      ruleId: rule.id
    };
  }

  return {
    matched: false
  };
}
