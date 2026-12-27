/** Records what would stand in Windows' own corner, from before the app starts. */
const { Notification } = require('electron')
globalThis.told = []
Notification.prototype.show = function () { globalThis.told.push(`${this.title}: ${this.body}`) }
