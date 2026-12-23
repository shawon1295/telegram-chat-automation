import { processCommand } from '../lib/command-engine.js';

import {
    processAutomationCommand,
    processCustomCommand
} from '../lib/automation-command-engine.js';

import {
    processIncomingMessage
} from '../lib/rule-engine.js';

export default async function (message, ctx) {
    if (!message?.chat?.id) return;

    try {
        if (message.from?.is_bot) return;

        // 1. Existing public and admin commands
        if (await processCommand(message)) {
            return;
        }

        // 2. New custom command management
        if (await processAutomationCommand(message)) {
            return;
        }

        // 3. Execute saved custom commands
        if (await processCustomCommand(message)) {
            return;
        }

        // 4. Automation rules
        await processIncomingMessage(message);

    } catch (error) {
        console.error('Main message handler error:', error);
    }
}