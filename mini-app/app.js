
(function () {
    'use strict';

    const tg = window.Telegram?.WebApp;

    const $ = (id) => document.getElementById(id);

    let rules = [];
    let commands = [];
    let settings = [];

    if (tg) {
        tg.ready();
        tg.expand();
    }

    // ------------------------------------------
    // Notifications
    // ------------------------------------------

    let noticeTimer = null;

    function notice(message) {
        const node = $('notice');

        node.textContent = String(message || 'Unknown error.');
        node.style.display = 'block';

        if (noticeTimer) {
            clearTimeout(noticeTimer);
        }

        noticeTimer = setTimeout(() => {
            node.style.display = 'none';
        }, 3500);
    }

    // ------------------------------------------
    // Telegram Serverless API
    // ------------------------------------------

    function callApi(name, data = {}) {
        return new Promise((resolve, reject) => {
            if (!tg?.Serverless?.call) {
                reject(
                    new Error(
                        'Telegram Serverless API is unavailable.'
                    )
                );
                return;
            }

            tg.Serverless.call(name, data, (error, result) => {
                if (error) {
                    reject(
                        new Error(
                            error.message || 'Request failed.'
                        )
                    );
                    return;
                }

                resolve(result);
            });
        });
    }

    // ------------------------------------------
    // Helpers
    // ------------------------------------------

    function addText(parent, tag, value, className) {
        const node = document.createElement(tag);

        node.textContent = String(value ?? '');

        if (className) {
            node.className = className;
        }

        parent.appendChild(node);

        return node;
    }

    function addButton(parent, label, className, callback) {
        const button = document.createElement('button');

        button.type = 'button';
        button.textContent = label;
        button.className = className || 'small';

        button.addEventListener('click', async () => {
            button.disabled = true;

            try {
                await callback();
            } catch (error) {
                notice(error.message);
            } finally {
                button.disabled = false;
            }
        });

        parent.appendChild(button);

        return button;
    }

    function parseOptionalId(value, label) {
        const text = String(value ?? '').trim();

        if (!text) {
            return null;
        }

        if (!/^-?\d+$/.test(text)) {
            throw new Error(`${label} must be a valid integer.`);
        }

        const number = Number(text);

        if (!Number.isSafeInteger(number)) {
            throw new Error(`${label} is outside the safe integer range.`);
        }

        return number;
    }

    function showForm(id) {
        $(id).classList.remove('hidden');

        $(id).scrollIntoView({
            behavior: 'smooth',
            block: 'start'
        });
    }

    // ------------------------------------------
    // Dashboard
    // ------------------------------------------

    async function loadDashboard() {
        const data = await callApi('dashboard', {});

        $('ruleCount').textContent =
            data?.rules?.total ?? 0;

        $('enabledRules').textContent =
            data?.rules?.enabled ?? 0;

        $('commandCount').textContent =
            data?.commands?.total ?? 0;

        $('enabledCommands').textContent =
            data?.commands?.enabled ?? 0;

        const activity = $('activityList');

        activity.replaceChildren();

        for (const item of data?.recentActivity || []) {
            const card = document.createElement('div');

            card.className = 'item';

            addText(card, 'strong', item.event);

            addText(
                card,
                'p',
                `${item.createdAt || ''} | Chat: ${item.chatId ?? '-'}`
            );

            activity.appendChild(card);
        }
    }

    // ------------------------------------------
    // Rules
    // ------------------------------------------

    async function loadRules() {
        const result = await callApi('rules', {
            action: 'list'
        });

        if (!Array.isArray(result)) {
            throw new Error('Invalid rules response from server.');
        }

        rules = result;

        const list = $('rulesList');

        list.replaceChildren();

        for (const rule of rules) {
            const card = document.createElement('div');

            card.className = 'item';

            addText(
                card,
                'strong',
                `#${rule.id} — ${rule.name}`
            );

            addText(
                card,
                'p',
                [
                    `Trigger: ${rule.triggerText}`,
                    `Mode: ${rule.matchMode}`,
                    `Priority: ${rule.priority}`,
                    `Cooldown: ${rule.cooldownSeconds ?? 0}s`,
                    `Delay: ${rule.delaySeconds ?? 0}s`,
                    `Chat ID: ${rule.chatId ?? 'All'}`,
                    `User ID: ${rule.userId ?? 'All'}`,
                    `Status: ${rule.enabled ? 'Enabled' : 'Disabled'}`
                ].join('\n')
            );

            const actions = document.createElement('div');

            actions.className = 'item-actions';

            addButton(
                actions,
                'Edit',
                'small',
                async () => {
                    editRule(rule);
                }
            );

            addButton(
                actions,
                rule.enabled ? 'Disable' : 'Enable',
                'small',
                async () => {
                    await callApi('rules', {
                        action: 'toggle',
                        id: rule.id
                    });

                    await refresh();
                }
            );

            addButton(
                actions,
                'Delete',
                'small danger',
                async () => {
                    if (!confirm(`Delete rule #${rule.id}?`)) {
                        return;
                    }

                    await callApi('rules', {
                        action: 'delete',
                        id: rule.id
                    });

                    notice('Rule deleted.');

                    await refresh();
                }
            );

            card.appendChild(actions);

            list.appendChild(card);
        }
    }

    function resetRuleForm() {
        $('ruleForm').reset();

        $('ruleId').value = '';

        $('rulePriority').value = '0';
        $('ruleCooldown').value = '0';
        $('ruleDelay').value = '0';

        $('ruleChatId').value = '';
        $('ruleUserId').value = '';

        $('ruleCase').checked = false;
    }

    function editRule(rule) {
        $('ruleId').value = rule.id;

        $('ruleName').value = rule.name || '';
        $('ruleTrigger').value = rule.triggerText || '';
        $('ruleMode').value = rule.matchMode || 'contains';
        $('ruleResponse').value = rule.responseText || '';

        $('rulePriority').value = rule.priority ?? 0;
        $('ruleCooldown').value = rule.cooldownSeconds ?? 0;
        $('ruleDelay').value = rule.delaySeconds ?? 0;

        $('ruleChatId').value =
            rule.chatId == null ? '' : String(rule.chatId);

        $('ruleUserId').value =
            rule.userId == null ? '' : String(rule.userId);

        $('ruleCase').checked =
            rule.caseSensitive === true;

        showForm('ruleForm');
    }

    // ------------------------------------------
    // Custom Commands
    // ------------------------------------------

    async function loadCommands() {
        const result = await callApi('commands', {
            action: 'list'
        });

        if (!Array.isArray(result)) {
            throw new Error('Invalid commands response from server.');
        }

        commands = result;

        const list = $('commandsList');

        list.replaceChildren();

        for (const command of commands) {
            const card = document.createElement('div');

            card.className = 'item';

            addText(
                card,
                'strong',
                `#${command.id} — /${command.command}`
            );

            addText(
                card,
                'p',
                [
                    command.description || 'No description',
                    `Status: ${command.enabled ? 'Enabled' : 'Disabled'}`
                ].join('\n')
            );

            const actions = document.createElement('div');

            actions.className = 'item-actions';

            addButton(
                actions,
                'Edit',
                'small',
                async () => {
                    editCommand(command);
                }
            );

            addButton(
                actions,
                command.enabled ? 'Disable' : 'Enable',
                'small',
                async () => {
                    await callApi('commands', {
                        action: 'toggle',
                        id: command.id
                    });

                    await refresh();
                }
            );

            addButton(
                actions,
                'Delete',
                'small danger',
                async () => {
                    if (!confirm(`Delete /${command.command}?`)) {
                        return;
                    }

                    await callApi('commands', {
                        action: 'delete',
                        id: command.id
                    });

                    notice('Command deleted.');

                    await refresh();
                }
            );

            card.appendChild(actions);

            list.appendChild(card);
        }
    }

    function editCommand(command) {
        $('commandId').value = command.id;

        $('commandName').value = command.command || '';
        $('commandDescription').value = command.description || '';
        $('commandResponse').value = command.responseText || '';

        showForm('commandForm');
    }

    // ------------------------------------------
    // Settings
    // ------------------------------------------

    async function loadSettings() {
        const result = await callApi('settings', {
            action: 'list'
        });

        if (!Array.isArray(result)) {
            throw new Error('Invalid settings response from server.');
        }

        settings = result;

        const list = $('settingsList');

        list.replaceChildren();

        for (const setting of settings) {
            const card = document.createElement('div');

            card.className = 'item';

            addText(card, 'strong', setting.key);

            addText(
                card,
                'p',
                JSON.stringify(setting.value)
            );

            addButton(
                card,
                'Delete',
                'small danger',
                async () => {
                    if (!confirm(`Delete setting "${setting.key}"?`)) {
                        return;
                    }

                    await callApi('settings', {
                        action: 'delete',
                        key: setting.key
                    });

                    notice('Setting deleted.');

                    await refresh();
                }
            );

            list.appendChild(card);
        }
    }

    // ------------------------------------------
    // Refresh
    // ------------------------------------------

    async function refresh() {
        await Promise.all([
            loadDashboard(),
            loadRules(),
            loadCommands(),
            loadSettings()
        ]);
    }

    // ------------------------------------------
    // Rule Form Events
    // ------------------------------------------

    $('newRule').addEventListener('click', () => {
        resetRuleForm();

        showForm('ruleForm');
    });

    $('cancelRule').addEventListener('click', () => {
        $('ruleForm').classList.add('hidden');

        resetRuleForm();
    });

    $('ruleForm').addEventListener('submit', async (event) => {
        event.preventDefault();

        const submitButton =
            $('ruleForm').querySelector('[type="submit"]');

        submitButton.disabled = true;

        try {
            const id = $('ruleId').value;

            const rule = {
                name: $('ruleName').value.trim(),

                triggerText: $('ruleTrigger').value,

                matchMode: $('ruleMode').value,

                responseText: $('ruleResponse').value,

                priority: Number($('rulePriority').value),

                cooldownSeconds: Number(
                    $('ruleCooldown').value
                ),

                delaySeconds: Number(
                    $('ruleDelay').value
                ),

                chatId: parseOptionalId(
                    $('ruleChatId').value,
                    'Chat ID'
                ),

                userId: parseOptionalId(
                    $('ruleUserId').value,
                    'User ID'
                ),

                caseSensitive: $('ruleCase').checked
            };

            if (
                !rule.name ||
                !rule.triggerText ||
                !rule.responseText
            ) {
                throw new Error('Please complete all required fields.');
            }

            if (
                !Number.isSafeInteger(rule.priority) ||
                rule.priority < -100000 ||
                rule.priority > 100000
            ) {
                throw new Error('Invalid priority.');
            }

            if (
                !Number.isSafeInteger(rule.cooldownSeconds) ||
                rule.cooldownSeconds < 0 ||
                rule.cooldownSeconds > 86400
            ) {
                throw new Error('Invalid cooldown.');
            }

            if (
                !Number.isSafeInteger(rule.delaySeconds) ||
                rule.delaySeconds < 0 ||
                rule.delaySeconds > 86400
            ) {
                throw new Error('Invalid reply delay.');
            }

            await callApi('rules', {
                action: id ? 'update' : 'create',

                id: id ? Number(id) : undefined,

                rule
            });

            notice('Rule saved successfully.');

            $('ruleForm').classList.add('hidden');

            resetRuleForm();

            await refresh();

        } catch (error) {
            notice(error.message);

        } finally {
            submitButton.disabled = false;
        }
    });

    // ------------------------------------------
    // Command Form Events
    // ------------------------------------------

    $('newCommand').addEventListener('click', () => {
        $('commandForm').reset();

        $('commandId').value = '';

        showForm('commandForm');
    });

    $('cancelCommand').addEventListener('click', () => {
        $('commandForm').classList.add('hidden');

        $('commandForm').reset();

        $('commandId').value = '';
    });

    $('commandForm').addEventListener('submit', async (event) => {
        event.preventDefault();

        const submitButton =
            $('commandForm').querySelector('[type="submit"]');

        submitButton.disabled = true;

        try {
            const id = $('commandId').value;

            const command = {
                command: $('commandName').value.trim(),

                description: $('commandDescription').value.trim(),

                responseText: $('commandResponse').value
            };

            await callApi('commands', {
                action: id ? 'update' : 'create',

                id: id ? Number(id) : undefined,

                command
            });

            notice('Command saved successfully.');

            $('commandForm').classList.add('hidden');

            $('commandForm').reset();

            $('commandId').value = '';

            await refresh();

        } catch (error) {
            notice(error.message);

        } finally {
            submitButton.disabled = false;
        }
    });

    // ------------------------------------------
    // Settings Form Events
    // ------------------------------------------

    $('settingForm').addEventListener('submit', async (event) => {
        event.preventDefault();

        const submitButton =
            $('settingForm').querySelector('[type="submit"]');

        submitButton.disabled = true;

        try {
            const key = $('settingKey').value.trim();

            if (!key) {
                throw new Error('Setting key is required.');
            }

            let value;

            try {
                value = JSON.parse(
                    $('settingValue').value
                );
            } catch {
                throw new Error('Value must be valid JSON.');
            }

            await callApi('settings', {
                action: 'set',
                key,
                value
            });

            $('settingForm').reset();

            notice('Setting saved successfully.');

            await refresh();

        } catch (error) {
            notice(error.message);

        } finally {
            submitButton.disabled = false;
        }
    });

    // ------------------------------------------
    // Initial Load
    // ------------------------------------------

    $('connection').textContent = 'Loading...';

    refresh()
        .then(() => {
            $('connection').textContent = 'Connected';
        })
        .catch((error) => {
            $('connection').textContent = 'Connection error';

            notice(error.message);

            console.error('Mini App initialization failed:', error);
        });

})();
