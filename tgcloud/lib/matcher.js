
const VALID_MODES = new Set([
    'exact',
    'contains',
    'starts_with',
    'ends_with',
    'regex',
    'any'
]);

const MAX_REGEX_LENGTH = 200;
const MAX_MESSAGE_LENGTH = 4096;

// ==================================================
// Safe Regex Validator
// ==================================================

export function validateSafeRegex(pattern) {
    if (typeof pattern !== 'string' || !pattern.length) {
        return {
            valid: false,
            error: 'Regex pattern cannot be empty.'
        };
    }

    if (pattern.length > MAX_REGEX_LENGTH) {
        return {
            valid: false,
            error: `Regex cannot exceed ${MAX_REGEX_LENGTH} characters.`
        };
    }

    let inClass = false;
    let escaped = false;
    let groupDepth = 0;
    let quantifierCount = 0;

    for (let i = 0; i < pattern.length; i++) {
        const char = pattern[i];

        if (escaped) {
            if (/[0-9k]/.test(char)) {
                return {
                    valid: false,
                    error: 'Backreferences are not allowed.'
                };
            }

            if (!/[dDsSwWbB.^$*+?{}()[\]|\\/\\-]/.test(char)) {
                return {
                    valid: false,
                    error: `Unsupported escape sequence: \\${char}`
                };
            }

            escaped = false;
            continue;
        }

        if (char === '\\') {
            escaped = true;
            continue;
        }

        if (inClass) {
            if (char === ']') {
                inClass = false;
            }
            continue;
        }

        if (char === '[') {
            inClass = true;
            continue;
        }

        if (char === ']') {
            return {
                valid: false,
                error: 'Unexpected closing character class.'
            };
        }

        if (char === '(') {
            // Only ordinary capturing groups are supported.
            if (pattern[i + 1] === '?') {
                return {
                    valid: false,
                    error: 'Lookarounds and special groups are not allowed.'
                };
            }

            groupDepth++;
            continue;
        }

        if (char === ')') {
            if (groupDepth <= 0) {
                return {
                    valid: false,
                    error: 'Unmatched closing parenthesis.'
                };
            }

            groupDepth--;
            continue;
        }

        if (char === '|') {
            return {
                valid: false,
                error: 'Alternation is not allowed in safe Regex.'
            };
        }

        if (char === '*' || char === '+' || char === '?') {
            quantifierCount++;

            if (
                i === 0 ||
                '^(|'.includes(pattern[i - 1]) ||
                pattern[i - 1] === '['
            ) {
                return {
                    valid: false,
                    error: 'Quantifier has no preceding expression.'
                };
            }

            if (quantifierCount > 1) {
                return {
                    valid: false,
                    error: 'Only one quantifier is allowed.'
                };
            }

            continue;
        }

        if (char === '{') {
            const remaining = pattern.slice(i);
            const bounded = remaining.match(
                /^\{(\d+)(?:,(\d*))?\}/
            );

            if (!bounded) {
                return {
                    valid: false,
                    error: 'Invalid bounded quantifier.'
                };
            }

            const min = Number(bounded[1]);
            const max = bounded[2] === undefined || bounded[2] === ''
                ? min
                : Number(bounded[2]);

            if (
                !Number.isInteger(min) ||
                !Number.isInteger(max) ||
                min > max ||
                max > 100
            ) {
                return {
                    valid: false,
                    error: 'Quantifier range must be between 0 and 100.'
                };
            }

            if (
                i === 0 ||
                '^(|'.includes(pattern[i - 1])
            ) {
                return {
                    valid: false,
                    error: 'Quantifier has no preceding expression.'
                };
            }

            quantifierCount++;

            if (quantifierCount > 1) {
                return {
                    valid: false,
                    error: 'Only one quantifier is allowed.'
                };
            }

            i += bounded[0].length - 1;
            continue;
        }

        if (char === '}') {
            return {
                valid: false,
                error: 'Unexpected closing quantifier brace.'
            };
        }
    }

    if (escaped) {
        return {
            valid: false,
            error: 'Regex cannot end with an escape character.'
        };
    }

    if (inClass) {
        return {
            valid: false,
            error: 'Unclosed character class.'
        };
    }

    if (groupDepth !== 0) {
        return {
            valid: false,
            error: 'Unclosed capturing group.'
        };
    }

    try {
        new RegExp(pattern, 'i');
    } catch (error) {
        return {
            valid: false,
            error: 'Invalid Regex syntax.'
        };
    }

    return {
        valid: true,
        error: null
    };
}

// ==================================================
// Rule Matcher
// ==================================================

export function matchRule(rule, messageText) {
    if (!rule || typeof rule !== 'object') {
        return {
            matched: false,
            captures: [],
            error: 'Invalid rule.'
        };
    }

    if (
        typeof messageText !== 'string' ||
        !messageText.length
    ) {
        return {
            matched: false,
            captures: [],
            error: 'Message is empty or invalid.'
        };
    }

    if (messageText.length > MAX_MESSAGE_LENGTH) {
        return {
            matched: false,
            captures: [],
            error: 'Message exceeds maximum allowed length.'
        };
    }

    const mode = rule.matchMode;
    const trigger = String(rule.triggerText ?? '');

    if (!VALID_MODES.has(mode)) {
        return {
            matched: false,
            captures: [],
            error: 'Unsupported match mode.'
        };
    }

    const caseSensitive = rule.caseSensitive === true;

    const source = caseSensitive
        ? messageText
        : messageText.toLowerCase();

    const target = caseSensitive
        ? trigger
        : trigger.toLowerCase();

    // --------------------------------------------------
    // Match: ANY
    // --------------------------------------------------

    if (mode === 'any') {
        return {
            matched: true,
            match: messageText,
            captures: []
        };
    }

    if (!trigger.length) {
        return {
            matched: false,
            captures: [],
            error: 'Trigger cannot be empty.'
        };
    }

    // --------------------------------------------------
    // Match: EXACT
    // --------------------------------------------------

    if (mode === 'exact') {
        const matched = source === target;

        return {
            matched,
            match: matched ? messageText : null,
            captures: []
        };
    }

    // --------------------------------------------------
    // Match: CONTAINS
    // --------------------------------------------------

    if (mode === 'contains') {
        const index = source.indexOf(target);
        const matched = index !== -1;

        return {
            matched,
            match: matched
                ? messageText.slice(index, index + trigger.length)
                : null,
            captures: []
        };
    }

    // --------------------------------------------------
    // Match: STARTS WITH
    // --------------------------------------------------

    if (mode === 'starts_with') {
        const matched = source.startsWith(target);

        return {
            matched,
            match: matched ? messageText.slice(0, trigger.length) : null,
            captures: []
        };
    }

    // --------------------------------------------------
    // Match: ENDS WITH
    // --------------------------------------------------

    if (mode === 'ends_with') {
        const matched = source.endsWith(target);

        return {
            matched,
            match: matched ? messageText.slice(-trigger.length) : null,
            captures: []
        };
    }

    // --------------------------------------------------
    // Match: REGEX
    // --------------------------------------------------

    if (mode === 'regex') {
        const validation = validateSafeRegex(trigger);

        if (!validation.valid) {
            return {
                matched: false,
                captures: [],
                error: validation.error
            };
        }

        try {
            const regex = new RegExp(
                trigger,
                caseSensitive ? '' : 'i'
            );

            const result = regex.exec(messageText);

            if (!result) {
                return {
                    matched: false,
                    match: null,
                    captures: []
                };
            }

            return {
                matched: true,
                match: result[0],
                captures: result.slice(1)
            };

        } catch (error) {
            return {
                matched: false,
                captures: [],
                error: 'Regex execution failed.'
            };
        }
    }

    return {
        matched: false,
        captures: [],
        error: 'Unknown matching error.'
    };
}
