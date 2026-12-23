import { api } from 'sdk';

const TELEGRAM_LIMIT = 3900;

export function renderTemplate(template, message, matchResult = {}) {
    const user = message?.from || {};
    const chat = message?.chat || {};

    const values = {
        text: message?.text || message?.caption || '',
        first_name: user.first_name || '',
        last_name: user.last_name || '',
        username: user.username || '',
        user_id: String(user.id || ''),
        chat_id: String(chat.id || ''),
        match: matchResult.match || '',
        ...Object.fromEntries(
            (matchResult.captures || []).map((value, index) => [
                String(index + 1),
                value ?? ''
            ])
        )
    };

    return String(template ?? '').replace(
        /\{\{([a-zA-Z0-9_]+)\}\}/g,
        (placeholder, key) => {
            return Object.prototype.hasOwnProperty.call(values, key)
                ? String(values[key])
                : placeholder;
        }
    );
}

export async function sendText(chatId, text, options = {}) {
    const content = String(text ?? '');

    if (!content.trim()) return;

    let chunk = '';
    let length = 0;
    let firstChunk = true;

    for (const character of content) {
        if (length + character.length > TELEGRAM_LIMIT) {
            const payload = {
                chat_id: chatId,
                text: chunk
            };

            if (firstChunk && options.replyToMessageId) {
                payload.reply_to_message_id =
                    options.replyToMessageId;
            }

            await api.sendMessage(payload);

            firstChunk = false;
            chunk = '';
            length = 0;
        }

        chunk += character;
        length += character.length;
    }

    if (chunk) {
        const payload = {
            chat_id: chatId,
            text: chunk
        };

        if (firstChunk && options.replyToMessageId) {
            payload.reply_to_message_id =
                options.replyToMessageId;
        }

        await api.sendMessage(payload);
    }
}