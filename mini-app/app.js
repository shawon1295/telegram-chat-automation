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

    function notice(message) {
        const node = $('notice');
        node.textContent = message;
        node.style.display = 'block';

        setTimeout(() => {
            node.style.display = 'none';
        }, 2500);
    }

    function callApi(name, data) {
        return new Promise((resolve, reject) => {
            if (!tg?.Serverless?.call) {
                reject(new Error('Telegram Serverless API is unavailable.'));
                return;
            }

            tg.Serverless.call(name, data, (error, result) => {
                if (error) {
                    reject(new Error(error.message || 'Request failed.'));
                    return;
                }

                resolve(result);
            });
        });
    }

    function addText(parent, tag, value, className) {
        const node = document.createElement(tag);
        node.textContent = String(value ?? '');

        if (className) node.className = className;

        parent.appendChild(node);
        return node;
    }

    function addButton(parent, label, className, callback) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.className = className || 'small';
        button.addEventListener('click', callback);
        parent.appendChild(button);
        return button;
    }

    async function loadDashboard() {
        const data = await callApi('dashboard', {});

        $('ruleCount').textContent = data.rules.total;
        $('enabledRules').textContent = data.rules.enabled;
        $('commandCount').textContent = data.commands.total;
        $('enabledCommands').textContent = data.commands.enabled;

        const activity = $('activityList');
        activity.replaceChildren();

        for (const item of data.recentActivity || []) {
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

    async function loadRules() {
        rules = await callApi('rules', { action: 'list' });

        const list = $('rulesList');
        list.replaceChildren();

        for (const rule of rules) {
            const card = document.createElement('div');
            card.className = 'item';

            addText(card, 'strong', `#${rule.id} — ${rule.name}`);
            addText(
                card,
                'p',
                `Trigger: ${rule.triggerText}\nMode: ${rule.matchMode}\nPriority: ${rule.priority}\nCooldown: ${rule.cooldownSeconds}s\nDelay: ${rule.delaySeconds || 0}s\nStatus: ${rule.enabled ? 'Enabled' : 'Disabled'}`
            );

            const actions = document.createElement('div');
            actions.className = 'item-actions';

            addButton(actions, 'Edit', 'small', () => editRule(rule));
            addButton(actions, rule.enabled ? 'Disable' : 'Enable', 'small', async () => {
                await callApi('rules', {
                    action: 'toggle',
                    id: rule.id
                });

                await refresh();
            });

            addButton(actions, 'Delete', 'small danger', async () => {
                if (!confirm(`Delete rule #${rule.id}?`)) return;

                await callApi('rules', {
                    action: 'delete',
                    id: rule.id
                });

                await refresh();
            });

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
    }

    function editRule(rule) {
        $('ruleId').value = rule.id;
        $('ruleName').value = rule.name;
        $('ruleTrigger').value = rule.triggerText;
        $('ruleMode').value = rule.matchMode;
        $('ruleResponse').value = rule.responseText;
        $('rulePriority').value = rule.priority ?? 0;
        $('ruleCooldown').value = rule.cooldownSeconds ?? 0;
        $('ruleDelay').value = rule.delaySeconds ?? 0;
        $('ruleCase').checked = rule.caseSensitive === true;

        $('ruleForm').classList.remove('hidden');
        $('ruleForm').scrollIntoView({ behavior: 'smooth' });
    }

    async function loadCommands() {
        commands = await callApi('commands', { action: 'list' });

        const list = $('commandsList');
        list.replaceChildren();

        for (const command of commands) {
            const card = document.createElement('div');
            card.className = 'item';

            addText(card, 'strong', `#${command.id} — /${command.command}`);
            addText(
                card,
                'p',
                `${command.description || 'No description'}\nStatus: ${command.enabled ? 'Enabled' : 'Disabled'}`
            );

            const actions = document.createElement('div');
            actions.className = 'item-actions';

            addButton(actions, 'Edit', 'small', () => editCommand(command));

            addButton(actions, command.enabled ? 'Disable' : 'Enable', 'small', async () => {
                await callApi('commands', {
                    action: 'toggle',
                    id: command.id
                });

                await refresh();
            });

            addButton(actions, 'Delete', 'small danger', async () => {
                if (!confirm(`Delete /${command.command}?`)) return;

                await callApi('commands', {
                    action: 'delete',
                    id: command.id
                });

                await refresh();
            });

            card.appendChild(actions);
            list.appendChild(card);
        }
    }

    function editCommand(command) {
        $('commandId').value = command.id;
        $('commandName').value = command.command;
        $('commandDescription').value = command.description || '';
        $('commandResponse').value = command.responseText;

        $('commandForm').classList.remove('hidden');
        $('commandForm').scrollIntoView({ behavior: 'smooth' });
    }

    async function loadSettings() {
        settings = await callApi('settings', { action: 'list' });

        const list = $('settingsList');
        list.replaceChildren();

        for (const setting of settings) {
            const card = document.createElement('div');
            card.className = 'item';

            addText(card, 'strong', setting.key);
            addText(card, 'p', JSON.stringify(setting.value));

            addButton(card, 'Delete', 'small danger', async () => {
                if (!confirm(`Delete setting "${setting.key}"?`)) return;

                await callApi('settings', {
                    action: 'delete',
                    key: setting.key
                });

                await refresh();
            });

            list.appendChild(card);
        }
    }

    async function refresh() {
        await Promise.all([
            loadDashboard(),
            loadRules(),
            loadCommands(),
            loadSettings()
        ]);
    }

    $('newRule').addEventListener('click', () => {
        resetRuleForm();
        $('ruleForm').classList.remove('hidden');
        $('ruleForm').scrollIntoView({ behavior: 'smooth' });
    });

    $('cancelRule').addEventListener('click', () => {
        $('ruleForm').classList.add('hidden');
        resetRuleForm();
    });

    $('ruleForm').addEventListener('submit', async (event) => {
        event.preventDefault();

        const id = $('ruleId').value;

        const rule = {
            name: $('ruleName').value.trim(),
            triggerText: $('ruleTrigger').value,
            matchMode: $('ruleMode').value,
            responseText: $('ruleResponse').value,
            priority: Number($('rulePriority').value),
            cooldownSeconds: Number($('ruleCooldown').value),
            delaySeconds: Number($('ruleDelay').value),
            caseSensitive: $('ruleCase').checked
        };

        try {
            await callApi('rules', {
                action: id ? 'update' : 'create',
                id: id ? Number(id) : undefined,
                rule
            });

            notice('Rule saved.');
            $('ruleForm').classList.add('hidden');
            resetRuleForm();
            await refresh();

        } catch (error) {
            notice(error.message);
        }
    });

    $('newCommand').addEventListener('click', () => {
        $('commandForm').reset();
        $('commandId').value = '';
        $('commandForm').classList.remove('hidden');
        $('commandForm').scrollIntoView({ behavior: 'smooth' });
    });

    $('cancelCommand').addEventListener('click', () => {
        $('commandForm').classList.add('hidden');
        $('commandForm').reset();
        $('commandId').value = '';
    });

    $('commandForm').addEventListener('submit', async (event) => {
        event.preventDefault();

        const id = $('commandId').value;

        const command = {
            command: $('commandName').value.trim(),
            description: $('commandDescription').value.trim(),
            responseText: $('commandResponse').value
        };

        try {
            await callApi('commands', {
                action: id ? 'update' : 'create',
                id: id ? Number(id) : undefined,
                command
            });

            notice('Command saved.');
            $('commandForm').classList.add('hidden');
            $('commandForm').reset();
            $('commandId').value = '';
            await refresh();

        } catch (error) {
            notice(error.message);
        }
    });

    $('settingForm').addEventListener('submit', async (event) => {
        event.preventDefault();

        let value;

        try {
            value = JSON.parse($('settingValue').value);
        } catch {
            notice('Value must be valid JSON.');
            return;
        }

        try {
            await callApi('settings', {
                action: 'set',
                key: $('settingKey').value.trim(),
                value
            });

            $('settingForm').reset();
            notice('Setting saved.');
            await refresh();

        } catch (error) {
            notice(error.message);
        }
    });

    $('connection').textContent = 'Loading...';

    refresh()
        .then(() => {
            $('connection').textContent = 'Connected';
        })
        .catch((error) => {
            $('connection').textContent = 'Connection error';
            notice(error.message);
        });
})();