
import { processCommand } from '../lib/command-engine.js';
import { processIncomingMessage } from '../lib/rule-engine.js';

// ==================================================
// Telegram Chat Automation
// Main Message Handler
// Author: SHAWON
// ==================================================

export default async function (message, ctx) {
  if (!message?.chat?.id) {
    return;
  }

  try {
    // Ignore messages sent by bots.
    if (message.from?.is_bot) {
      return;
    }

    // --------------------------------------------------
    // Step 1: Process Commands
    // --------------------------------------------------

    const commandHandled = await processCommand(message);

    if (commandHandled) {
      return;
    }

    // --------------------------------------------------
    // Step 2: Process Auto-reply Rules
    // --------------------------------------------------

    await processIncomingMessage(message);

  } catch (error) {
    console.error('Main message handler error:', error);
  }
}
