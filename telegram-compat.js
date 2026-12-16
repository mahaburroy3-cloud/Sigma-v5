const { EventEmitter } = require('events');
const fs = require('fs');
const { Bot } = require('node-telegram-bot-api');
const { fromPath } = require('node-telegram-bot-api/node');

class TelegramBotCompat extends EventEmitter {
    constructor(token, { polling = false } = {}) {
        super();
        this.bot = new Bot(token);
        this.bot.use(async (ctx, next) => {
            if ('message' in ctx.update) await this.dispatch('message', ctx.update.message);
            if ('callback_query' in ctx.update) await this.dispatch('callback_query', ctx.update.callback_query);
            await next();
        });
        this.bot.catch(err => {
            this.dispatch('polling_error', err).catch(dispatchError => console.error(dispatchError));
        });
        if (polling) {
            this.polling = this.bot.startPolling().catch(async err => {
                await this.dispatch('polling_error', err);
            });
        }
    }

    async dispatch(eventName, value) {
        await Promise.all(this.listeners(eventName).map(listener => listener(value)));
    }

    getMe() {
        return this.bot.api.getMe();
    }

    getChat(chatId) {
        return this.bot.api.getChat({ chat_id: chatId });
    }

    getChatMember(chatId, userId) {
        return this.bot.api.getChatMember({ chat_id: chatId, user_id: userId });
    }

    sendMessage(chatId, text, options = {}) {
        return this.bot.api.sendMessage({ chat_id: chatId, text, ...options });
    }

    async sendPhoto(chatId, photo, options = {}) {
        const input = typeof photo === 'string' && fs.existsSync(photo)
            ? await fromPath(photo)
            : photo;
        return this.bot.api.sendPhoto({ chat_id: chatId, photo: input, ...options });
    }

    async sendDocument(chatId, document, options = {}) {
        const input = typeof document === 'string' && fs.existsSync(document)
            ? await fromPath(document)
            : document;
        return this.bot.api.sendDocument({ chat_id: chatId, document: input, ...options });
    }

    deleteMessage(chatId, messageId) {
        return this.bot.api.deleteMessage({ chat_id: chatId, message_id: messageId });
    }

    editMessageCaption(caption, options = {}) {
        return this.bot.api.editMessageCaption({ caption, ...options });
    }

    editMessageText(text, options = {}) {
        return this.bot.api.editMessageText({ text, ...options });
    }

    answerCallbackQuery(callbackQueryId, options = {}) {
        return this.bot.api.answerCallbackQuery({ callback_query_id: callbackQueryId, ...options });
    }

    stopPolling() {
        this.bot.stop();
        return (this.polling || Promise.resolve()).then(() => this.bot.close());
    }
}

module.exports = TelegramBotCompat;
