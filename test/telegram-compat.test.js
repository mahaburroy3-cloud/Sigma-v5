const test = require('node:test');
const assert = require('node:assert/strict');
const TelegramBotCompat = require('../telegram-compat');
const TEST_TOKEN = 'not-a-real-telegram-token';

test('Telegram compatibility methods map legacy calls to Bot API request objects', async () => {
    const client = new TelegramBotCompat(TEST_TOKEN);
    const calls = [];
    client.bot.api = new Proxy({}, {
        get: (_, method) => async request => {
            calls.push([method, request]);
            return { ok: true };
        }
    });

    await client.sendMessage(1001, 'hello', { parse_mode: 'HTML' });
    await client.sendPhoto(1001, 'https://example.test/image.jpg', { caption: 'image' });
    await client.sendDocument(1001, 'https://example.test/report.txt');
    await client.getChatMember(-1002, 1001);
    await client.editMessageText('updated', { chat_id: 1001, message_id: 9 });
    await client.answerCallbackQuery('callback-1', { text: 'done' });

    assert.deepEqual(calls, [
        ['sendMessage', { chat_id: 1001, text: 'hello', parse_mode: 'HTML' }],
        ['sendPhoto', { chat_id: 1001, photo: 'https://example.test/image.jpg', caption: 'image' }],
        ['sendDocument', { chat_id: 1001, document: 'https://example.test/report.txt' }],
        ['getChatMember', { chat_id: -1002, user_id: 1001 }],
        ['editMessageText', { text: 'updated', chat_id: 1001, message_id: 9 }],
        ['answerCallbackQuery', { callback_query_id: 'callback-1', text: 'done' }]
    ]);
});

test('Telegram compatibility adapter forwards updates and awaits command handlers', async () => {
    const client = new TelegramBotCompat(TEST_TOKEN);
    client.bot.api.getMe = async () => ({ id: 1, is_bot: true, first_name: 'Test' });
    const received = [];
    client.on('message', async message => {
        await Promise.resolve();
        received.push(['message', message.text]);
    });
    client.on('callback_query', query => received.push(['callback_query', query.data]));

    await client.bot.handleUpdate({
        update_id: 1,
        message: { message_id: 1, chat: { id: 2, type: 'private' }, from: { id: 2 }, text: '/start' }
    });
    await client.bot.handleUpdate({
        update_id: 2,
        callback_query: {
            id: 'callback-id',
            from: { id: 2 },
            data: 'help_menu',
            message: { message_id: 1, chat: { id: 2, type: 'private' } }
        }
    });

    assert.deepEqual(received, [
        ['message', '/start'],
        ['callback_query', 'help_menu']
    ]);
});

test('Telegram compatibility adapter stops polling before closing', async () => {
    const client = new TelegramBotCompat(TEST_TOKEN);
    const calls = [];
    client.bot.stop = () => calls.push('stop');
    client.bot.close = async () => calls.push('close');

    await client.stopPolling();

    assert.deepEqual(calls, ['stop', 'close']);
});
